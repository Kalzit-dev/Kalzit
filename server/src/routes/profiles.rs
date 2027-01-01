//! Profile pictures and what people read about each other (docs/api/profiles.md).
//!
//! Someone sees a person's picture and task when they share an organization that is not in the
//! trash, or are a server admin; everyone else gets the answer of an unknown person.

use std::collections::HashMap;

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::branding::etag_matches;
use super::support::{Actor, QueryParams, audit};
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::auth::{SessionUser, org_gate};
use crate::authz::{Access, OrgCtx, Permission};
use crate::error::{ApiError, ApiResult};
use crate::net::RequestInfo;
use crate::pictures::{self, Crop};
use crate::settings;

pub fn routes() -> Vec<RouteDef> {
    use Access::{Authenticated, Org, ServerAdmin};
    vec![
        route(Method::GET, "/people", Authenticated, list_people),
        route(Method::GET, "/users/{userId}/picture", Authenticated, get_picture),
        route(Method::GET, "/me/picture", Authenticated, own_picture),
        route(Method::PUT, "/me/picture", Authenticated, put_picture),
        route(Method::DELETE, "/me/picture", Authenticated, delete_own_picture),
        route(
            Method::DELETE,
            "/orgs/{orgId}/members/{userId}/picture",
            Org(Permission::UsersWrite),
            delete_member_picture,
        )
        .people_only(),
        route(Method::DELETE, "/admin/users/{userId}/picture", ServerAdmin, delete_user_picture),
    ]
}

async fn is_on(state: &AppState, key: &'static str) -> ApiResult<bool> {
    Ok(settings::get(state, key).await?.as_bool().unwrap_or(false))
}

/// Of `ids`, the people `viewer` may read about, each with whether their picture shows too: some
/// organization the two share must have pictures on. An organization whose sign-in rules refuse the
/// session (`auth::org_gate`) counts for nothing, as in every request into it.
async fn visible(
    state: &AppState,
    viewer: &SessionUser,
    session_hash: &str,
    ids: &[String],
) -> ApiResult<HashMap<String, bool>> {
    let mut seen: HashMap<String, bool> = HashMap::new();
    if viewer.is_server_admin != 0 {
        let sql = format!("SELECT id FROM users WHERE id IN ({})", marks(ids.len(), 0));
        let mut query = sqlx::query_as::<_, (String,)>(sqlx::AssertSqlSafe(sql));
        for id in ids {
            query = query.bind(id);
        }
        seen.extend(query.fetch_all(&state.read_db).await?.into_iter().map(|(id,)| (id, true)));
    } else {
        let sql = format!(
            "SELECT a.org_id, a.role, CASE WHEN s.value = 'false' THEN 0 ELSE 1 END, b.user_id FROM org_members a \
             JOIN org_members b ON b.org_id = a.org_id JOIN orgs o ON o.id = a.org_id \
             LEFT JOIN org_settings s ON s.org_id = o.id AND s.key = '{}' \
             WHERE a.user_id = $1 AND o.deleted_at IS NULL AND b.user_id IN ({}) ORDER BY a.org_id",
            pictures::ORG_ENABLED,
            marks(ids.len(), 1)
        );
        let mut query = sqlx::query_as::<_, (String, String, i64, String)>(sqlx::AssertSqlSafe(sql)).bind(&viewer.id);
        for id in ids {
            query = query.bind(id);
        }
        let mut open: HashMap<String, bool> = HashMap::new();
        for (org_id, role, shows, id) in query.fetch_all(&state.read_db).await? {
            let lets_in = match open.get(&org_id) {
                Some(known) => *known,
                None => {
                    let known = match org_gate::check(state, viewer, session_hash, &org_id, &role).await {
                        Ok(()) => true,
                        Err(e) if org_gate::is_gate_error(&e) => false,
                        Err(e) => return Err(e),
                    };
                    open.insert(org_id, known);
                    known
                }
            };
            if lets_in {
                *seen.entry(id).or_default() |= shows != 0;
            }
        }
    }
    if ids.contains(&viewer.id) {
        seen.insert(viewer.id.clone(), true);
    }
    Ok(seen)
}

