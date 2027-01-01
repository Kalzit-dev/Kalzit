//! Comments of a dashboard and its panels: threads with replies, mentions, marking as done
//! (docs/api/comments.md).
//!
//! Whoever may read the dashboard reads its comments. Writing needs `comments:write` as well, and
//! what the organization asks for (`comments::ORG_FROM`). A person changes only their own
//! comments; whoever may edit the dashboard also deletes those of others. Events are recorded on
//! the dashboard, without any text, so the audit view hides them with a restricted dashboard.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use axum::extract::{Path, State};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::AnyConnection;

use super::annotations::{check_span, lock_live};
use super::new_id;
use super::query::readable_model;
use super::support::{Actor, QueryParams, audit, clean_text, conflict, decode_cursor, encode_cursor, page_limit};
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::authz::{self, Access, OrgCtx, Permission};
use crate::comments::{self as rules, Mention};
use crate::error::{ApiError, ApiResult};
use crate::extract::JsonBody;
use crate::net::RequestInfo;

pub fn routes() -> Vec<RouteDef> {
    use Access::OrgMember;
    const LIST: &str = "/orgs/{orgId}/dashboards/{dashboardId}/comments";
    const ONE: &str = "/orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}";
    // Read access to the dashboard, and what writing needs, are checked in the handlers.
    vec![
        route(Method::GET, LIST, OrgMember, list).people_only(),
        route(Method::POST, LIST, OrgMember, create).people_only(),
        route(Method::GET, ONE, OrgMember, get_thread).people_only(),
        route(Method::PATCH, ONE, OrgMember, update).people_only(),
        route(Method::DELETE, ONE, OrgMember, remove).people_only(),
        route(Method::POST, "/orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}/resolve", OrgMember, resolve)
            .people_only(),
        route(Method::POST, "/orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}/reopen", OrgMember, reopen)
            .people_only(),
        route(Method::GET, "/orgs/{orgId}/dashboards/{dashboardId}/mentionable", OrgMember, mentionable).people_only(),
    ]
}

/// Why the caller may read but not write.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum ReadOnly {
    /// Their role lacks `comments:write`.
    Permission,
    /// The organization lets only those comment who may edit the dashboard.
    Organization,
    /// The dashboard is in the trash.
    Trash,
}

/// What the caller may do with the comments of a dashboard they read.
struct Held {
    read_only: Option<ReadOnly>,
    /// May delete the comments of others.
    moderates: bool,
}

/// `not_found` for a dashboard the caller may not read, like for one that does not exist.
async fn held(state: &AppState, ctx: &OrgCtx, dashboard_id: &str) -> ApiResult<Held> {
    rules::check_enabled(state, &ctx.org_id).await?;
    let row: Option<(Option<i64>,)> = sqlx::query_as("SELECT deleted_at FROM dashboards WHERE org_id = $1 AND id = $2")
        .bind(&ctx.org_id)
        .bind(dashboard_id)
        .fetch_optional(&state.db)
        .await?;
    let Some((deleted_at,)) = row else { return Err(ApiError::not_found()) };
    let (held, _) = authz::dashboard_reader(&state.db, ctx, dashboard_id)
        .await?
        .filter(|(held, _)| held.contains(&Permission::DashboardsRead))
        .ok_or_else(ApiError::not_found)?;
    // In the trash it is there only for those who may restore it.
    if deleted_at.is_some() && !held.contains(&Permission::DashboardsDelete) {
        return Err(ApiError::not_found());
    }
    let edits = held.contains(&Permission::DashboardsWrite);
    let read_only = if !ctx.permissions.contains(&Permission::CommentsWrite) {
        Some(ReadOnly::Permission)
    } else if !edits && rules::editors_only(state, &ctx.org_id).await? {
        Some(ReadOnly::Organization)
    } else {
        deleted_at.map(|_| ReadOnly::Trash)
    };
    Ok(Held { read_only, moderates: edits })
}

/// For a live connection: whether the caller may read the comments of a dashboard.
pub(super) async fn check_readable(state: &AppState, ctx: &OrgCtx, dashboard_id: &str) -> ApiResult<()> {
    held(state, ctx, dashboard_id).await.map(|_| ())
}

