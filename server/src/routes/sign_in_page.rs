//! The freely designed sign-in page (docs/api/sign-in-page.md): its picture, the own text pages and
//! the sign-in methods it shows. Its other choices are server settings (`admin_settings`), and what
//! anyone may read of them is part of `GET /branding`.

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::branding::{etag_matches, versioned};
use super::support::{Actor, audit, conflict};
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::auth::SessionUser;
use crate::authz::Access;
use crate::error::{ApiError, ApiResult};
use crate::extract::JsonBody;
use crate::net::RequestInfo;
use crate::settings;
use crate::sign_in_page::pages::{self, TextPage};
use crate::sign_in_page::picture::{self, Refused};
use crate::sign_in_page::{self, FORM_KEY, METHODS_KEY, methods};
use crate::sso::store;

pub fn routes() -> Vec<RouteDef> {
    use Method as M;
    vec![
        route(M::GET, "/branding/sign-in-picture", Access::Public, get_picture),
        route(M::GET, "/pages/{slug}", Access::Public, get_page),
        route(M::GET, "/admin/branding/sign-in-picture", Access::ServerAdmin, picture_info),
        route(M::PUT, "/admin/branding/sign-in-picture", Access::ServerAdmin, put_picture).body_limit(MAX_UPLOAD_BYTES),
        route(M::DELETE, "/admin/branding/sign-in-picture", Access::ServerAdmin, delete_picture),
        route(M::POST, "/admin/branding/sign-in-picture/restore", Access::ServerAdmin, restore_picture),
        route(M::GET, "/admin/pages", Access::ServerAdmin, list_pages),
        route(M::PUT, "/admin/pages/{slug}", Access::ServerAdmin, put_page).body_limit(MAX_PAGE_BYTES),
        route(M::DELETE, "/admin/pages/{slug}", Access::ServerAdmin, delete_page),
        route(M::GET, "/admin/sign-in/methods", Access::ServerAdmin, get_methods),
        route(M::PUT, "/admin/sign-in/methods", Access::ServerAdmin, put_methods),
    ]
}

/// The largest upload request: a picture of `picture::MAX_BYTES` as base64 plus its envelope.
const MAX_UPLOAD_BYTES: usize = picture::MAX_BYTES / 3 * 4 + 4 * 1024;
/// Two texts of 50,000 characters, each up to 4 bytes long or escaped, plus their envelope.
const MAX_PAGE_BYTES: usize = 700 * 1024;
const MAX_FILE_NAME_CHARS: usize = 120;

// The picture

async fn get_picture(State(state): State<AppState>, uri: Uri, headers: HeaderMap) -> ApiResult<Response> {
    let Some((content_type, sha)) = picture::current(&state.read_db).await? else {
        return Err(ApiError::not_found());
    };
    let etag = format!("\"{sha}\"");
    let fresh =
        headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()).is_some_and(|v| etag_matches(v, &etag));
    let mut res = if fresh {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        // Replaced between the two reads: the page asks again with the new address.
        let bytes = picture::bytes(&state, &sha).await?.ok_or_else(ApiError::not_found)?;
        Response::new(Body::from(bytes))
    };
    let h = res.headers_mut();
    if let Ok(v) = HeaderValue::from_str(&content_type) {
        h.insert(header::CONTENT_TYPE, v);
    }
    if let Ok(v) = HeaderValue::from_str(&etag) {
        h.insert(header::ETAG, v);
    }
    let cache = if versioned(uri.query(), &sha) { "public, max-age=31536000, immutable" } else { "no-cache" };
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    h.insert(header::CONTENT_DISPOSITION, HeaderValue::from_static("inline"));
    // The file is a picture and nothing else, also when someone opens its address.
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox"));
    Ok(res)
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct PictureInfo {
    #[serde(skip)]
    id: String,
    content_type: String,
    sha256: String,
    width: i64,
    height: i64,
    bytes: i64,
    file_name: String,
    updated_at: i64,
    /// Who uploaded it; `null` when that account is gone.
    updated_by: Option<String>,
}