/// The session of a request, for the sign-in rules of organizations.
pub(super) fn session_hash(headers: &HeaderMap, info: &RequestInfo) -> ApiResult<String> {
    let token = crate::auth::session::read_cookie(headers, info.https).ok_or_else(ApiError::unauthenticated)?;
    Ok(crate::auth::session::hash_token(&token))
}

/// `$n` marks for `count` values after `before` others.
fn marks(count: usize, before: usize) -> String {
    (1..=count).map(|i| format!("${}", i + before)).collect::<Vec<_>>().join(", ")
}

/// Which stored picture shows: the person's own, else the sign-in service's while that is on.
fn shown<T>(rows: &[(String, T)], from_sign_in: bool) -> Option<&(String, T)> {
    let of = |origin: &str| rows.iter().find(|(o, _)| o == origin);
    of("own").or_else(|| of("provider").filter(|_| from_sign_in))
}

/// The most people one request asks about.
const MAX_PEOPLE: usize = 100;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PeopleQuery {
    /// User ids, separated by commas.
    ids: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PersonView {
    user_id: String,
    job: String,
    /// The version of the picture that shows, for its address (`v`); `null` for initials.
    picture: Option<String>,
}

/// `GET /people?ids=`: those of the people the caller may read about; the others are left out.
async fn list_people(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    headers: HeaderMap,
    QueryParams(query): QueryParams<PeopleQuery>,
) -> ApiResult<Json<Value>> {
    let mut ids: Vec<String> = query.ids.split(',').map(str::trim).filter(|i| !i.is_empty()).map(Into::into).collect();
    ids.sort();
    ids.dedup();
    if ids.len() > MAX_PEOPLE {
        return Err(ApiError::validation(format!("ask about at most {MAX_PEOPLE} people")).with_field("ids"));
    }
    if ids.is_empty() {
        return Ok(Json(json!({ "items": [] })));
    }
    let mut about = about(&state, &user, &session_hash(&headers, &info)?, ids).await?.into_iter().collect::<Vec<_>>();
    about.sort();
    let items: Vec<PersonView> =
        about.into_iter().map(|(user_id, (job, picture))| PersonView { user_id, job, picture }).collect();
    Ok(Json(json!({ "items": items })))
}

/// The task and the version of the picture that shows, of those of `ids` the viewer may read
/// about (at most `MAX_PEOPLE`).
pub(super) async fn about(
    state: &AppState,
    viewer: &SessionUser,
    session_hash: &str,
    mut ids: Vec<String>,
) -> ApiResult<HashMap<String, (String, Option<String>)>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let seen = visible(state, viewer, session_hash, &ids).await?;
    ids.retain(|id| seen.contains_key(id));
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let marks = marks(ids.len(), 0);
    let sql = format!("SELECT user_id, job FROM profile_details WHERE user_id IN ({marks})");
    let mut query = sqlx::query_as::<_, (String, String)>(sqlx::AssertSqlSafe(sql));
    for id in &ids {
        query = query.bind(id);
    }
    let mut jobs: HashMap<String, String> = query.fetch_all(&state.read_db).await?.into_iter().collect();
    let mut stored: HashMap<String, Vec<(String, String)>> = HashMap::new();
    if is_on(state, pictures::ENABLED).await? {
        let sql = format!("SELECT user_id, origin, sha256 FROM profile_pictures WHERE user_id IN ({marks})");
        let mut query = sqlx::query_as::<_, (String, String, String)>(sqlx::AssertSqlSafe(sql));
        for id in &ids {
            query = query.bind(id);
        }
        for (id, origin, sha) in query.fetch_all(&state.read_db).await? {
            stored.entry(id).or_default().push((origin, sha));
        }
    }
    let from_sign_in = is_on(state, pictures::FROM_SIGN_IN).await?;
    let known = ids
        .into_iter()
        .map(|id| {
            let rows = stored.get(&id).filter(|_| seen[&id]);
            let picture = rows.and_then(|r| shown(r, from_sign_in)).map(|(_, sha)| version(sha));
            (id.clone(), (jobs.remove(&id).unwrap_or_default(), picture))
        })
        .collect();
    Ok(known)
}

