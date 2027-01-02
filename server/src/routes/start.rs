//! The start page (docs/api/start.md): a person's own views and the default they follow without
//! one. Views belong to one person: nobody else's exist here, whatever the caller's role is.
//!
//! Nothing here gives a right. Which blocks a person may use, and whether they may read what a
//! block refers to, is asked on every read (`start::blocks`, `start::targets`).

use std::collections::BTreeSet;

use axum::extract::{Path, State};
use axum::http::{Method, StatusCode};
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::new_id;
use super::support::conflict;
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::authz::{Access, AccessIndex, OrgCtx};
use crate::error::{ApiError, ApiResult};
use crate::extract::{JsonBody, QueryParams};
use crate::start::attention::{self, Attention};
use crate::start::blocks::{BlockKind, Person, READS};
use crate::start::document::{self, StartDocument, StoredView};
use crate::start::settings::AttentionPart;
use crate::start::targets::Targets;

/// Views per person and organization.
pub const MAX_VIEWS: usize = 8;
const MAX_NAME_CHARS: usize = 40;
/// A document at its limit, with room for how JSON writes its characters.
const BODY_LIMIT: usize = 4 * document::MAX_BYTES;

/// People only: a service account has no start page.
pub fn routes() -> Vec<RouteDef> {
    use Access::OrgMember;
    vec![
        route(Method::GET, "/orgs/{orgId}/start", OrgMember, get_start).people_only(),
        route(Method::POST, "/orgs/{orgId}/start/views", OrgMember, create).people_only().body_limit(BODY_LIMIT),
        route(Method::GET, "/orgs/{orgId}/start/views/{viewId}", OrgMember, get_one).people_only(),
        route(Method::PUT, "/orgs/{orgId}/start/views/{viewId}", OrgMember, save).people_only().body_limit(BODY_LIMIT),
        route(Method::DELETE, "/orgs/{orgId}/start/views/{viewId}", OrgMember, delete).people_only(),
        route(Method::POST, "/orgs/{orgId}/start/views/{viewId}/reset", OrgMember, reset).people_only(),
        route(Method::GET, "/orgs/{orgId}/start/attention", OrgMember, get_attention).people_only(),
        // Not below `/start/views`, where it would look like a view.
        route(Method::PUT, "/orgs/{orgId}/start/order", OrgMember, order).people_only(),
    ]
}

/// Where the views of an answer come from.
#[derive(Clone, Copy, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum StartOrigin {
    Own,
    /// The default of a team, of the organization, or Kalzit's own. The first two come with their
    /// routes; until then nobody gets them.
    Team,
    Org,
    Builtin,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartView {
    /// `null` for a default: it is nobody's own view.
    id: Option<String>,
    /// `null` for Kalzit's default, which the UI names.
    name: Option<String>,
    /// Counts every save; sent back with the next one. `null` for a default.
    version: Option<i64>,
    /// The default the view was made from: `org`, `team` or `builtin`.
    #[cfg_attr(test, ts(type = "\"org\" | \"team\" | \"builtin\" | null"))]
    based_on: Option<String>,
    updated_at: Option<i64>,
    /// `false` when this version cannot read the view (a later one saved it, or it is damaged): `doc`
    /// is empty, and the view can be moved, reset or deleted, not saved or copied.
    readable: bool,
    doc: StartDocument,
}

/// A kind of block the person may use.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartBlockType {
    #[serde(rename = "type")]
    kind: BlockKind,
    min_w: u32,
    min_h: u32,
    /// The size it starts with.
    w: u32,
    h: u32,
    /// Whether a view may hold more than one.
    multiple: bool,
    /// Whether it counts to `limits.queryBlocks`.
    queries: bool,
    /// The parts of the block the person may use (its `kinds`, `actions` or steps); empty for a
    /// block without parts.
    parts: Vec<&'static str>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartLimits {
    views: usize,
    blocks: usize,
    /// Panels and graphs in one view.
    query_blocks: usize,
    /// Of a stored document.
    bytes: usize,
}

/// The default a person without views of their own follows, and what a reset goes back to.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartDefault {
    /// Never `own`.
    origin: StartOrigin,
    /// The name of the team the person works in or of their organization; `null` for Kalzit's.
    name: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartPage {
    origin: StartOrigin,
    /// The default in effect for the person, whether they follow it or not.
    default: StartDefault,
    /// The person's own views in their order, or the one default they follow.
    views: Vec<StartView>,
    block_types: Vec<StartBlockType>,
    limits: StartLimits,
}