/// Refuses who may not write comments on the dashboard.
async fn writable(state: &AppState, ctx: &OrgCtx, dashboard_id: &str) -> ApiResult<Held> {
    let held = held(state, ctx, dashboard_id).await?;
    match held.read_only {
        None => Ok(held),
        Some(ReadOnly::Permission) => Err(ApiError::forbidden("missing permission comments:write")),
        Some(ReadOnly::Organization) => {
            Err(ApiError::forbidden("only people who may edit the dashboard comment here")
                .because("comments.editors_only"))
        }
        Some(ReadOnly::Trash) => Err(in_trash()),
    }
}

fn in_trash() -> ApiError {
    conflict("the dashboard is in the trash; restore it first")
}

fn count_write(state: &AppState, ctx: &OrgCtx, info: &RequestInfo) -> ApiResult<()> {
    let network = info.client_ip.to_string();
    state.comments.writes.try_acquire(&ctx.user.id, &network, state.clock.monotonic_ms()).map_err(|wait| {
        ApiError::rate_limited("too many comments", wait)
            .because("comments.too_many")
            .param("max", rules::WRITES_PER_MINUTE)
    })?;
    Ok(())
}

// --- Reading ---

#[derive(sqlx::FromRow)]
struct CommentRow {
    id: String,
    thread_id: Option<String>,
    panel_id: Option<String>,
    panel_title: Option<String>,
    from_ms: Option<i64>,
    to_ms: Option<i64>,
    author_id: Option<String>,
    author_name: Option<String>,
    body: String,
    created_at: i64,
    edited_at: Option<i64>,
    resolved_at: Option<i64>,
    resolved_by: Option<String>,
    resolved_name: Option<String>,
    deleted_at: Option<i64>,
    deleted_by: Option<String>,
    deleted_name: Option<String>,
}

const SELECT: &str = "SELECT c.id, c.thread_id, c.panel_id, c.panel_title, c.from_ms, c.to_ms, c.author_id, \
                      a.name AS author_name, c.body, c.created_at, c.edited_at, c.resolved_at, c.resolved_by, \
                      r.name AS resolved_name, c.deleted_at, c.deleted_by, x.name AS deleted_name FROM comments c \
                      LEFT JOIN users a ON a.id = c.author_id LEFT JOIN users r ON r.id = c.resolved_by \
                      LEFT JOIN users x ON x.id = c.deleted_by";

#[derive(Serialize)]
struct Person {
    id: String,
    name: String,
}