/// The picture in use and the one before it, for the settings page.
#[derive(Serialize)]
struct Pictures {
    current: Option<PictureInfo>,
    previous: Option<PictureInfo>,
}

async fn pictures<'c, E>(db: E) -> ApiResult<Json<Pictures>>
where
    E: sqlx::Executor<'c, Database = sqlx::Any>,
{
    let rows: Vec<PictureInfo> = sqlx::query_as(
        "SELECT p.id, p.content_type, p.sha256, p.width, p.height, p.bytes, p.file_name, p.updated_at, \
         u.name AS updated_by FROM sign_in_pictures p LEFT JOIN users u ON u.id = p.updated_by",
    )
    .fetch_all(db)
    .await?;
    let mut out = Pictures { current: None, previous: None };
    for row in rows {
        match row.id.as_str() {
            "current" => out.current = Some(row),
            "previous" => out.previous = Some(row),
            _ => {}
        }
    }
    Ok(Json(out))
}

async fn picture_info(State(state): State<AppState>) -> ApiResult<Json<Pictures>> {
    pictures(&state.db).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PictureUpload {
    /// The file, base64. Its type is read from its content.
    data: String,
    #[serde(default)]
    file_name: String,
}

/// The name of the uploaded file for the settings page and the audit log: without folders and
/// without characters that cannot be seen.
fn file_name(sent: &str) -> String {
    let name = sent.rsplit(['/', '\\']).next().unwrap_or_default();
    let name: String = name
        .chars()
        .filter(|c| !c.is_control() && !crate::text::is_invisible_format(*c) && !crate::text::is_line_separator(*c))
        .take(MAX_FILE_NAME_CHARS)
        .collect();
    name.trim().to_string()
}

fn refused(why: Refused) -> ApiError {
    let error = |message: &str| ApiError::validation(message.to_string()).with_field("data");
    match why {
        Refused::Type => error("the file is not a PNG, JPEG or WebP picture").because("sign_in_page.picture_type"),
        Refused::Damaged => error("the picture is damaged").because("sign_in_page.picture_damaged"),
        Refused::Animated => error("the picture moves; upload a still one").because("sign_in_page.picture_animated"),
        Refused::Cmyk => {
            error("the picture has colors for print (CMYK); save it as RGB").because("sign_in_page.picture_cmyk")
        }
        Refused::TooLarge { width, height } => error("the picture has too many pixels")
            .because("sign_in_page.picture_pixels")
            .param("width", width)
            .param("height", height)
            .param("max", picture::MAX_EDGE),
    }
}

async fn put_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    JsonBody(body): JsonBody<PictureUpload>,
) -> ApiResult<Json<Pictures>> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.data.trim())
        .map_err(|_| ApiError::validation("the picture is not valid base64").with_field("data"))?;
    if bytes.len() > picture::MAX_BYTES {
        return Err(ApiError::validation("the picture takes at most 2 MB")
            .with_field("data")
            .because("sign_in_page.picture_bytes"));
    }
    let clean = picture::clean(&bytes).map_err(refused)?;
    let sha = hex::encode(Sha256::digest(&clean.bytes));
    let name = file_name(&body.file_name);
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    picture::retire(&mut tx).await?;
    picture::store(&mut tx, &clean, &sha, &name, &user.id, now).await?;
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    let summary = json!({ "fileName": name, "contentType": clean.content_type, "bytes": clean.bytes.len(),
                          "width": clean.width, "height": clean.height });
    audit(&mut tx, &actor, None, "branding.sign_in_picture_updated", ("sign_in_picture", ""), summary).await?;
    let answer = pictures(&mut *tx).await?;
    crate::db::commit(tx).await?;
    Ok(answer)
}