#[derive(sqlx::FromRow)]
struct ViewRow {
    id: String,
    name: String,
    doc: String,
    version: i64,
    based_on: Option<String>,
    updated_at: i64,
}

/// The caller's own views in their order.
async fn own_views(conn: &mut sqlx::AnyConnection, ctx: &OrgCtx) -> ApiResult<Vec<ViewRow>> {
    let rows = sqlx::query_as(
        "SELECT id, name, doc, version, based_on, updated_at FROM start_views \
         WHERE org_id = $1 AND owner_kind = 'user' AND user_id = $2 ORDER BY position, id",
    )
    .bind(&ctx.org_id)
    .bind(&ctx.user.id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows)
}

/// Serializes the caller's changes for the rest of the transaction, so two at once cannot both pass
/// the limit, take one name or delete the last two views. The user row comes first in the lock order
/// of `authz`.
async fn lock_own(conn: &mut sqlx::AnyConnection, ctx: &OrgCtx) -> ApiResult<Vec<ViewRow>> {
    sqlx::query("UPDATE users SET name = name WHERE id = $1").bind(&ctx.user.id).execute(&mut *conn).await?;
    own_views(conn, ctx).await
}

/// The caller's view `id`. Another person's and an unknown one answer alike.
fn find<'a>(views: &'a [ViewRow], id: &str) -> ApiResult<&'a ViewRow> {
    views.iter().find(|v| v.id == id).ok_or_else(ApiError::not_found)
}

async fn person<'a>(conn: &mut sqlx::AnyConnection, ctx: &'a OrgCtx) -> ApiResult<Person<'a>> {
    let row: Option<(Option<i64>,)> = sqlx::query_as("SELECT show_tips FROM user_preferences WHERE user_id = $1")
        .bind(&ctx.user.id)
        .fetch_optional(&mut *conn)
        .await?;
    // Asked only of those who do not read everything anyway.
    let mut somewhere = BTreeSet::new();
    if !READS.iter().all(|permission| ctx.permissions.contains(permission)) {
        let access = AccessIndex::load(conn, ctx).await?;
        somewhere.extend(READS.into_iter().filter(|permission| access.holds_somewhere(*permission)));
    }
    Ok(Person { ctx, tips: row.and_then(|(show,)| show) != Some(0), somewhere })
}

/// Whether the organization still lacks something the person can set up: a data source, a dashboard
/// or a second member.
async fn is_new(conn: &mut sqlx::AnyConnection, person: &Person<'_>) -> ApiResult<bool> {
    let steps = person.parts(BlockKind::FirstSteps);
    for (step, sql) in [
        (
            "datasource",
            "SELECT COUNT(*) FROM (SELECT 1 AS one FROM datasources \
             WHERE org_id = $1 AND deleted_at IS NULL LIMIT 1) t",
        ),
        (
            "dashboard",
            "SELECT COUNT(*) FROM (SELECT 1 AS one FROM dashboards \
             WHERE org_id = $1 AND deleted_at IS NULL LIMIT 1) t",
        ),
        // The second one, when there is one.
        ("members", "SELECT COUNT(*) FROM (SELECT 1 AS one FROM org_members WHERE org_id = $1 LIMIT 1 OFFSET 1) t"),
    ] {
        if !steps.contains(&step) {
            continue;
        }
        let (found,): (i64,) = sqlx::query_as(sql).bind(&person.ctx.org_id).fetch_one(&mut *conn).await?;
        if found == 0 {
            return Ok(true);
        }
    }
    Ok(false)
}

impl StartOrigin {
    /// As `based_on` holds it.
    fn based_on(self) -> Option<&'static str> {
        match self {
            StartOrigin::Own => None,
            StartOrigin::Team => Some("team"),
            StartOrigin::Org => Some("org"),
            StartOrigin::Builtin => Some("builtin"),
        }
    }
}

/// The default in effect for the person: the one of the team they work in, else the
/// organization's, else Kalzit's (`None`). One this version cannot read counts as none.
async fn default_in_effect(
    conn: &mut sqlx::AnyConnection,
    ctx: &OrgCtx,
) -> ApiResult<(StartDefault, Option<StoredView>)> {
    if let Some((team, name)) = super::team_context::current_team(conn, ctx).await? {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT doc FROM start_views WHERE org_id = $1 AND owner_kind = 'team' AND team_id = $2")
                .bind(&ctx.org_id)
                .bind(&team)
                .fetch_optional(&mut *conn)
                .await?;
        if let Some(view) = row.and_then(|(doc,)| StoredView::read(&doc)) {
            return Ok((StartDefault { origin: StartOrigin::Team, name: Some(name) }, Some(view)));
        }
    }
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT v.doc, o.name FROM start_views v JOIN orgs o ON o.id = v.org_id \
         WHERE v.org_id = $1 AND v.owner_kind = 'org'",
    )
    .bind(&ctx.org_id)
    .fetch_optional(&mut *conn)
    .await?;
    let org = row.and_then(|(doc, name)| Some((StoredView::read(&doc)?, name)));
    Ok(match org {
        Some((view, name)) => (StartDefault { origin: StartOrigin::Org, name: Some(name) }, Some(view)),
        None => (StartDefault { origin: StartOrigin::Builtin, name: None }, None),
    })
}