fn person(id: Option<String>, name: Option<String>) -> Option<Person> {
    id.zip(name).map(|(id, name)| Person { id, name })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MentionView {
    /// `user` or `team`.
    kind: &'static str,
    id: String,
    /// `null` for a team the caller may not read about.
    name: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommentView {
    id: String,
    /// `null`: the account was deleted.
    author: Option<Person>,
    text: String,
    /// Those of the text that still exist.
    mentions: Vec<MentionView>,
    created_at: i64,
    edited_at: Option<i64>,
    /// The caller wrote it.
    own: bool,
    deleted_at: Option<i64>,
    deleted_by: Option<Person>,
}

#[derive(Serialize)]
struct Span {
    from: i64,
    to: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Thread {
    /// The id of the comment that opened it.
    id: String,
    panel_id: Option<String>,
    /// As in the last version that had the panel.
    panel_title: Option<String>,
    time_range: Option<Span>,
    resolved_at: Option<i64>,
    resolved_by: Option<Person>,
    /// The one that opened the thread, then the replies, oldest first.
    comments: Vec<CommentView>,
}

/// How many threads a dashboard has.
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Counts {
    open: i64,
    resolved: i64,
    /// Open threads by panel, also of panels that are gone; those about the whole dashboard are not
    /// here.
    panels: BTreeMap<String, i64>,
}

async fn counts(conn: &mut AnyConnection, dashboard_id: &str) -> ApiResult<Counts> {
    let rows: Vec<(Option<String>, i64, i64)> = sqlx::query_as(
        "SELECT panel_id, COUNT(*), COUNT(resolved_at) FROM comments WHERE dashboard_id = $1 AND thread_id IS NULL \
         GROUP BY panel_id",
    )
    .bind(dashboard_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut counts = Counts::default();
    for (panel, all, resolved) in rows {
        counts.open += all - resolved;
        counts.resolved += resolved;
        if let Some(panel) = panel.filter(|_| all > resolved) {
            counts.panels.insert(panel, all - resolved);
        }
    }
    Ok(counts)
}

fn marks(count: usize) -> String {
    (1..=count).map(|i| format!("${i}")).collect::<Vec<_>>().join(", ")
}

/// The threads `roots` open, with their replies and mentions.
async fn threads(conn: &mut AnyConnection, ctx: &OrgCtx, roots: Vec<CommentRow>) -> ApiResult<Vec<Thread>> {
    if roots.is_empty() {
        return Ok(Vec::new());
    }
    let marks = marks(roots.len());
    let sql = format!("{SELECT} WHERE c.thread_id IN ({marks}) ORDER BY c.created_at, c.id");
    let mut query = sqlx::query_as::<_, CommentRow>(sqlx::AssertSqlSafe(sql));
    let sql = format!(
        "SELECT m.comment_id, m.user_id, u.name AS user_name, m.team_id, t.name AS team_name FROM comment_mentions m \
         JOIN comments c ON c.id = m.comment_id LEFT JOIN users u ON u.id = m.user_id \
         LEFT JOIN teams t ON t.id = m.team_id WHERE c.id IN ({marks}) OR c.thread_id IN ({marks}) ORDER BY m.id"
    );
    type MentionRow = (String, Option<String>, Option<String>, Option<String>, Option<String>);
    let mut named = sqlx::query_as::<_, MentionRow>(sqlx::AssertSqlSafe(sql));
    for root in &roots {
        query = query.bind(root.id.clone());
        named = named.bind(root.id.clone());
    }
    let mut replies: HashMap<String, Vec<CommentRow>> = HashMap::new();
    for row in query.fetch_all(&mut *conn).await? {
        replies.entry(row.thread_id.clone().unwrap_or_default()).or_default().push(row);
    }
    let sees_teams = ctx.permissions.contains(&Permission::TeamsRead);
    let mut mentions: HashMap<String, Vec<MentionView>> = HashMap::new();
    for (comment, user, user_name, team, team_name) in named.fetch_all(&mut *conn).await? {
        let one = match (user, team) {
            (Some(id), _) => MentionView { kind: "user", id, name: user_name },
            (None, Some(id)) => MentionView { kind: "team", id, name: team_name.filter(|_| sees_teams) },
            (None, None) => continue,
        };
        mentions.entry(comment).or_default().push(one);
    }
    let mut view = |row: CommentRow| CommentView {
        own: row.author_id.as_deref() == Some(ctx.user.id.as_str()),
        mentions: mentions.remove(&row.id).unwrap_or_default(),
        id: row.id,
        author: person(row.author_id, row.author_name),
        text: row.body,
        created_at: row.created_at,
        edited_at: row.edited_at,
        deleted_at: row.deleted_at,
        deleted_by: person(row.deleted_by, row.deleted_name),
    };
    let threads = roots.into_iter().map(|mut root| Thread {
        id: root.id.clone(),
        panel_id: root.panel_id.take(),
        panel_title: root.panel_title.take(),
        time_range: root.from_ms.zip(root.to_ms).map(|(from, to)| Span { from, to }),
        resolved_at: root.resolved_at,
        resolved_by: person(root.resolved_by.take(), root.resolved_name.take()),
        comments: {
            let replies = replies.remove(&root.id).unwrap_or_default();
            std::iter::once(root).chain(replies).map(&mut view).collect()
        },
    });
    Ok(threads.collect())
}

/// One thread as the caller sees it, with the dashboard's counts; `null` when it is gone.
async fn answer(conn: &mut AnyConnection, ctx: &OrgCtx, dashboard_id: &str, thread_id: &str) -> ApiResult<Json<Value>> {
    let sql = format!("{SELECT} WHERE c.dashboard_id = $1 AND c.id = $2 AND c.thread_id IS NULL");
    let root: Option<CommentRow> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(dashboard_id).bind(thread_id).fetch_optional(&mut *conn).await?;
    let thread = threads(conn, ctx, root.into_iter().collect()).await?.pop();
    Ok(Json(json!({ "thread": thread, "counts": counts(conn, dashboard_id).await? })))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Which {
    #[default]
    Open,
    Resolved,
    All,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListQuery {
    #[serde(default)]
    state: Which,
    /// Only the threads about this panel.
    panel_id: Option<String>,
    limit: Option<u32>,
    cursor: Option<String>,
}

/// The threads, newest first.
async fn list(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, dashboard_id)): Path<(String, String)>,
    QueryParams(q): QueryParams<ListQuery>,
) -> ApiResult<Json<Value>> {
    let limit = page_limit(q.limit)? as usize;
    let (time, id): (Option<i64>, Option<String>) = decode_cursor::<(i64, String)>(q.cursor.as_deref())?.unzip();
    let held = held(&state, &ctx, &dashboard_id).await?;
    let which = match q.state {
        Which::Open => " AND c.resolved_at IS NULL",
        Which::Resolved => " AND c.resolved_at IS NOT NULL",
        Which::All => "",
    };
    let sql = format!(
        "{SELECT} WHERE c.dashboard_id = $1 AND c.thread_id IS NULL{which} \
         AND (CAST($2 AS TEXT) IS NULL OR c.panel_id = $2) \
         AND (CAST($3 AS BIGINT) IS NULL OR c.created_at < $3 OR (c.created_at = $3 AND c.id < $4)) \
         ORDER BY c.created_at DESC, c.id DESC LIMIT $5"
    );
    let mut conn = state.db.acquire().await?;
    let mut rows: Vec<CommentRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(&dashboard_id)
        .bind(&q.panel_id)
        .bind(time)
        .bind(&id)
        .bind(limit as i64 + 1)
        .fetch_all(&mut *conn)
        .await?;
    let more = rows.len() > limit;
    rows.truncate(limit);
    let next_cursor = rows.last().filter(|_| more).map(|last| encode_cursor(&(last.created_at, &last.id)));
    let items = threads(&mut conn, &ctx, rows).await?;
    let counts = counts(&mut conn, &dashboard_id).await?;
    Ok(Json(json!({
        "items": items, "nextCursor": next_cursor, "counts": counts,
        "mayWrite": held.read_only.is_none(), "readOnly": held.read_only, "mayModerate": held.moderates,
    })))
}

async fn get_thread(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, dashboard_id, id)): Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    held(&state, &ctx, &dashboard_id).await?;
    let mut conn = state.db.acquire().await?;
    answer(&mut conn, &ctx, &dashboard_id, &id).await
}

// --- Writing ---

/// The text as it is stored, and whom it mentions.
fn clean(raw: &str) -> ApiResult<(String, BTreeSet<Mention>)> {
    // The bound on the whole text leaves room for the ids of the mentions.
    let text = clean_text(&raw.replace("\r\n", "\n"), "text", rules::MAX_CHARS + 60 * 100)
        .map_err(|e| e.with_field("text"))?;
    if text.is_empty() {
        return Err(ApiError::validation("text must not be empty").with_field("text"));
    }
    let (mentions, chars) = rules::mentions(&text);
    if chars > rules::MAX_CHARS {
        let e = ApiError::validation(format!("a comment has at most {} characters", rules::MAX_CHARS));
        return Err(e.with_field("text").because("comments.too_long").param("max", rules::MAX_CHARS));
    }
    if mentions.len() > rules::MAX_MENTIONS {
        let e = ApiError::validation(format!("a comment mentions at most {}", rules::MAX_MENTIONS));
        return Err(e.with_field("text").because("comments.too_many_mentions").param("max", rules::MAX_MENTIONS));
    }
    Ok((text, mentions))
}

/// Refuses a mention of someone who may not read the dashboard, with the same answer as for
/// someone who does not exist.
async fn check_mentions<'a>(
    state: &AppState,
    ctx: &OrgCtx,
    dashboard_id: &str,
    mentions: impl IntoIterator<Item = &'a Mention>,
) -> ApiResult<()> {
    let mut asked = HashMap::new();
    for mention in mentions {
        let fits = match mention {
            Mention::User(id) => reads(state, &ctx.org_id, id, dashboard_id).await?,
            Mention::Team(id) => {
                ctx.permissions.contains(&Permission::TeamsRead)
                    && team_reads(state, ctx, id, dashboard_id, &mut asked).await?
            }
        };
        if !fits {
            let e = ApiError::validation("the text mentions someone who cannot read this dashboard");
            return Err(e.with_field("text").because("comments.mention_unknown"));
        }
    }
    Ok(())
}

/// Whether a person of the organization (no service or technical account) may read the dashboard.
async fn reads(state: &AppState, org_id: &str, user_id: &str, dashboard_id: &str) -> ApiResult<bool> {
    let account: Option<(i64,)> = sqlx::query_as("SELECT service_account + technical FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(&state.db)
        .await?;
    if account != Some((0,)) {
        return Ok(false);
    }
    let Some(person) = crate::reports::run::member_ctx(state, org_id, user_id).await? else { return Ok(false) };
    authz::could_read_dashboard(&state.db, &person, dashboard_id).await
}

/// The most members of a team looked at for one who may read the dashboard.
const TEAM_SAMPLE: i64 = 50;

/// Whether some member of the team may read the dashboard: mentioning it reaches only those.
/// `asked` keeps who was asked already, so nobody in several teams is asked twice.
async fn team_reads(
    state: &AppState,
    ctx: &OrgCtx,
    team_id: &str,
    dashboard_id: &str,
    asked: &mut HashMap<String, bool>,
) -> ApiResult<bool> {
    let members: Vec<(String,)> = sqlx::query_as(
        "SELECT m.user_id FROM team_members m JOIN teams t ON t.id = m.team_id \
         WHERE t.org_id = $1 AND t.id = $2 ORDER BY m.user_id LIMIT $3",
    )
    .bind(&ctx.org_id)
    .bind(team_id)
    .bind(TEAM_SAMPLE)
    .fetch_all(&state.db)
    .await?;
    for (user_id,) in members {
        let may = match asked.get(&user_id) {
            Some(may) => *may,
            None => reads(state, &ctx.org_id, &user_id, dashboard_id).await?,
        };
        asked.insert(user_id, may);
        if may {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Stores whom a comment mentions, in place of what was stored. Someone deleted meanwhile is left
/// out.
async fn store_mentions(conn: &mut AnyConnection, comment_id: &str, mentions: &BTreeSet<Mention>) -> ApiResult<()> {
    sqlx::query("DELETE FROM comment_mentions WHERE comment_id = $1").bind(comment_id).execute(&mut *conn).await?;
    for mention in mentions {
        let (sql, id) = match mention {
            Mention::User(id) => (
                "INSERT INTO comment_mentions (id, comment_id, user_id) SELECT $1, $2, id FROM users WHERE id = $3",
                id,
            ),
            Mention::Team(id) => (
                "INSERT INTO comment_mentions (id, comment_id, team_id) SELECT $1, $2, id FROM teams WHERE id = $3",
                id,
            ),
        };
        sqlx::query(sql).bind(new_id()).bind(comment_id).bind(id).execute(&mut *conn).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TimeSpan {
    from: i64,
    to: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateComment {
    text: String,
    /// The thread it answers; without, it opens one.
    thread_id: Option<String>,
    /// For a new thread: the panel it is about, and the time or span.
    panel_id: Option<String>,
    time_range: Option<TimeSpan>,
}

async fn create(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, dashboard_id)): Path<(String, String)>,
    JsonBody(body): JsonBody<CreateComment>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    writable(&state, &ctx, &dashboard_id).await?;
    let (text, mentions) = clean(&body.text)?;
    if body.thread_id.is_some() && (body.panel_id.is_some() || body.time_range.is_some()) {
        let e = ApiError::validation("an answer belongs to its thread's panel and time");
        return Err(e.with_field("threadId"));
    }
    if let Some(range) = &body.time_range {
        check_span(range.from, Some(range.to)).map_err(|e| e.with_field("timeRange"))?;
    }
    let mut panel_title = None;
    if let Some(id) = &body.panel_id {
        let model = readable_model(&state, &ctx, &dashboard_id).await?;
        let panel = model.panels.into_iter().find(|p| &p.id == id);
        let Some(panel) = panel else {
            return Err(ApiError::validation("panelId is not a panel of the dashboard").with_field("panelId"));
        };
        panel_title = Some(panel.title);
    }
    count_write(&state, &ctx, &info)?;
    check_mentions(&state, &ctx, &dashboard_id, &mentions).await?;

    let id = new_id();
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    lock_live(&mut tx, &ctx.org_id, &dashboard_id).await?;
    match &body.thread_id {
        Some(thread) => {
            let root = root(&mut tx, &dashboard_id, thread).await?;
            if root.resolved_at.is_some() {
                return Err(conflict("the thread is marked as done; open it again first").because("comments.resolved"));
            }
            let (replies,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM comments WHERE thread_id = $1")
                .bind(thread)
                .fetch_one(&mut *tx)
                .await?;
            if replies >= rules::MAX_REPLIES {
                let e = conflict("the thread is full; start another one").because("comments.thread_full");
                return Err(e.param("max", rules::MAX_REPLIES));
            }
        }
        None => room_for_a_thread(&mut tx, &dashboard_id).await?,
    }
    sqlx::query(
        "INSERT INTO comments (id, org_id, dashboard_id, thread_id, panel_id, panel_title, from_ms, to_ms, author_id, \
         body, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
    )
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(&dashboard_id)
    .bind(&body.thread_id)
    .bind(&body.panel_id)
    .bind(&panel_title)
    .bind(body.time_range.as_ref().map(|r| r.from))
    .bind(body.time_range.as_ref().map(|r| r.to))
    .bind(&ctx.user.id)
    .bind(&text)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    store_mentions(&mut tx, &id, &mentions).await?;
    let thread = body.thread_id.unwrap_or_else(|| id.clone());
    record(&mut tx, &ctx, &info, now, "comment.created", &dashboard_id, &id, &thread).await?;
    let answer = answer(&mut tx, &ctx, &dashboard_id, &thread).await?;
    crate::db::commit(tx).await?;
    rules::changed(&state, &dashboard_id, &thread).await;
    Ok((StatusCode::CREATED, answer))
}

/// Refuses another open thread beyond the limit.
async fn room_for_a_thread(conn: &mut AnyConnection, dashboard_id: &str) -> ApiResult<()> {
    let (open,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM comments WHERE dashboard_id = $1 AND thread_id IS NULL AND resolved_at IS NULL",
    )
    .bind(dashboard_id)
    .fetch_one(&mut *conn)
    .await?;
    if open >= rules::MAX_OPEN_THREADS {
        let e = conflict("the dashboard has too many open threads; mark some as done");
        return Err(e.because("comments.too_many_threads").param("max", rules::MAX_OPEN_THREADS));
    }
    Ok(())
}

/// Records what happened to a comment; never its text.
#[expect(clippy::too_many_arguments, reason = "who, when, what and where, as the audit entry names them")]
async fn record(
    conn: &mut AnyConnection,
    ctx: &OrgCtx,
    info: &RequestInfo,
    now: i64,
    action: &'static str,
    dashboard_id: &str,
    comment_id: &str,
    thread_id: &str,
) -> ApiResult<()> {
    let actor = Actor { user_id: &ctx.user.id, info, at_ms: now };
    let summary = json!({ "commentId": comment_id, "threadId": thread_id });
    audit(conn, &actor, Some(&ctx.org_id), action, ("dashboard", dashboard_id), summary).await
}

async fn fetch(conn: &mut AnyConnection, dashboard_id: &str, id: &str) -> ApiResult<CommentRow> {
    let sql = format!("{SELECT} WHERE c.dashboard_id = $1 AND c.id = $2");
    let row: Option<CommentRow> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(dashboard_id).bind(id).fetch_optional(&mut *conn).await?;
    row.ok_or_else(ApiError::not_found)
}

/// The comment that opened a thread; a reply is not one.
async fn root(conn: &mut AnyConnection, dashboard_id: &str, id: &str) -> ApiResult<CommentRow> {
    let row = fetch(conn, dashboard_id, id).await?;
    if row.thread_id.is_some() { Err(ApiError::not_found()) } else { Ok(row) }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UpdateComment {
    text: String,
}

/// Changes the text; only for who wrote it.
async fn update(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, dashboard_id, id)): Path<(String, String, String)>,
    JsonBody(body): JsonBody<UpdateComment>,
) -> ApiResult<Json<Value>> {
    writable(&state, &ctx, &dashboard_id).await?;
    let (text, mentions) = clean(&body.text)?;
    let mut conn = state.db.acquire().await?;
    let row = fetch(&mut conn, &dashboard_id, &id).await?;
    drop(conn);
    if row.author_id.as_deref() != Some(ctx.user.id.as_str()) {
        return Err(ApiError::forbidden("only who wrote a comment changes it").because("comments.not_yours"));
    }
    count_write(&state, &ctx, &info)?;
    // Whom the comment mentions already may stay, also when they lost the right to read since.
    let (before, _) = rules::mentions(&row.body);
    check_mentions(&state, &ctx, &dashboard_id, mentions.difference(&before)).await?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    lock_live(&mut tx, &ctx.org_id, &dashboard_id).await?;
    let changed = sqlx::query(
        "UPDATE comments SET body = $1, edited_at = $2 WHERE dashboard_id = $3 AND id = $4 AND author_id = $5 \
         AND deleted_at IS NULL",
    )
    .bind(&text)
    .bind(now)
    .bind(&dashboard_id)
    .bind(&id)
    .bind(&ctx.user.id)
    .execute(&mut *tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(ApiError::not_found());
    }
    store_mentions(&mut tx, &id, &mentions).await?;
    let thread = row.thread_id.unwrap_or_else(|| id.clone());
    record(&mut tx, &ctx, &info, now, "comment.updated", &dashboard_id, &id, &thread).await?;
    let answer = answer(&mut tx, &ctx, &dashboard_id, &thread).await?;
    crate::db::commit(tx).await?;
    rules::changed(&state, &dashboard_id, &thread).await;
    Ok(answer)
}

/// Deletes a comment: one's own always, another's with write access to the dashboard. One that
/// others answered stays as a line without text; with the last answer it goes too.
async fn remove(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, dashboard_id, id)): Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    let held = held(&state, &ctx, &dashboard_id).await?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    lock_live(&mut tx, &ctx.org_id, &dashboard_id).await?;
    let row = fetch(&mut tx, &dashboard_id, &id).await?;
    if !held.moderates && row.author_id.as_deref() != Some(ctx.user.id.as_str()) {
        return Err(ApiError::forbidden("this comment is someone else's").because("comments.not_yours"));
    }
    if row.deleted_at.is_some() {
        return Err(ApiError::not_found());
    }
    let thread = row.thread_id.clone().unwrap_or_else(|| id.clone());
    let others: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM comments WHERE thread_id = $1 AND id <> $2")
        .bind(&thread)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await?;
    if row.thread_id.is_none() && others.0 > 0 {
        sqlx::query("UPDATE comments SET body = '', edited_at = NULL, deleted_at = $1, deleted_by = $2 WHERE id = $3")
            .bind(now)
            .bind(&ctx.user.id)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        store_mentions(&mut tx, &id, &BTreeSet::new()).await?;
    } else {
        sqlx::query("DELETE FROM comments WHERE id = $1").bind(&id).execute(&mut *tx).await?;
        if others.0 == 0 {
            sqlx::query("DELETE FROM comments WHERE id = $1 AND deleted_at IS NOT NULL")
                .bind(&thread)
                .execute(&mut *tx)
                .await?;
        }
    }
    record(&mut tx, &ctx, &info, now, "comment.deleted", &dashboard_id, &id, &thread).await?;
    let answer = answer(&mut tx, &ctx, &dashboard_id, &thread).await?;
    crate::db::commit(tx).await?;
    rules::changed(&state, &dashboard_id, &thread).await;
    Ok(answer)
}

async fn resolve(
    state: State<AppState>,
    ctx: Extension<OrgCtx>,
    info: Extension<RequestInfo>,
    path: Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    mark(state, ctx, info, path, true).await
}

async fn reopen(
    state: State<AppState>,
    ctx: Extension<OrgCtx>,
    info: Extension<RequestInfo>,
    path: Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    mark(state, ctx, info, path, false).await
}

/// Marks a thread as done or opens it again. One that is so already stays as it is.
async fn mark(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, dashboard_id, id)): Path<(String, String, String)>,
    done: bool,
) -> ApiResult<Json<Value>> {
    writable(&state, &ctx, &dashboard_id).await?;
    count_write(&state, &ctx, &info)?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    lock_live(&mut tx, &ctx.org_id, &dashboard_id).await?;
    let changes = root(&mut tx, &dashboard_id, &id).await?.resolved_at.is_some() != done;
    if changes {
        if !done {
            room_for_a_thread(&mut tx, &dashboard_id).await?;
        }
        sqlx::query("UPDATE comments SET resolved_at = $1, resolved_by = $2 WHERE id = $3")
            .bind(done.then_some(now))
            .bind(done.then_some(&ctx.user.id))
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        let action = if done { "comment.resolved" } else { "comment.reopened" };
        record(&mut tx, &ctx, &info, now, action, &dashboard_id, &id, &id).await?;
    }
    let answer = answer(&mut tx, &ctx, &dashboard_id, &id).await?;
    crate::db::commit(tx).await?;
    if changes {
        rules::changed(&state, &dashboard_id, &id).await;
    }
    Ok(answer)
}

// --- Whom to mention ---

/// The most names one search answers, and the most it looks at.
const MAX_FOUND: usize = 8;
/// At most this many matching names are asked whether they read the dashboard; a longer `q` finds
/// the others.
const MAX_CHECKED: usize = 200;
/// The most people asked in one search, the members of the matching teams included.
const MAX_ASKED: usize = 600;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MentionQuery {
    #[serde(default)]
    q: String,
}

/// At most `MAX_CHECKED` rows whose name holds `q`, those that begin with it first, then by name.
fn matching<T>(rows: Vec<T>, q: &str, name: impl Fn(&T) -> &str) -> Vec<T> {
    let q = q.trim().to_lowercase();
    let mut found: Vec<(bool, T)> = rows
        .into_iter()
        .filter_map(|row| {
            let lower = name(&row).to_lowercase();
            lower.contains(&q).then(|| (!lower.starts_with(&q), row))
        })
        .collect();
    found.sort_by(|(a, x), (b, y)| a.cmp(b).then_with(|| crate::collation::compare(name(x), name(y))));
    found.into_iter().map(|(_, row)| row).take(MAX_CHECKED).collect()
}

/// People and teams who may read the dashboard, by name. Never an address, and nothing about
/// anyone who may not read it.
async fn mentionable(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    headers: HeaderMap,
    Path((_, dashboard_id)): Path<(String, String)>,
    QueryParams(query): QueryParams<MentionQuery>,
) -> ApiResult<Json<Value>> {
    writable(&state, &ctx, &dashboard_id).await?;
    if query.q.chars().count() > 100 {
        return Err(ApiError::validation("q has at most 100 characters").with_field("q"));
    }
    let network = info.client_ip.to_string();
    let too_many = |wait| {
        ApiError::rate_limited("too many searches", wait)
            .because("comments.too_many_searches")
            .param("max", rules::SEARCHES_PER_MINUTE)
    };
    state.comments.searches.try_acquire(&ctx.user.id, &network, state.clock.monotonic_ms()).map_err(too_many)?;
    // One at a time per person: a search asks for the rights of many people.
    let Some(_searching) = state.comments.searching.enter(&ctx.user.id, 1, rules::SEARCH_WAIT).await else {
        return Err(too_many(std::time::Duration::from_secs(1)));
    };
    let members: Vec<(String, String)> = sqlx::query_as(
        "SELECT u.id, u.name FROM org_members m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND u.id <> $2 \
         AND u.disabled = 0 AND u.service_account = 0 AND u.technical = 0",
    )
    .bind(&ctx.org_id)
    .bind(&ctx.user.id)
    .fetch_all(&state.read_db)
    .await?;
    let mut asked = HashMap::new();
    let mut found = Vec::new();
    for (id, name) in matching(members, &query.q, |m| &m.1) {
        let may = reads(&state, &ctx.org_id, &id, &dashboard_id).await?;
        asked.insert(id.clone(), may);
        if may {
            found.push((id, name));
            if found.len() == MAX_FOUND {
                break;
            }
        }
    }
    let ids = found.iter().map(|(id, _)| id.clone()).collect();
    let about =
        super::profiles::about(&state, &ctx.user, &super::profiles::session_hash(&headers, &info)?, ids).await?;
    let people: Vec<Value> = found
        .into_iter()
        .map(|(id, name)| {
            let (job, picture) = about.get(&id).cloned().unwrap_or_default();
            json!({ "id": id, "name": name, "job": job, "picture": picture })
        })
        .collect();

    let mut teams = Vec::new();
    if ctx.permissions.contains(&Permission::TeamsRead) {
        let rows: Vec<(String, String, i64)> = sqlx::query_as(
            "SELECT t.id, t.name, COUNT(m.user_id) FROM teams t JOIN team_members m ON m.team_id = t.id \
             WHERE t.org_id = $1 GROUP BY t.id, t.name",
        )
        .bind(&ctx.org_id)
        .fetch_all(&state.read_db)
        .await?;
        for (id, name, members) in matching(rows, &query.q, |t| &t.1) {
            if teams.len() == MAX_FOUND || asked.len() >= MAX_ASKED {
                break;
            }
            if team_reads(&state, &ctx, &id, &dashboard_id, &mut asked).await? {
                teams.push(json!({ "id": id, "name": name, "members": members }));
            }
        }
    }
    Ok(Json(json!({ "people": people, "teams": teams })))
}