async fn delete_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
) -> ApiResult<Json<Pictures>> {
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    if picture::current(&mut *tx).await?.is_none() {
        return Err(ApiError::not_found());
    }
    picture::retire(&mut tx).await?;
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    audit(&mut tx, &actor, None, "branding.sign_in_picture_removed", ("sign_in_picture", ""), json!({})).await?;
    let answer = pictures(&mut *tx).await?;
    crate::db::commit(tx).await?;
    Ok(answer)
}

/// Undo of the last upload or removal: the previous picture and the current one change places (a
/// missing one counts as "no picture").
async fn restore_picture(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
) -> ApiResult<Json<Pictures>> {
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    if !picture::swap(&mut tx).await? {
        return Err(ApiError::not_found());
    }
    let answer = pictures(&mut *tx).await?;
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    let summary = json!({ "picture": answer.current.is_some() });
    audit(&mut tx, &actor, None, "branding.sign_in_picture_restored", ("sign_in_picture", ""), summary).await?;
    crate::db::commit(tx).await?;
    Ok(answer)
}

// Own text pages

#[derive(Deserialize)]
pub struct Reader {
    /// The language of the page that asks.
    #[serde(default)]
    pub lang: Option<String>,
}

async fn get_page(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(reader): Query<Reader>,
) -> ApiResult<Json<Value>> {
    let row = pages::by_slug(&state.read_db, &slug).await?.ok_or_else(ApiError::not_found)?;
    let page = row.page()?;
    let (language, default_language) = sign_in_page::language(&state, reader.lang.as_deref()).await?;
    Ok(Json(json!({
        "slug": row.slug,
        "title": page.title.pick(&language, &default_language),
        "text": page.text.pick(&language, &default_language),
    })))
}

fn page_value(row: &pages::Row) -> ApiResult<Value> {
    let page = row.page()?;
    Ok(json!({ "slug": row.slug, "title": page.title, "text": page.text, "version": row.version,
               "updatedAt": row.updated_at }))
}