/// The default in effect, already without the blocks the person may not use.
async fn default_view(
    conn: &mut sqlx::AnyConnection,
    person: &Person<'_>,
) -> ApiResult<(StartDefault, StoredView)> {
    let (default, stored) = default_in_effect(conn, person.ctx).await?;
    let view = match stored {
        Some(view) => view,
        None => document::built_in(is_new(conn, person).await?),
    };
    let targets = Targets::load(conn, person.ctx, view.references().iter()).await?;
    Ok((default, view.filtered(person, &targets)))
}

fn view(row: &ViewRow, stored: Option<&StoredView>, person: &Person<'_>, targets: &Targets) -> StartView {
    StartView {
        id: Some(row.id.clone()),
        name: Some(row.name.clone()),
        version: Some(row.version),
        based_on: row.based_on.clone(),
        updated_at: Some(row.updated_at),
        readable: stored.is_some(),
        doc: stored.unwrap_or(&StoredView::empty()).shown(person, targets),
    }
}

/// The stored document of a view that is changed or copied. One this version cannot read is refused:
/// what it holds would be lost.
fn readable(row: &ViewRow) -> ApiResult<StoredView> {
    StoredView::read(&row.doc).ok_or_else(|| {
        conflict("this version of Kalzit cannot read the view; reset or delete it").because("start.view_unreadable")
    })
}

/// The views of `rows` as the person sees them now.
async fn shown(conn: &mut sqlx::AnyConnection, person: &Person<'_>, rows: &[ViewRow]) -> ApiResult<Vec<StartView>> {
    let stored: Vec<_> = rows.iter().map(|row| StoredView::read(&row.doc)).collect();
    let references: Vec<_> = stored.iter().flatten().flat_map(StoredView::references).collect();
    let targets = Targets::load(conn, person.ctx, references.iter()).await?;
    Ok(rows.iter().zip(&stored).map(|(row, stored)| view(row, stored.as_ref(), person, &targets)).collect())
}

/// One stored view of the caller, read again after a change.
async fn shown_one(conn: &mut sqlx::AnyConnection, person: &Person<'_>, id: &str) -> ApiResult<StartView> {
    let views = own_views(conn, person.ctx).await?;
    let row = views.into_iter().find(|v| v.id == id).ok_or_else(ApiError::not_found)?;
    shown(conn, person, &[row]).await?.pop().ok_or_else(ApiError::not_found)
}

async fn page(conn: &mut sqlx::AnyConnection, ctx: &OrgCtx) -> ApiResult<StartPage> {
    let person = person(conn, ctx).await?;
    let rows = own_views(conn, ctx).await?;
    let (origin, default, views) = if rows.is_empty() {
        let (default, stored) = default_view(conn, &person).await?;
        let targets = Targets::load(conn, ctx, stored.references().iter()).await?;
        let doc = stored.shown(&person, &targets);
        let view =
            StartView { id: None, name: None, version: None, based_on: None, updated_at: None, readable: true, doc };
        (default.origin, default, vec![view])
    } else {
        let (default, _) = default_in_effect(conn, ctx).await?;
        (StartOrigin::Own, default, shown(conn, &person, &rows).await?)
    };
    let block_types = BlockKind::ALL.into_iter().filter(|kind| person.may_use(*kind)).map(|kind| {
        let d = kind.definition();
        let ((min_w, min_h), (w, h)) = (d.min, d.size);
        StartBlockType { kind, min_w, min_h, w, h, multiple: d.multiple, queries: d.queries, parts: person.parts(kind) }
    });
    let limits = StartLimits {
        views: MAX_VIEWS,
        blocks: document::MAX_BLOCKS,
        query_blocks: document::MAX_QUERY_BLOCKS,
        bytes: document::MAX_BYTES,
    };
    Ok(StartPage { origin, default, views, block_types: block_types.collect(), limits })
}