/// The part of the picture's hash that stands in its address.
fn version(sha: &str) -> String {
    sha.chars().take(16).collect()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PictureQuery {
    size: Option<u32>,
    /// Makes the address differ with every picture, for the page that shows it; not read here.
    #[serde(rename = "v")]
    _v: Option<String>,
}

/// `GET /users/{userId}/picture`. Every reason not to show it answers the same `404`.
async fn get_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    Path(user_id): Path<String>,
    QueryParams(query): QueryParams<PictureQuery>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    let column = match query.size.unwrap_or(pictures::SIZES[1]) {
        64 => "small",
        128 => "medium",
        256 => "large",
        _ => return Err(ApiError::validation("size is 64, 128 or 256").with_field("size")),
    };
    if !is_on(&state, pictures::ENABLED).await? {
        return Err(ApiError::not_found());
    }
    let ids = [user_id];
    if visible(&state, &user, &session_hash(&headers, &info)?, &ids).await?.get(&ids[0]) != Some(&true) {
        return Err(ApiError::not_found());
    }
    let sql = format!("SELECT origin, sha256, {column} FROM profile_pictures WHERE user_id = $1");
    let rows: Vec<(String, String, String)> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(&ids[0]).fetch_all(&state.read_db).await?;
    let rows: Vec<_> = rows.into_iter().map(|(origin, sha, data)| (origin, (sha, data))).collect();
    let from_sign_in = is_on(&state, pictures::FROM_SIGN_IN).await?;
    let (_, (sha, data)) = shown(&rows, from_sign_in).ok_or_else(ApiError::not_found)?;

    let etag = format!("\"{}-{column}\"", version(sha));
    let known =
        headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()).is_some_and(|v| etag_matches(v, &etag));
    let mut res = if known {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| ApiError::internal("profile picture", format!("the stored picture is not base64: {e}")))?;
        Response::new(Body::from(bytes))
    };
    let h = res.headers_mut();
    h.insert(header::ETAG, HeaderValue::from_str(&etag).map_err(|e| ApiError::internal("profile picture", e))?);
    for (name, value) in [
        // The browser asks every time, so whoever may no longer see it, or signs in after them, gets
        // nothing from its cache.
        (header::CACHE_CONTROL, "private, no-cache"),
        (header::VARY, "Cookie"),
        (header::CONTENT_TYPE, "image/jpeg"),
        (header::CONTENT_DISPOSITION, "inline; filename=\"picture.jpg\""),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox"),
        (header::HeaderName::from_static("cross-origin-resource-policy"), "same-origin"),
    ] {
        h.insert(name, HeaderValue::from_static(value));
    }
    Ok(res)
}

/// A person's own picture and what they may do with it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnPicture {
    /// Whether this server shows profile pictures.
    enabled: bool,
    /// The version that shows; `null` for initials.
    picture: Option<String>,
    /// `own` or `provider` (the sign-in service); `null` without one.
    origin: Option<String>,
    /// When an administrator removed the last one; `null` after a new upload.
    removed_at: Option<i64>,
    max_bytes: usize,
    max_uploads_per_hour: u32,
    /// How many of them are left now. Bringing a picture back takes one too.
    uploads_left: u32,
}

/// The server's settings of pictures, read before a transaction so that nothing inside it asks for a
/// second connection.
struct Rules {
    enabled: bool,
    from_sign_in: bool,
    max_bytes: usize,
}

impl Rules {
    async fn load(state: &AppState) -> ApiResult<Self> {
        Ok(Self {
            enabled: is_on(state, pictures::ENABLED).await?,
            from_sign_in: is_on(state, pictures::FROM_SIGN_IN).await?,
            max_bytes: pictures::max_bytes(state).await?,
        })
    }
}