async fn list_pages(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let items = pages::all(&state.db).await?.iter().map(page_value).collect::<ApiResult<Vec<_>>>()?;
    Ok(Json(json!({ "items": items, "nextCursor": null })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PageBody {
    title: sign_in_page::Localized,
    text: sign_in_page::Localized,
    /// The version read before, 0 for a new page.
    version: i64,
}

async fn put_page(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    Path(slug): Path<String>,
    JsonBody(body): JsonBody<PageBody>,
) -> ApiResult<Json<Value>> {
    if !crate::sso::valid_slug(&slug) {
        return Err(ApiError::validation("the address takes 1 to 40 of a-z, 0-9 and -")
            .with_field("slug")
            .because("sign_in_page.slug_invalid"));
    }
    let page = TextPage { title: body.title, text: body.text };
    page.check().map_err(|(field, e)| ApiError::validation(e).with_field(field))?;
    let doc = serde_json::to_string(&page).map_err(|e| ApiError::internal("sign-in page", e))?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    let before = pages::by_slug(&mut *tx, &slug).await?;
    if before.as_ref().map_or(0, |row| row.version) != body.version {
        let current = before.as_ref().map(page_value).transpose()?.unwrap_or(Value::Null);
        return Err(ApiError::version_conflict(current));
    }
    if before.is_none() {
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM sign_in_pages").fetch_one(&mut *tx).await?;
        if count >= pages::MAX_PAGES {
            return Err(conflict("there are five pages already")
                .because("sign_in_page.page_limit")
                .param("max", pages::MAX_PAGES));
        }
    }
    let version = body.version + 1;
    let saved = sqlx::query(
        "INSERT INTO sign_in_pages (slug, doc, version, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5) \
         ON CONFLICT (slug) DO UPDATE SET doc = excluded.doc, version = excluded.version, \
         updated_by = excluded.updated_by, updated_at = excluded.updated_at WHERE sign_in_pages.version = $6",
    )
    .bind(&slug)
    .bind(&doc)
    .bind(version)
    .bind(&user.id)
    .bind(now)
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if saved == 0 {
        return Err(ApiError::busy());
    }
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    let summary = json!({ "slug": slug, "version": version });
    audit(&mut tx, &actor, None, "branding.page_saved", ("sign_in_page", &slug), summary).await?;
    crate::db::commit(tx).await?;
    Ok(Json(page_value(&pages::Row { slug, doc, version, updated_at: now })?))
}

async fn delete_page(
    State(state): State<AppState>,
    Extension(user): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    Path(slug): Path<String>,
) -> ApiResult<StatusCode> {
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    let gone = sqlx::query("DELETE FROM sign_in_pages WHERE slug = $1").bind(&slug).execute(&mut *tx).await?;
    if gone.rows_affected() == 0 {
        return Err(ApiError::not_found());
    }
    let actor = Actor { user_id: &user.id, info: &info, at_ms: now };
    audit(&mut tx, &actor, None, "branding.page_deleted", ("sign_in_page", &slug), json!({ "slug": slug })).await?;
    crate::db::commit(tx).await?;
    Ok(StatusCode::NO_CONTENT)
}

// The methods on the page

async fn methods_value(state: &AppState, info: &RequestInfo) -> ApiResult<Value> {
    use crate::settings::Source;
    let setting = settings::effective(state, METHODS_KEY).await?;
    let form = settings::effective(state, FORM_KEY).await?;
    let stored = methods::read(&setting.value).unwrap_or_default();
    let providers = store::all(&state.db).await?;
    let policy = crate::sso::local_policy(state).await?;
    // A passkey needs a host name and its place among the methods; without them the page has no button.
    let passkey = super::passkey_sign_in::available(state, info).await?;
    let changeable = |source: Source| matches!(source, Source::Database | Source::Default);
    let list: Vec<Value> = methods::arrange(&stored, &providers)
        .into_iter()
        .map(|m| match providers.iter().find(|p| p.id == m.id) {
            Some(p) => json!({ "id": m.id, "kind": p.kind, "slug": p.slug, "name": p.name, "enabled": p.enabled != 0,
                               "label": m.label, "shown": m.shown }),
            None => {
                let shown = if m.id == methods::PASSWORD { policy.password_form != "hidden" } else { m.shown };
                let enabled = m.id != methods::PASSKEY || passkey;
                json!({ "id": m.id, "kind": m.id, "enabled": enabled, "label": m.label, "shown": shown })
            }
        })
        .collect();
    let directories: Vec<&str> =
        providers.iter().filter(|p| p.kind == "ldap" && p.enabled != 0).map(|p| p.name.as_str()).collect();
    Ok(json!({
        "methods": list,
        "arranged": !stored.is_empty(),
        "passwordForm": policy.password_form,
        "localSignIn": policy.local_on,
        "directories": directories,
        "version": sign_in_page::ways_version(state).await?,
        "readOnly": !changeable(setting.source) || !changeable(form.source),
        // `KALZIT_SIGNIN_PAGE=default`: visitors see the standard page whatever is set here.
        "ignored": sign_in_page::ignored(state),
    }))
}

async fn get_methods(State(state): State<AppState>, Extension(info): Extension<RequestInfo>) -> ApiResult<Json<Value>> {
    Ok(Json(methods_value(&state, &info).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MethodsBody {
    /// In their new order; an empty list goes back to the order without a choice.
    methods: Vec<methods::Method>,
    password_form: String,
    version: i64,
    /// `false` puts the providers in this order and keeps no choice: the undo of the first change.
    #[serde(default = "yes")]
    arranged: bool,
}

fn yes() -> bool {
    true
}

/// The refusal when a change leaves the page without a way in for everyone.
pub(super) fn no_way_in() -> ApiError {
    conflict("at least one sign-in method must be on the page").because("sign_in_page.last_method")
}

async fn put_methods(
    State(state): State<AppState>,
    Extension(admin): Extension<SessionUser>,
    Extension(info): Extension<RequestInfo>,
    JsonBody(body): JsonBody<MethodsBody>,
) -> ApiResult<Json<Value>> {
    let form = settings::find(FORM_KEY, settings::Scope::Server).ok_or_else(ApiError::not_found)?;
    settings::validate(form, &json!(body.password_form))
        .map_err(|e| ApiError::validation(e).with_field("passwordForm"))?;
    methods::check_value(METHODS_KEY, &json!(body.methods))
        .map_err(|e| ApiError::validation(e).with_field("methods"))?;
    let now = state.clock.now_ms();
    let keys = [(METHODS_KEY, Value::Null), (FORM_KEY, Value::Null)];
    let stored = super::sso::stored_settings(&state, &keys).await?;
    let policy = crate::sso::local_policy(&state).await?;
    let mut tx = crate::db::begin(&state.db).await?;
    if sign_in_page::stored_ways_version(&mut tx).await? != body.version {
        tx.rollback().await?;
        settings::cache(&state).invalidate(None);
        return Err(ApiError::version_conflict(methods_value(&state, &info).await?));
    }
    let providers = store::all(&mut *tx).await?;
    let mut after = methods::arrange(&body.methods, &providers);
    if !body.arranged {
        after = after.iter().map(|m| methods::Method::named(&m.id)).collect();
    }
    let wanted = crate::sso::LocalPolicy { password_form: body.password_form.clone(), ..policy.clone() };
    if !methods::way_in(&after, &providers, &wanted) {
        // What was already so is not made worse (every provider paused, for example): the page
        // shows whatever is left then.
        let before = methods::read(&stored[0].value).unwrap_or_default();
        if methods::way_in(&methods::arrange(&before, &providers), &providers, &policy) {
            return Err(no_way_in());
        }
    }
    let kept = if body.methods.is_empty() || !body.arranged { json!([]) } else { json!(after) };
    let values = [(METHODS_KEY, kept), (FORM_KEY, json!(body.password_form))];
    super::sso::store_settings(&mut tx, &values, &stored, &admin.id, now).await?;
    if !body.methods.is_empty() {
        // The same order in the providers' own list, which the sign-in settings show and a release
        // that does not know the methods goes by. Directories keep theirs, after the buttons.
        let buttons = after.iter().filter_map(|m| providers.iter().find(|p| p.id == m.id));
        let directories = providers.iter().filter(|p| !methods::has_button(p));
        for (position, provider) in buttons.chain(directories).enumerate() {
            sqlx::query("UPDATE sso_providers SET position = $1 WHERE id = $2")
                .bind(position as i64)
                .bind(&provider.id)
                .execute(&mut *tx)
                .await?;
        }
    }
    let name =
        |m: &methods::Method| providers.iter().find(|p| p.id == m.id).map_or_else(|| m.id.clone(), |p| p.name.clone());
    let order: Vec<String> = after.iter().map(name).collect();
    let hidden: Vec<String> = after.iter().filter(|m| !m.shown).map(name).collect();
    let actor = Actor { user_id: &admin.id, info: &info, at_ms: now };
    let summary = json!({ "order": order, "notShown": hidden, "passwordForm": body.password_form });
    audit(&mut tx, &actor, None, "sso.methods_changed", ("settings", METHODS_KEY), summary).await?;
    crate::db::commit(tx).await?;
    settings::cache(&state).invalidate(None);
    Ok(Json(methods_value(&state, &info).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_name_is_only_a_name() {
        assert_eq!(file_name("hafen-nordheim.jpg"), "hafen-nordheim.jpg");
        assert_eq!(file_name("C:\\Users\\Ada\\hafen.jpg"), "hafen.jpg");
        assert_eq!(file_name("../../etc/passwd"), "passwd");
        assert_eq!(file_name("gpj.\u{202E}exe\n"), "gpj.exe");
        assert_eq!(file_name(&"x".repeat(500)).len(), MAX_FILE_NAME_CHARS);
        assert_eq!(file_name(""), "");
    }

    #[test]
    fn the_largest_picture_fits_into_a_request() {
        assert!(picture::MAX_BYTES.div_ceil(3) * 4 + 1024 < MAX_UPLOAD_BYTES);
    }
}