async fn get_start(State(state): State<AppState>, Extension(ctx): Extension<OrgCtx>) -> ApiResult<Json<StartPage>> {
    let mut conn = state.db.acquire().await?;
    Ok(Json(page(&mut conn, &ctx).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AttentionQuery {
    /// Comma separated, as the block's setting names them; every kind without.
    kinds: Option<String>,
}

async fn get_attention(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    QueryParams(q): QueryParams<AttentionQuery>,
) -> ApiResult<Json<Attention>> {
    let kinds: Option<Vec<AttentionPart>> = match &q.kinds {
        None => None,
        Some(kinds) => Some(
            kinds
                .split(',')
                .map(|kind| serde_json::from_value(Value::from(kind)))
                .collect::<Result<_, _>>()
                .map_err(|_| ApiError::validation("kinds names a kind that is not known").with_field("kinds"))?,
        ),
    };
    let person = {
        let mut conn = state.db.acquire().await?;
        person(&mut conn, &ctx).await?
    };
    Ok(Json(attention::load(&state, &person, kinds.as_deref()).await?))
}

async fn get_one(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<Json<StartView>> {
    let mut conn = state.db.acquire().await?;
    let person = person(&mut conn, &ctx).await?;
    Ok(Json(shown_one(&mut conn, &person, &id).await?))
}

/// Trimmed, 1 to 40 characters, and no other view of the person has it.
fn view_name(raw: &str, views: &[ViewRow], own: Option<&str>) -> ApiResult<String> {
    let name = raw.trim();
    let chars = name.chars().count();
    let refuse = |message: String| Err(ApiError::validation(message).with_field("name"));
    if chars == 0 || chars > MAX_NAME_CHARS {
        return refuse(format!("name needs 1 to {MAX_NAME_CHARS} characters"));
    }
    if name.chars().any(char::is_control) {
        return refuse("name contains control characters".into());
    }
    if views.iter().any(|v| v.name == name && own != Some(v.id.as_str())) {
        return Err(conflict("you have a view with this name already").with_field("name"));
    }
    Ok(name.to_string())
}

/// The document of a request, checked for the person against the view it changes.
async fn checked(
    conn: &mut sqlx::AnyConnection,
    person: &Person<'_>,
    sent: Value,
    base: &StoredView,
) -> ApiResult<StoredView> {
    let checked = document::check(sent, base, person)?;
    let targets = Targets::load(conn, person.ctx, checked.references.iter().map(|(_, r)| r)).await?;
    checked.allowed(&targets)
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum StartFrom {
    Empty,
    /// The default in effect.
    Default,
    /// Another view of the person's own, `viewId`.
    View,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateView {
    name: String,
    from: StartFrom,
    view_id: Option<String>,
    /// What the person already changed in what it starts from; without it the view is a copy.
    doc: Option<Value>,
}

async fn create(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    JsonBody(req): JsonBody<CreateView>,
) -> ApiResult<(StatusCode, Json<StartView>)> {
    if (req.from == StartFrom::View) != req.view_id.is_some() {
        return Err(ApiError::validation("viewId goes with from \"view\" and with nothing else").with_field("viewId"));
    }
    let mut tx = crate::db::begin(&state.db).await?;
    let views = lock_own(&mut tx, &ctx).await?;
    if views.len() >= MAX_VIEWS {
        let e = ApiError::validation(format!("a person has at most {MAX_VIEWS} views"));
        return Err(e.because("start.views_full").param("max", MAX_VIEWS));
    }
    let name = view_name(&req.name, &views, None)?;
    let person = person(&mut tx, &ctx).await?;
    let (base, based_on) = match &req.view_id {
        Some(id) => {
            let source = views.iter().find(|v| v.id == *id);
            // Another person's view and an unknown one answer alike.
            let source =
                source.ok_or_else(|| ApiError::validation("viewId names none of your views").with_field("viewId"))?;
            (readable(source)?, source.based_on.clone())
        }
        None if req.from == StartFrom::Default => {
            let (default, view) = default_view(&mut tx, &person).await?;
            (view, default.origin.based_on().map(str::to_string))
        }
        None => (StoredView::empty(), None),
    };
    let stored = match req.doc {
        Some(sent) => checked(&mut tx, &person, sent, &base).await?,
        None => base,
    };
    let id = new_id();
    sqlx::query(
        "INSERT INTO start_views (id, org_id, owner_kind, user_id, name, position, doc, version, based_on, updated_at) \
         SELECT $1, CAST($2 AS TEXT), 'user', CAST($3 AS TEXT), $4, COALESCE(MAX(position), 0) + 1, $5, 1, $6, \
         CAST($7 AS BIGINT) FROM start_views WHERE org_id = $2 AND owner_kind = 'user' AND user_id = $3",
    )
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(&ctx.user.id)
    .bind(&name)
    .bind(stored.text()?)
    .bind(based_on)
    .bind(state.clock.now_ms())
    .execute(&mut *tx)
    .await?;
    let view = shown_one(&mut tx, &person, &id).await?;
    crate::db::commit(tx).await?;
    Ok((StatusCode::CREATED, Json(view)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaveView {
    /// The version the person's changes are based on.
    version: i64,
    name: String,
    doc: Value,
}

async fn save(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
    JsonBody(req): JsonBody<SaveView>,
) -> ApiResult<Json<StartView>> {
    let mut tx = crate::db::begin(&state.db).await?;
    let views = lock_own(&mut tx, &ctx).await?;
    let row = find(&views, &id)?;
    let person = person(&mut tx, &ctx).await?;
    if row.version != req.version {
        let current = shown_one(&mut tx, &person, &id).await?;
        let current = serde_json::to_value(current).map_err(|e| ApiError::internal("start view", e))?;
        return Err(ApiError::version_conflict(current));
    }
    let name = view_name(&req.name, &views, Some(&id))?;
    let stored = checked(&mut tx, &person, req.doc, &readable(row)?).await?;
    write(&mut tx, &state, &id, &name, &stored, row.based_on.as_deref()).await?;
    let view = shown_one(&mut tx, &person, &id).await?;
    crate::db::commit(tx).await?;
    Ok(Json(view))
}

/// Replaces a view whose person `lock_own` has locked.
async fn write(
    conn: &mut sqlx::AnyConnection,
    state: &AppState,
    id: &str,
    name: &str,
    stored: &StoredView,
    based_on: Option<&str>,
) -> ApiResult<()> {
    sqlx::query(
        "UPDATE start_views SET name = $2, doc = $3, based_on = $4, updated_at = $5, version = version + 1 \
         WHERE id = $1",
    )
    .bind(id)
    .bind(name)
    .bind(stored.text()?)
    .bind(based_on)
    .bind(state.clock.now_ms())
    .execute(&mut *conn)
    .await?;
    Ok(())
}

async fn remove(conn: &mut sqlx::AnyConnection, id: &str) -> ApiResult<()> {
    sqlx::query("DELETE FROM start_views WHERE id = $1").bind(id).execute(&mut *conn).await?;
    Ok(())
}

async fn delete(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let mut tx = crate::db::begin(&state.db).await?;
    let views = lock_own(&mut tx, &ctx).await?;
    find(&views, &id)?;
    if views.len() == 1 {
        let e = conflict("the last view cannot be deleted; reset it to follow the default again");
        return Err(e.because("start.last_view"));
    }
    remove(&mut tx, &id).await?;
    crate::db::commit(tx).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Replaces a view with the default in effect. The only one goes instead: without a view of their
/// own the person follows the default, and gets its later changes.
async fn reset(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<Json<StartPage>> {
    let mut tx = crate::db::begin(&state.db).await?;
    let views = lock_own(&mut tx, &ctx).await?;
    let row = find(&views, &id)?;
    if views.len() == 1 {
        remove(&mut tx, &id).await?;
    } else {
        let person = person(&mut tx, &ctx).await?;
        let (default, stored) = default_view(&mut tx, &person).await?;
        write(&mut tx, &state, &id, &row.name, &stored, default.origin.based_on()).await?;
    }
    let page = page(&mut tx, &ctx).await?;
    crate::db::commit(tx).await?;
    Ok(Json(page))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ViewOrder {
    /// Every view of the person in the new order, each once.
    view_ids: Vec<String>,
}

async fn order(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    JsonBody(req): JsonBody<ViewOrder>,
) -> ApiResult<Json<StartPage>> {
    let mut tx = crate::db::begin(&state.db).await?;
    let views = lock_own(&mut tx, &ctx).await?;
    let mut wanted: Vec<&str> = req.view_ids.iter().map(String::as_str).collect();
    let mut have: Vec<&str> = views.iter().map(|v| v.id.as_str()).collect();
    wanted.sort_unstable();
    have.sort_unstable();
    if wanted != have {
        return Err(ApiError::validation("viewIds must name each of your views exactly once").with_field("viewIds"));
    }
    for (position, id) in (1_i64..).zip(&req.view_ids) {
        sqlx::query("UPDATE start_views SET position = $2 WHERE id = $1")
            .bind(id)
            .bind(position)
            .execute(&mut *tx)
            .await?;
    }
    let page = page(&mut tx, &ctx).await?;
    crate::db::commit(tx).await?;
    Ok(Json(page))
}