async fn own(
    state: &AppState,
    rules: &Rules,
    conn: &mut sqlx::AnyConnection,
    user_id: &str,
) -> ApiResult<OwnPicture> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT origin, sha256 FROM profile_pictures WHERE user_id = $1")
        .bind(user_id)
        .fetch_all(&mut *conn)
        .await?;
    let removed: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT picture_removed_at FROM profile_details WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&mut *conn)
            .await?;
    let shows = shown(&rows, rules.from_sign_in).filter(|_| rules.enabled);
    Ok(OwnPicture {
        enabled: rules.enabled,
        picture: shows.map(|(_, sha)| version(sha)),
        origin: shows.map(|(origin, _)| origin.clone()),
        removed_at: removed.and_then(|(at,)| at),
        max_bytes: rules.max_bytes,
        max_uploads_per_hour: pictures::UPLOADS,
        uploads_left: state.pictures.uploads.left(user_id, state.clock.monotonic_ms()),
    })
}

async fn own_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
) -> ApiResult<Json<OwnPicture>> {
    let rules = Rules::load(&state).await?;
    let mut conn = state.read_db.acquire().await?;
    Ok(Json(own(&state, &rules, &mut conn, &user.id).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CropQuery {
    x: Option<u32>,
    y: Option<u32>,
    size: Option<u32>,
}

/// A size for people, exact and without decimals: `5 MB`, `1536 KB`.
fn size_text(bytes: usize) -> String {
    let kb = bytes / 1024;
    if kb >= 1024 && kb.is_multiple_of(1024) { format!("{} MB", kb / 1024) } else { format!("{kb} KB") }
}

fn too_large(max: usize) -> ApiError {
    ApiError::new(
        StatusCode::PAYLOAD_TOO_LARGE,
        "payload_too_large",
        format!("the file is larger than {}", size_text(max)),
    )
    .because("pictures.too_large")
    .param("maxBytes", max)
    .param("max", size_text(max))
}

/// `PUT /me/picture`: the body is the file itself. Its kind is read from its content; the name and
/// the `Content-Type` of the request decide nothing.
async fn put_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    QueryParams(query): QueryParams<CropQuery>,
    headers: HeaderMap,
    body: Body,
) -> ApiResult<Json<OwnPicture>> {
    let rules = Rules::load(&state).await?;
    if !rules.enabled {
        return Err(ApiError::new(StatusCode::CONFLICT, "conflict", "profile pictures are off on this server")
            .because("pictures.off"));
    }
    let crop = match (query.x, query.y, query.size) {
        (None, None, None) => None,
        (Some(x), Some(y), Some(size)) => Some(Crop { x, y, size }),
        _ => return Err(ApiError::validation("send x, y and size together").with_field("size")),
    };
    let max = rules.max_bytes;
    let announced = headers.get(header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok());
    if announced.is_some_and(|n: usize| n > max) {
        return Err(too_large(max));
    }
    // Before the file is read, so that a flood of uploads costs no more than its budget.
    let network = info.client_ip.to_string();
    state.pictures.uploads.try_acquire(&user.id, &network, state.clock.monotonic_ms()).map_err(|wait| {
        ApiError::rate_limited("too many uploads", wait).because("pictures.too_many").param("max", pictures::UPLOADS)
    })?;
    let bytes = axum::body::to_bytes(body, max).await.map_err(|e| {
        let long = std::error::Error::source(&e).is_some_and(|s| s.is::<http_body_util::LengthLimitError>());
        if long { too_large(max) } else { ApiError::validation("the file did not arrive whole") }
    })?;
    let copies = pictures::copies(&state, bytes.to_vec(), crop).await?.map_err(pictures::Refused::api)?;

    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    pictures::lock(&mut tx, &user.id).await?;
    pictures::store(&mut tx, &user.id, None, &copies, now).await?;
    sqlx::query("UPDATE profile_details SET picture_removed_at = NULL, updated_at = $1 WHERE user_id = $2")
        .bind(now)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    audit(&mut tx, &actor, None, "user.picture_uploaded", ("user", &user.id), json!({ "userId": user.id })).await?;
    let answer = own(&state, &rules, &mut tx, &user.id).await?;
    crate::db::commit(tx).await?;
    Ok(Json(answer))
}

/// Removes the person's own picture, and the sign-in service's shows again. Without an own one, the
/// service's goes until the service has another.
async fn delete_own_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
) -> ApiResult<Json<OwnPicture>> {
    let rules = Rules::load(&state).await?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    pictures::lock(&mut tx, &user.id).await?;
    let mut gone = sqlx::query("DELETE FROM profile_pictures WHERE user_id = $1 AND origin = 'own'")
        .bind(&user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        != 0;
    if !gone {
        gone = refuse_provider(&mut tx, &user.id, now).await?;
    }
    if gone {
        let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
        audit(&mut tx, &actor, None, "user.picture_removed", ("user", &user.id), json!({ "userId": user.id })).await?;
    }
    let answer = own(&state, &rules, &mut tx, &user.id).await?;
    crate::db::commit(tx).await?;
    Ok(Json(answer))
}

/// Removes the sign-in service's picture and remembers it, so that the next sign-in does not bring
/// the same one back. Answers whether there was one.
async fn refuse_provider(conn: &mut sqlx::AnyConnection, user_id: &str, now: i64) -> ApiResult<bool> {
    let kept: Option<(String,)> =
        sqlx::query_as("SELECT source_sha256 FROM profile_pictures WHERE user_id = $1 AND origin = 'provider'")
            .bind(user_id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some((source,)) = kept else { return Ok(false) };
    sqlx::query("DELETE FROM profile_pictures WHERE user_id = $1 AND origin = 'provider'")
        .bind(user_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "INSERT INTO profile_details (user_id, job, refused_source, updated_at) VALUES ($1, '', $2, $3) \
         ON CONFLICT (user_id) DO UPDATE SET refused_source = excluded.refused_source, \
         updated_at = excluded.updated_at",
    )
    .bind(user_id)
    .bind(source)
    .bind(now)
    .execute(&mut *conn)
    .await?;
    Ok(true)
}

/// An administrator takes a picture away, wherever it came from; the person reads when
/// (`OwnPicture::removed_at`) and may upload another.
async fn remove_for(conn: &mut sqlx::AnyConnection, actor: &Actor<'_>, org: Option<&str>, user: &str) -> ApiResult<()> {
    pictures::lock(conn, user).await?;
    let provider = refuse_provider(conn, user, actor.at_ms).await?;
    let own = sqlx::query("DELETE FROM profile_pictures WHERE user_id = $1").bind(user).execute(&mut *conn).await?;
    if !provider && own.rows_affected() == 0 {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO profile_details (user_id, job, picture_removed_at, updated_at) VALUES ($1, '', $2, $3) \
         ON CONFLICT (user_id) DO UPDATE SET picture_removed_at = excluded.picture_removed_at, \
         updated_at = excluded.updated_at",
    )
    .bind(user)
    .bind(actor.at_ms)
    .bind(actor.at_ms)
    .execute(&mut *conn)
    .await?;
    audit(conn, actor, org, "user.picture_removed_by_admin", ("user", user), json!({ "userId": user })).await
}

async fn delete_member_picture(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, user_id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let mut tx = crate::db::begin(&state.db).await?;
    let member: Option<(String,)> =
        sqlx::query_as("SELECT user_id FROM org_members WHERE org_id = $1 AND user_id = $2")
            .bind(&ctx.org_id)
            .bind(&user_id)
            .fetch_optional(&mut *tx)
            .await?;
    member.ok_or_else(ApiError::not_found)?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: state.clock.now_ms() };
    remove_for(&mut tx, &actor, Some(&ctx.org_id), &user_id).await?;
    crate::db::commit(tx).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_user_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    Path(user_id): Path<String>,
) -> ApiResult<StatusCode> {
    let mut tx = crate::db::begin(&state.db).await?;
    let known: Option<(String,)> =
        sqlx::query_as("SELECT id FROM users WHERE id = $1").bind(&user_id).fetch_optional(&mut *tx).await?;
    known.ok_or_else(ApiError::not_found)?;
    let actor = Actor { user_id: &user.id, info: &info, at_ms: state.clock.now_ms() };
    remove_for(&mut tx, &actor, None, &user_id).await?;
    crate::db::commit(tx).await?;
    Ok(StatusCode::NO_CONTENT)
}
