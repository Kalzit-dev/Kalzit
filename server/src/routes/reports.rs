//! Report routes (docs/guide/reports.md): the organization's reports, their runs, "send now", a
//! preview of a draft as PDF, the status with the limits in force, and the one-click unsubscribe
//! of addresses outside the organization. `reports:read` to see, `reports:write` to change, send
//! and preview (both from editor up). Reports on dashboards the caller cannot read do not exist
//! for them. Every change and every "send now" is audited, without addresses.

use std::collections::BTreeSet;

use axum::extract::{Path, State};
use axum::http::{Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use serde_json::json;

use super::support::{Actor, PageQuery, Paging, QueryParams, audit, clean_text, conflict};
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::authz::{Access, OrgCtx, Permission};
use crate::error::{ApiError, ApiResult};
use crate::extract::JsonBody;
use crate::net::RequestInfo;
use crate::reports::gather::{self, Spec};
use crate::reports::model::{
    MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS, MAX_PANELS, Recipient, Report, ReportFormat, ReportInput, ReportPreview,
    ReportRun, ReportTakeover, ReportTimeRange, ReportsStatus, RunStatus, SendNow,
};
use crate::reports::preview_files::PreviewFile;
use crate::reports::run::{self, RUN_COLUMNS, RunRow, Stored};
use crate::reports::{range, schedule};
use crate::shapes::Page;

pub fn routes() -> Vec<RouteDef> {
    let read = Access::Org(Permission::ReportsRead);
    let write = Access::Org(Permission::ReportsWrite);
    vec![
        route(Method::GET, "/orgs/{orgId}/reports", read, list),
        route(Method::POST, "/orgs/{orgId}/reports", write, create),
        route(Method::GET, "/orgs/{orgId}/reports/status", read, status),
        // A draft as PDF, with the caller's own rights; nothing is stored or sent. `?outcome=true`
        // answers JSON with the file and what each panel came to (Redesign089 D5).
        route(Method::POST, "/orgs/{orgId}/reports/preview", write, preview).long_running(),
        // The PDF of a preview the caller had drawn a moment ago, for the frame that shows it.
        route(Method::GET, "/orgs/{orgId}/reports/preview/{fileId}", write, preview_file),
        route(Method::GET, "/orgs/{orgId}/reports/{reportId}", read, detail),
        route(Method::PUT, "/orgs/{orgId}/reports/{reportId}", write, update),
        route(Method::DELETE, "/orgs/{orgId}/reports/{reportId}", write, delete),
        route(Method::POST, "/orgs/{orgId}/reports/{reportId}/send", write, send_now),
        // "Send only to me" (Redesign089 D6): a run as saved, mailed only to the caller.
        route(Method::POST, "/orgs/{orgId}/reports/{reportId}/test", write, send_test),
        // Pausing never looks at the report's content, so it works on a report that could not be
        // saved as it is; resuming checks it in full, since it sends again.
        route(Method::POST, "/orgs/{orgId}/reports/{reportId}/pause", write, pause),
        route(Method::POST, "/orgs/{orgId}/reports/{reportId}/resume", write, resume),
        // "Übernehmen": the caller becomes the creator, and the report runs with their rights.
        route(Method::POST, "/orgs/{orgId}/reports/{reportId}/takeover", write, takeover),
        route(Method::GET, "/orgs/{orgId}/reports/{reportId}/runs", read, runs),
        // Report mails to addresses outside the organization: a page to confirm, and the one-click
        // POST mail programs send (RFC 8058). The signed token is the credential.
        route(Method::GET, "/reports/unsubscribe/{token}", Access::Public, unsubscribe_page),
        route(Method::POST, "/reports/unsubscribe/{token}", Access::Public, unsubscribe),
    ]
}

fn invalid(field: &'static str, reason: &'static str, message: impl Into<String>) -> ApiError {
    ApiError::validation(message).with_field(field).because(reason)
}

fn disabled() -> ApiError {
    conflict("reports are turned off on this server").because("reports.disabled")
}

/// A report the caller may see: of the organization, on a dashboard the caller can read.
async fn visible(state: &AppState, ctx: &OrgCtx, id: &str) -> ApiResult<Stored> {
    let report = run::load(&state.db, &ctx.org_id, id).await?.ok_or_else(ApiError::not_found)?;
    if !run::reads_dashboard(state, ctx, &report.dashboard_id).await? {
        return Err(ApiError::not_found());
    }
    Ok(report)
}

/// Whether the caller may change, resume, send or delete the report: its creator, whose rights
/// its runs use, or an organization admin. Anyone with `reports:write` may still pause it.
fn manages(ctx: &OrgCtx, report: &Stored) -> ApiResult<()> {
    if report.owner_id == ctx.user.id || ctx.permissions.contains(&Permission::OrgWrite) {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "only the person who created this report or an organization admin can change, send or delete it",
    )
    .because("reports.not_owner"))
}

/// A report body, checked.
struct Checked {
    name: String,
    description: String,
    panel_ids: Option<Vec<String>>,
    time_range: Option<ReportTimeRange>,
    variables: std::collections::BTreeMap<String, serde_json::Value>,
    schedule: schedule::Schedule,
    compiled: schedule::Compiled,
    zone: chrono_tz::Tz,
    formats: Vec<ReportFormat>,
    csv_one_file: bool,
    recipients: Vec<Recipient>,
}

/// Checks a body as `ctx` would save it. A preview checks what it draws only. `kept` are the
/// recipients the report has already (a technical account or a member's address among them may
/// stay).
async fn check(
    state: &AppState,
    ctx: &OrgCtx,
    input: &ReportInput,
    now: i64,
    preview: bool,
    kept: &[Recipient],
) -> ApiResult<Checked> {
    let name = clean_text(&input.name, "name", MAX_NAME_CHARS).map_err(|e| e.with_field("name"))?;
    if name.is_empty() {
        return Err(invalid("name", "reports.name_required", "a report needs a name"));
    }
    let description =
        clean_text(input.description.as_deref().unwrap_or_default(), "description", MAX_DESCRIPTION_CHARS)
            .map_err(|e| e.with_field("description"))?;
    let zone = schedule::zone(&input.time_zone).map_err(|e| invalid("timeZone", e.reason, e.message))?;
    // The dashboard, as the caller reads it.
    let model = match crate::routes::query::readable_model(state, ctx, &input.dashboard_id).await {
        Ok(model) => model,
        Err(e) if e.code == "not_found" => {
            return Err(invalid("dashboardId", "reports.dashboard_unknown", "there is no such dashboard you can read"));
        }
        Err(e) => return Err(e),
    };
    if let Some(ids) = &input.panel_ids {
        let unique: BTreeSet<&String> = ids.iter().collect();
        if ids.is_empty() || ids.len() > MAX_PANELS || unique.len() != ids.len() {
            return Err(invalid(
                "panelIds",
                "reports.panels_invalid",
                format!("name 1 to {MAX_PANELS} different panels"),
            ));
        }
        if let Some(missing) = ids.iter().find(|id| !model.panels.iter().any(|p| &p.id == *id)) {
            return Err(invalid("panelIds", "reports.panel_unknown", format!("the dashboard has no panel {missing}"))
                .param("panelId", missing));
        }
    }
    if let Some(r) = &input.time_range {
        range::resolve_range(&r.from, &r.to, now, zone).map_err(|e| invalid("timeRange", e.reason, e.message))?;
    }
    super::query::no_lists_kept(&model, &input.variables)?;
    let merged = gather::variables(&model, &input.variables)?;
    // A data source the report's values pick needs the creator's own query right, as for a share.
    super::query::picked_sources(state, ctx, &model, &merged).await?;
    let compiled = input.schedule.compile().map_err(|e| invalid("schedule", e.reason, e.message))?;
    let mut formats = input.formats.clone();
    formats.sort();
    formats.dedup();
    if formats.is_empty() || formats.len() != input.formats.len() {
        return Err(invalid("formats", "reports.formats_invalid", "pick PDF, CSV or both, each once"));
    }
    if formats.contains(&ReportFormat::Csv) && !ctx.permissions.contains(&Permission::DataExport) {
        return Err(ApiError::forbidden("CSV files need data:export")
            .with_field("formats")
            .because("reports.csv_needs_export"));
    }
    let csv_one_file = input.csv_one_file && formats.contains(&ReportFormat::Csv);
    let mut recipients = Vec::new();
    if !preview {
        schedule::check_spacing(&compiled, zone, now).map_err(|e| invalid("schedule", e.reason, e.message))?;
        recipients = check_recipients(state, ctx, &input.recipients, &input.dashboard_id, kept).await?;
    }
    Ok(Checked {
        name,
        description,
        panel_ids: input.panel_ids.clone(),
        time_range: input.time_range.clone(),
        variables: input.variables.clone(),
        schedule: input.schedule.clone(),
        compiled,
        zone,
        formats,
        csv_one_file,
        recipients,
    })
}

/// Puts the report's own outside addresses in the place of their keys; `false` when a key names
/// none of them.
fn keep_addresses(current: &Stored, input: &mut [Recipient]) -> bool {
    let stored = current.recipients();
    let mut all = true;
    for r in input.iter_mut() {
        let (None, None, Some(key)) = (&r.user_id, &r.email, &r.key) else { continue };
        let address = stored
            .iter()
            .filter_map(|s| s.email.as_deref())
            .find(|email| run::recipient_key(&current.unsubscribe_key, email) == *key);
        match address {
            Some(email) => *r = Recipient { user_id: None, email: Some(email.to_string()), key: None },
            None => all = false,
        }
    }
    all
}

/// Members must be able to read the dashboard; addresses outside the organization need its
/// setting (and domain list) and the server's public address, for their unsubscribe link.
async fn check_recipients(
    state: &AppState,
    ctx: &OrgCtx,
    input: &[Recipient],
    dashboard_id: &str,
    kept: &[Recipient],
) -> ApiResult<Vec<Recipient>> {
    let max = crate::reports::limits(state).await?.max_recipients;
    if input.is_empty() {
        return Err(invalid("recipients", "reports.recipients_required", "a report needs at least one recipient"));
    }
    if input.len() as u64 > max {
        return Err(invalid(
            "recipients",
            "reports.too_many_recipients",
            format!("a report has at most {max} recipients"),
        )
        .param("max", max));
    }
    let external_ok = crate::reports::external_allowed(state, &ctx.org_id).await?;
    let domains = crate::reports::external_domains(state, &ctx.org_id).await?;
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    for (i, r) in input.iter().enumerate() {
        let at = |reason: &'static str, message: String| invalid("recipients", reason, message).param("index", i);
        if r.key.is_some() {
            return Err(at("reports.recipient_unknown", format!("recipient {i} is not on this report")));
        }
        match (&r.user_id, &r.email) {
            (Some(user_id), None) => {
                let account: Option<(i64, i64)> =
                    sqlx::query_as("SELECT service_account, technical FROM users WHERE id = $1")
                        .bind(user_id)
                        .fetch_optional(&state.db)
                        .await?;
                let member = match account {
                    Some((0, _)) => run::member_ctx(state, &ctx.org_id, user_id).await?,
                    _ => None,
                };
                let Some(member) = member else {
                    return Err(at("reports.recipient_unknown", format!("recipient {i} is no active member")));
                };
                // A technical account is no new recipient (RG-41); one the report has already stays.
                let technical = matches!(account, Some((_, t)) if t != 0);
                if technical && !kept.iter().any(|k| k.user_id.as_deref() == Some(user_id.as_str())) {
                    return Err(at("reports.recipient_technical", format!("recipient {i} is a technical account")));
                }
                if !run::reads_dashboard(state, &member, dashboard_id).await? {
                    return Err(at(
                        "reports.recipient_no_access",
                        format!("{} cannot read the dashboard; share it first", member.user.name),
                    )
                    .param("name", &member.user.name));
                }
                if !seen.insert(format!("user:{user_id}")) {
                    return Err(at("reports.recipient_duplicate", format!("recipient {i} is listed twice")));
                }
                out.push(Recipient { user_id: Some(user_id.clone()), email: None, key: None });
            }
            (None, Some(email)) => {
                let email = crate::routes::normalize_email(email).map_err(|_| {
                    at("reports.recipient_email_invalid", format!("recipient {i} is not a mail address"))
                })?;
                // A member goes by the account, so the read check applies now. Only people who see the
                // members' addresses hear that this is one of them; for everyone else the address
                // is like any other, and each run applies the read check (`run::targets`). An
                // address the report has already stays.
                if ctx.permissions.contains(&Permission::UsersRead)
                    && !kept.iter().any(|k| k.email.as_deref() == Some(email.as_str()))
                    && run::member_of(&state.db, &ctx.org_id, &email).await?.is_some()
                {
                    return Err(at(
                        "reports.recipient_is_account",
                        format!("recipient {i} belongs to an account; add the person by their account instead"),
                    ));
                }
                if !external_ok {
                    return Err(at(
                        "reports.external_not_allowed",
                        "this organization sends reports to its members only".to_string(),
                    ));
                }
                if !crate::reports::domain_allowed(&email, &domains) {
                    return Err(at(
                        "reports.external_domain_not_allowed",
                        format!("recipient {i} is not in a mail domain this organization allows"),
                    ));
                }
                if crate::mail::public_url(state).is_none() {
                    return Err(at(
                        "reports.external_needs_public_url",
                        "addresses outside the organization need the server's public address for their unsubscribe link"
                            .to_string(),
                    ));
                }
                if !seen.insert(format!("mail:{email}")) {
                    return Err(at("reports.recipient_duplicate", format!("recipient {i} is listed twice")));
                }
                out.push(Recipient { user_id: None, email: Some(email), key: None });
            }
            _ => return Err(at("reports.recipient_invalid", format!("recipient {i} needs either userId or email"))),
        }
    }
    Ok(out)
}

/// What an audit entry says about a report: never an address.
fn summary(id: &str, c: &Checked) -> serde_json::Value {
    let external = c.recipients.iter().filter(|r| r.email.is_some()).count();
    let mut summary = json!({
        "reportId": id,
        "name": c.name,
        "formats": c.formats,
        "recipients": c.recipients.len(),
        "externalRecipients": external,
        "schedule": c.schedule,
        "timeZone": c.zone.name(),
    });
    // Says nothing about a report without CSV files.
    if c.formats.contains(&ReportFormat::Csv) {
        summary["csvOneFile"] = json!(c.csv_one_file);
    }
    summary
}

fn next_run(c: &Checked, paused: bool, now: i64) -> Option<i64> {
    if paused { None } else { c.compiled.next_after(now, c.zone) }
}

async fn list(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    QueryParams(q): QueryParams<PageQuery>,
) -> ApiResult<Json<Page<Report>>> {
    let paging = Paging::new(q.limit, q.cursor.as_deref())?;
    let sql = format!(
        "{} WHERE r.org_id = $1 AND (r.created_at < $2 OR (r.created_at = $2 AND r.id < $3)) \
         ORDER BY r.created_at DESC, r.id DESC LIMIT $4",
        run::COLUMNS
    );
    let rows: Vec<Stored> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(&ctx.org_id)
        .bind(paging.before_time())
        .bind(paging.before_id())
        .bind(paging.fetch_limit())
        .fetch_all(&state.db)
        .await?;
    let page = paging.page(rows, |r| (r.created_at, r.id.as_str()));
    let mut items = Vec::new();
    for r in page.items {
        if run::reads_dashboard(&state, &ctx, &r.dashboard_id).await? {
            items.push(run::view(&state, &ctx, r).await?);
        }
    }
    Ok(Json(Page { items, next_cursor: page.next_cursor }))
}

async fn status(State(state): State<AppState>, Extension(ctx): Extension<OrgCtx>) -> ApiResult<Json<ReportsStatus>> {
    let (reports,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM reports WHERE org_id = $1").bind(&ctx.org_id).fetch_one(&state.db).await?;
    Ok(Json(ReportsStatus {
        enabled: crate::reports::enabled_for(&state, &ctx.org_id).await?,
        mail_configured: crate::mail::settings::effective(&state).await?.configured(),
        allow_external_recipients: crate::reports::external_allowed(&state, &ctx.org_id).await?,
        external_domains: crate::reports::external_domains(&state, &ctx.org_id).await?,
        limits: crate::reports::limits(&state).await?,
        reports,
        panel_outcome: true,
        test_run: true,
        takeover: true,
    }))
}

async fn create(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    JsonBody(input): JsonBody<ReportInput>,
) -> ApiResult<(StatusCode, Json<Report>)> {
    let now = state.clock.now_ms();
    let c = check(&state, &ctx, &input, now, false, &[]).await?;
    let max = crate::reports::limits(&state).await?.max_reports_per_org;
    let id = crate::routes::new_id();
    let mut tx = crate::db::begin(&state.db).await?;
    crate::authz::lock_org(&mut tx, &ctx.org_id).await?;
    let (count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM reports WHERE org_id = $1").bind(&ctx.org_id).fetch_one(&mut *tx).await?;
    if u64::try_from(count).unwrap_or(0) >= max {
        return Err(conflict(format!("this organization has its {max} reports"))
            .because("reports.too_many")
            .param("max", max));
    }
    sqlx::query(
        "INSERT INTO reports (id, org_id, name, description, dashboard_id, panel_ids, time_from, time_to, variables, \
         schedule, time_zone, formats, language, recipients, paused, next_run_at, owner_id, version, created_by, \
         created_at, updated_by, updated_at, unsubscribe_key) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 1, $17, $18, $17, $18, $19)",
    )
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(&c.name)
    .bind(&c.description)
    .bind(&input.dashboard_id)
    .bind(c.panel_ids.as_ref().map(|p| serde_json::to_string(p).expect("ids serialize")))
    .bind(c.time_range.as_ref().map(|r| r.from.clone()))
    .bind(c.time_range.as_ref().map(|r| r.to.clone()))
    .bind(serde_json::to_string(&c.variables).expect("values serialize"))
    .bind(serde_json::to_string(&c.schedule).expect("schedules serialize"))
    .bind(c.zone.name())
    .bind(serde_json::to_string(&c.formats).expect("formats serialize"))
    .bind(input.language.as_str())
    .bind(serde_json::to_string(&c.recipients).expect("recipients serialize"))
    .bind(i64::from(input.paused))
    .bind(next_run(&c, input.paused, now))
    .bind(&ctx.user.id)
    .bind(now)
    .bind(run::new_unsubscribe_key())
    .execute(&mut *tx)
    .await?;
    run::store_csv_options(&mut tx, &id, c.csv_one_file).await?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    audit(&mut tx, &actor, Some(&ctx.org_id), "report.created", ("report", &id), summary(&id, &c)).await?;
    let stored = run::load(&mut *tx, &ctx.org_id, &id).await?.ok_or_else(ApiError::not_found)?;
    run::note_members(&mut tx, &stored, &[], now).await?;
    crate::db::commit(tx).await?;
    Ok((StatusCode::CREATED, Json(run::view(&state, &ctx, stored).await?)))
}

async fn detail(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<Json<Report>> {
    let report = visible(&state, &ctx, &id).await?;
    Ok(Json(run::view(&state, &ctx, report).await?))
}

async fn update(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
    JsonBody(mut input): JsonBody<ReportInput>,
) -> ApiResult<Json<Report>> {
    let current = visible(&state, &ctx, &id).await?;
    manages(&ctx, &current)?;
    let Some(version) = input.version else {
        return Err(invalid("version", "reports.version_required", "send the version the change started from"));
    };
    if !keep_addresses(&current, &mut input.recipients) && version != current.version {
        // The address was taken off the report meanwhile.
        let view = run::view(&state, &ctx, current).await?;
        return Err(ApiError::version_conflict(serde_json::to_value(view).unwrap_or_default()));
    }
    let now = state.clock.now_ms();
    let c = check(&state, &ctx, &input, now, false, &current.recipients()).await?;
    let mut tx = crate::db::begin(&state.db).await?;
    // The creator stays the owner: the report keeps running with the creator's rights.
    let changed = sqlx::query(
        "UPDATE reports SET name = $1, description = $2, dashboard_id = $3, panel_ids = $4, time_from = $5, \
         time_to = $6, variables = $7, schedule = $8, time_zone = $9, formats = $10, language = $11, recipients = $12, \
         paused = $13, next_run_at = $14, version = version + 1, updated_by = $15, updated_at = $16 \
         WHERE id = $17 AND org_id = $18 AND version = $19",
    )
    .bind(&c.name)
    .bind(&c.description)
    .bind(&input.dashboard_id)
    .bind(c.panel_ids.as_ref().map(|p| serde_json::to_string(p).expect("ids serialize")))
    .bind(c.time_range.as_ref().map(|r| r.from.clone()))
    .bind(c.time_range.as_ref().map(|r| r.to.clone()))
    .bind(serde_json::to_string(&c.variables).expect("values serialize"))
    .bind(serde_json::to_string(&c.schedule).expect("schedules serialize"))
    .bind(c.zone.name())
    .bind(serde_json::to_string(&c.formats).expect("formats serialize"))
    .bind(input.language.as_str())
    .bind(serde_json::to_string(&c.recipients).expect("recipients serialize"))
    .bind(i64::from(input.paused))
    .bind(next_run(&c, input.paused, now))
    .bind(&ctx.user.id)
    .bind(now)
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(version)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed == 0 {
        drop(tx);
        let view = run::view(&state, &ctx, current).await?;
        return Err(ApiError::version_conflict(serde_json::to_value(view).unwrap_or_default()));
    }
    run::store_csv_options(&mut tx, &id, c.csv_one_file).await?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    let mut s = summary(&id, &c);
    s["paused"] = json!(input.paused);
    audit(&mut tx, &actor, Some(&ctx.org_id), "report.updated", ("report", &id), s).await?;
    let stored = run::load(&mut *tx, &ctx.org_id, &id).await?.ok_or_else(ApiError::not_found)?;
    run::note_members(&mut tx, &stored, &current.recipients(), now).await?;
    crate::db::commit(tx).await?;
    Ok(Json(run::view(&state, &ctx, stored).await?))
}

async fn delete(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let report = visible(&state, &ctx, &id).await?;
    manages(&ctx, &report)?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    sqlx::query("DELETE FROM reports WHERE id = $1 AND org_id = $2")
        .bind(&id)
        .bind(&ctx.org_id)
        .execute(&mut *tx)
        .await?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    audit(
        &mut tx,
        &actor,
        Some(&ctx.org_id),
        "report.deleted",
        ("report", &id),
        json!({ "reportId": id, "name": report.name }),
    )
    .await?;
    crate::db::commit(tx).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The version a pause or a resume started from.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct VersionBody {
    version: i64,
}

/// What a pause or a resume writes.
struct Switch {
    paused: bool,
    next_run_at: Option<i64>,
    /// The recipients a resume keeps when members among them left the organization.
    kept: Option<Vec<Recipient>>,
}

/// Sets `paused` and the next run on the version the caller saw; `409 version_conflict` with the
/// current report otherwise. Audited like any change of the report. `kept` are the recipients a
/// resume keeps when members among them left the organization; the audit entry counts the others.
async fn set_paused(
    state: &AppState,
    ctx: &OrgCtx,
    info: &RequestInfo,
    current: Stored,
    version: i64,
    to: Switch,
) -> ApiResult<Json<Report>> {
    let Switch { paused, next_run_at, kept } = to;
    let now = state.clock.now_ms();
    let id = current.id.clone();
    let mut tx = crate::db::begin(&state.db).await?;
    let removed = kept.as_ref().map_or(0, |k| current.recipients().len().saturating_sub(k.len()));
    let recipients =
        kept.map_or_else(|| current.recipients.clone(), |k| serde_json::to_string(&k).expect("recipients serialize"));
    let changed = sqlx::query(
        "UPDATE reports SET paused = $1, next_run_at = $2, recipients = $3, version = version + 1, updated_by = $4, \
         updated_at = $5 WHERE id = $6 AND org_id = $7 AND version = $8",
    )
    .bind(i64::from(paused))
    .bind(next_run_at)
    .bind(recipients)
    .bind(&ctx.user.id)
    .bind(now)
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(version)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed == 0 {
        drop(tx);
        let view = run::view(state, ctx, current).await?;
        return Err(ApiError::version_conflict(serde_json::to_value(view).unwrap_or_default()));
    }
    let actor = Actor { user_id: &ctx.user.id, info, at_ms: now };
    audit(
        &mut tx,
        &actor,
        Some(&ctx.org_id),
        "report.updated",
        ("report", &id),
        if removed == 0 {
            json!({ "reportId": id, "name": current.name, "paused": paused })
        } else {
            // Members who left the organization, dropped from the recipients; never an address.
            json!({ "reportId": id, "name": current.name, "paused": paused, "recipientsRemoved": removed })
        },
    )
    .await?;
    let stored = run::load(&mut *tx, &ctx.org_id, &id).await?.ok_or_else(ApiError::not_found)?;
    run::note_members(&mut tx, &stored, &current.recipients(), now).await?;
    crate::db::commit(tx).await?;
    Ok(Json(run::view(state, ctx, stored).await?))
}

/// Pauses a report whatever its content: a removed panel, a lost right or a recipient who left
/// must never stand in the way of stopping it.
async fn pause(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
    JsonBody(body): JsonBody<VersionBody>,
) -> ApiResult<Json<Report>> {
    let current = visible(&state, &ctx, &id).await?;
    // Already paused: nothing changes, so no new version and no audit entry.
    if current.paused != 0 {
        return Ok(Json(run::view(&state, &ctx, current).await?));
    }
    set_paused(&state, &ctx, &info, current, body.version, Switch { paused: true, next_run_at: None, kept: None }).await
}

/// Resumes a report after checking it as a save would: it sends again from its next time.
/// Members among the recipients who left the organization are in no run anyway; they are dropped
/// from the report here instead of standing in the way, and the audit entry counts them.
async fn resume(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
    JsonBody(body): JsonBody<VersionBody>,
) -> ApiResult<Json<Report>> {
    let current = visible(&state, &ctx, &id).await?;
    manages(&ctx, &current)?;
    // Already running: nothing changes, so no new version and no audit entry.
    if current.paused == 0 {
        return Ok(Json(run::view(&state, &ctx, current).await?));
    }
    let stored = current.recipients();
    let mut kept = Vec::new();
    for recipient in &stored {
        let here = match &recipient.user_id {
            Some(user_id) => run::member_ctx(&state, &ctx.org_id, user_id).await?.is_some(),
            None => true,
        };
        if here {
            kept.push(recipient.clone());
        }
    }
    let left = kept.len() != stored.len();
    let input = ReportInput {
        name: current.name.clone(),
        description: Some(current.description.clone()),
        dashboard_id: current.dashboard_id.clone(),
        panel_ids: current.panel_ids(),
        time_range: current.time_range(),
        variables: current.variables(),
        schedule: current
            .schedule()
            .ok_or_else(|| invalid("schedule", "reports.schedule_never", "the stored schedule cannot be read"))?,
        time_zone: current.time_zone.clone(),
        formats: current.formats(),
        csv_one_file: current.csv_one_file(),
        language: current.language(),
        recipients: kept.clone(),
        paused: false,
        version: Some(body.version),
    };
    let now = state.clock.now_ms();
    let c = check(&state, &ctx, &input, now, false, &stored).await?;
    let next = next_run(&c, false, now);
    let to = Switch { paused: false, next_run_at: next, kept: left.then_some(kept) };
    set_paused(&state, &ctx, &info, current, body.version, to).await
}

/// Why the caller may not take a report over: what a run would find missing in its creator.
fn takeover_refused(code: &str) -> ApiError {
    let (reason, message) = match code {
        "reports.creator_no_source" => {
            ("reports.takeover_no_source", "you may not query a data source the report's values pick, or it is gone")
        }
        "reports.creator_no_export" => ("reports.takeover_no_export", "the report's CSV files need data:export"),
        "reports.creator_no_dashboard" => ("reports.takeover_no_dashboard", "you cannot read the report's dashboard"),
        _ => ("reports.takeover_no_permission", "taking over a report needs reports:write"),
    };
    ApiError::forbidden(message).because(reason)
}

/// "Übernehmen" (board Redesign089, frame 8): the caller becomes the report's creator and owner,
/// so it runs with their rights from now on; a suspension ends with it. The caller is checked as
/// a run checks its creator: `reports:write`, read on the dashboard, the data sources its values
/// pick and, for CSV files, `data:export`. Members among the recipients who left or cannot read
/// the dashboard, and outside addresses the organization no longer allows, are dropped and
/// counted. One transaction on the version the caller saw, audited with the previous and the
/// new owner; afterwards the previous owner, while still a member, gets a short mail.
async fn takeover(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
    JsonBody(body): JsonBody<VersionBody>,
) -> ApiResult<Json<ReportTakeover>> {
    let current = visible(&state, &ctx, &id).await?;
    if current.owner_id == ctx.user.id {
        return Err(conflict("this report runs with your rights already").because("reports.takeover_own"));
    }
    // Only a suspended report is taken over. That is checked by the write below, not here: the
    // worker suspends and resumes a report without a new version, so a check on what was read
    // could pass for a report the worker resumed in the meantime.
    let mut as_caller = current.clone();
    as_caller.owner_id.clone_from(&ctx.user.id);
    if let Err(p) = run::creator_ctx(&state, &as_caller).await? {
        return Err(takeover_refused(&p.code));
    }
    let external_ok = crate::reports::external_allowed(&state, &ctx.org_id).await?;
    let domains = crate::reports::external_domains(&state, &ctx.org_id).await?;
    let public = crate::mail::public_url(&state).is_some();
    let stored = current.recipients();
    let mut kept = Vec::new();
    for recipient in &stored {
        let keep = match (&recipient.user_id, &recipient.email) {
            (Some(user_id), _) => match run::member_ctx(&state, &ctx.org_id, user_id).await? {
                Some(member) => run::reads_dashboard(&state, &member, &current.dashboard_id).await?,
                None => false,
            },
            (None, Some(email)) => external_ok && public && crate::reports::domain_allowed(email, &domains),
            (None, None) => false,
        };
        if keep {
            kept.push(recipient.clone());
        }
    }
    let removed = i64::try_from(stored.len() - kept.len()).unwrap_or(0);
    let now = state.clock.now_ms();
    // A running report needs its next run; one whose schedule or time zone no longer works out
    // stays suspended rather than becoming a report that never runs.
    let next = if current.paused != 0 {
        None
    } else {
        let zone = schedule::zone(&current.time_zone).ok();
        let compiled = current.schedule().and_then(|s| s.compile().ok());
        match zone.zip(compiled).and_then(|(zone, compiled)| compiled.next_after(now, zone)) {
            Some(at) => Some(at),
            None => {
                return Err(conflict("the report's schedule or time zone gives no next run; fix it first")
                    .because("reports.takeover_schedule_invalid"));
            }
        }
    };
    let mut tx = crate::db::begin(&state.db).await?;
    let changed = sqlx::query(
        "UPDATE reports SET owner_id = $1, created_by = $1, suspended_reason = NULL, suspended_at = NULL, \
         failure_mailed_at = NULL, recipients = $2, next_run_at = $3, version = version + 1, updated_by = $1, \
         updated_at = $4 WHERE id = $5 AND org_id = $6 AND version = $7 AND suspended_reason IS NOT NULL",
    )
    .bind(&ctx.user.id)
    .bind(serde_json::to_string(&kept).expect("recipients serialize"))
    .bind(next)
    .bind(now)
    .bind(&id)
    .bind(&ctx.org_id)
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed == 0 {
        // Changed meanwhile: by someone (a new version), or by the worker, which suspends and
        // resumes a report without a new version.
        drop(tx);
        let now_stored = run::load(&state.db, &ctx.org_id, &id).await?.ok_or_else(ApiError::not_found)?;
        if now_stored.version == body.version && now_stored.suspended_reason.is_none() {
            return Err(conflict("only a suspended report can be taken over").because("reports.takeover_not_suspended"));
        }
        let view = run::view(&state, &ctx, now_stored).await?;
        return Err(ApiError::version_conflict(serde_json::to_value(view).unwrap_or_default()));
    }
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    audit(
        &mut tx,
        &actor,
        Some(&ctx.org_id),
        "report.taken_over",
        ("report", &id),
        json!({
            "reportId": id,
            "name": current.name,
            "previousOwnerId": current.owner_id,
            "ownerId": ctx.user.id,
            "recipientsRemoved": removed,
        }),
    )
    .await?;
    let stored = run::load(&mut *tx, &ctx.org_id, &id).await?.ok_or_else(ApiError::not_found)?;
    crate::db::commit(tx).await?;
    // After the answer, not before it: a slow mail server does not hold the takeover up.
    tokio::spawn(tell_previous_owner(state.clone(), ctx.user.name.clone(), current));
    Ok(Json(ReportTakeover { report: run::view(&state, &ctx, stored).await?, recipients_removed: removed }))
}

/// The short mail to the person a report was taken over from, while they are still a member
/// with a mailbox. A mail that does not go out is logged; the takeover stands.
async fn tell_previous_owner(state: AppState, by: String, report: Stored) {
    let state = &state;
    let report = &report;
    let sent: ApiResult<()> = async {
        let Some(previous) = run::member_ctx(state, &report.org_id, &report.owner_id).await? else {
            return Ok(());
        };
        let effective = crate::mail::settings::effective(state).await?;
        if !effective.configured() || !run::is_person(&state.db, &report.owner_id).await? {
            return Ok(());
        }
        let lang = crate::mail::language(state, Some(&report.owner_id)).await?;
        let brand = crate::mail::brand(state).await?;
        let content = crate::mail::templates::report_taken_over(lang, &brand, &report.name, &by);
        if let Err(e) = crate::mail::send(state, &effective, &previous.user.email, &content).await {
            tracing::warn!(report = %report.id, "the takeover notice to the previous owner was not sent: {}", e.message);
        }
        Ok(())
    }
    .await;
    if let Err(e) = sent {
        tracing::warn!(report = %report.id, "the takeover notice to the previous owner was not sent: {}", e.message);
    }
}

/// Queues a run now; the worker on the leading server makes and sends it, with the creator's
/// rights like a scheduled run.
async fn send_now(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<SendNow>)> {
    let report = visible(&state, &ctx, &id).await?;
    manages(&ctx, &report)?;
    if !crate::reports::enabled_for(&state, &ctx.org_id).await? {
        return Err(disabled());
    }
    if !crate::mail::settings::effective(&state).await?.configured() {
        return Err(conflict("no mail server is set up").because("reports.mail_not_configured"));
    }
    let now = state.clock.now_ms();
    let max = crate::reports::limits(&state).await?.max_runs_per_org_hour;
    let mut tx = crate::db::begin(&state.db).await?;
    crate::authz::lock_org(&mut tx, &ctx.org_id).await?;
    if u64::try_from(crate::reports::worker::runs_last_hour(&mut *tx, &ctx.org_id, now).await?).unwrap_or(0) >= max {
        return Err(ApiError::rate_limited(
            format!("this organization started its {max} report runs for this hour"),
            std::time::Duration::from_secs(60),
        )
        .because("reports.rate_limited"));
    }
    let run_id = crate::reports::worker::record_run(
        &mut tx,
        &ctx.org_id,
        &id,
        "manual",
        Some(&ctx.user.id),
        None,
        RunStatus::Queued,
        None,
        now,
    )
    .await?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    audit(
        &mut tx,
        &actor,
        Some(&ctx.org_id),
        "report.sent_now",
        ("report", &id),
        json!({ "reportId": id, "name": report.name, "runId": run_id }),
    )
    .await?;
    let row: RunRow = sqlx::query_as(sqlx::AssertSqlSafe(format!("{RUN_COLUMNS} WHERE id = $1")))
        .bind(&run_id)
        .fetch_one(&mut *tx)
        .await?;
    crate::db::commit(tx).await?;
    state.reports.queued.notify_one();
    Ok((StatusCode::ACCEPTED, Json(SendNow { run: row.view() })))
}

/// "Send only to me" (Redesign089 D6): queues a run of the report as saved whose only recipient is
/// the caller, made with the creator's rights like every run. The caller must be allowed to send
/// the report (its creator or an organization admin), be a person with a mail address (no service
/// account) and read the dashboard, checked again at the run like any member among the recipients.
/// At most [`run::TESTS_PER_HOUR`] per report, person and hour, within the organization's runs per
/// hour. The run shows as `test` among the runs; it is not retried, mails the creator no failure
/// and leaves the report's suspension as it is. Audited without an address.
async fn send_test(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Extension(info): Extension<RequestInfo>,
    Path((_, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<SendNow>)> {
    let report = visible(&state, &ctx, &id).await?;
    manages(&ctx, &report)?;
    if !crate::reports::enabled_for(&state, &ctx.org_id).await? {
        return Err(disabled());
    }
    if !crate::mail::settings::effective(&state).await?.configured() {
        return Err(conflict("no mail server is set up").because("reports.mail_not_configured"));
    }
    if !run::is_person(&state.db, &ctx.user.id).await? {
        return Err(ApiError::forbidden(
            "a test run goes to the person who starts it; a service account has no mailbox",
        )
        .because("reports.test_needs_person"));
    }
    let now = state.clock.now_ms();
    let max = crate::reports::limits(&state).await?.max_runs_per_org_hour;
    let mut tx = crate::db::begin(&state.db).await?;
    crate::authz::lock_org(&mut tx, &ctx.org_id).await?;
    let (tests, oldest): (i64, Option<i64>) = sqlx::query_as(
        "SELECT COUNT(*), MIN(created_at) FROM report_runs WHERE report_id = $1 AND trigger_kind = $2 \
         AND triggered_by = $3 AND created_at > $4",
    )
    .bind(&id)
    .bind(run::TEST_TRIGGER)
    .bind(&ctx.user.id)
    .bind(now - 3_600_000)
    .fetch_one(&mut *tx)
    .await?;
    if tests >= run::TESTS_PER_HOUR {
        // The next test is possible when the oldest counted one is an hour old.
        let wait = oldest.map_or(60_000, |at| (at + 3_600_000 - now).max(1_000));
        return Err(ApiError::rate_limited(
            format!("at most {} test runs per report and hour", run::TESTS_PER_HOUR),
            std::time::Duration::from_millis(u64::try_from(wait).unwrap_or(60_000)),
        )
        .because("reports.test_rate_limited")
        .param("max", run::TESTS_PER_HOUR));
    }
    if u64::try_from(crate::reports::worker::runs_last_hour(&mut *tx, &ctx.org_id, now).await?).unwrap_or(0) >= max {
        return Err(ApiError::rate_limited(
            format!("this organization started its {max} report runs for this hour"),
            std::time::Duration::from_secs(60),
        )
        .because("reports.rate_limited"));
    }
    let run_id = crate::reports::worker::record_run(
        &mut tx,
        &ctx.org_id,
        &id,
        run::TEST_TRIGGER,
        Some(&ctx.user.id),
        None,
        RunStatus::Queued,
        None,
        now,
    )
    .await?;
    let actor = Actor { user_id: &ctx.user.id, info: &info, at_ms: now };
    audit(
        &mut tx,
        &actor,
        Some(&ctx.org_id),
        "report.test_sent",
        ("report", &id),
        json!({ "reportId": id, "name": report.name, "runId": run_id }),
    )
    .await?;
    let row: RunRow = sqlx::query_as(sqlx::AssertSqlSafe(format!("{RUN_COLUMNS} WHERE id = $1")))
        .bind(&run_id)
        .fetch_one(&mut *tx)
        .await?;
    crate::db::commit(tx).await?;
    state.reports.queued.notify_one();
    Ok((StatusCode::ACCEPTED, Json(SendNow { run: row.view() })))
}

async fn runs(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, id)): Path<(String, String)>,
    QueryParams(q): QueryParams<PageQuery>,
) -> ApiResult<Json<Page<ReportRun>>> {
    visible(&state, &ctx, &id).await?;
    let paging = Paging::new(q.limit, q.cursor.as_deref())?;
    let sql = format!(
        "{RUN_COLUMNS} WHERE report_id = $1 AND (created_at < $2 OR (created_at = $2 AND id < $3)) \
         ORDER BY created_at DESC, id DESC LIMIT $4"
    );
    let rows: Vec<RunRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(&id)
        .bind(paging.before_time())
        .bind(paging.before_id())
        .bind(paging.fetch_limit())
        .fetch_all(&state.db)
        .await?;
    let page = paging.page(rows, |r| (r.created_at, r.id.as_str()));
    Ok(Json(Page { items: page.items.into_iter().map(RunRow::view).collect(), next_cursor: page.next_cursor }))
}

/// `?outcome=true` answers the preview as JSON with the outcome per panel (Redesign089 D5).
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct PreviewQuery {
    #[serde(default)]
    outcome: bool,
}

/// The PDF file of a draft, made with the caller's rights. Panels that fail show their reason in
/// place, so the draft can be fixed. With `?outcome=true` the answer is a `ReportPreview`: the
/// same file (base64) with what each panel came to, as a run would store it.
async fn preview(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    QueryParams(q): QueryParams<PreviewQuery>,
    JsonBody(input): JsonBody<ReportInput>,
) -> ApiResult<Response> {
    if !crate::reports::enabled_for(&state, &ctx.org_id).await? {
        return Err(disabled());
    }
    let key = format!("{}:{}", ctx.org_id, ctx.user.id);
    state
        .reports
        .previews
        .try_acquire(&key, &key, state.clock.monotonic_ms())
        .map_err(|wait| ApiError::rate_limited("too many previews, wait a moment", wait))?;
    let now = state.clock.now_ms();
    let c = check(&state, &ctx, &input, now, true, &[]).await?;
    let spec = Spec {
        dashboard_id: &input.dashboard_id,
        panel_ids: c.panel_ids.as_deref(),
        time_range: c.time_range.as_ref().map(|r| (r.from.as_str(), r.to.as_str())),
        variables: &c.variables,
        zone: c.zone,
    };
    // The place is held while the panels run too: what they hold counts against the server.
    let permit = state.reports.rendering.clone().acquire_owned().await.map_err(|_| ApiError::busy())?;
    let max = crate::reports::limits(&state).await?.max_attachment_bytes;
    let g = gather::gather(&state, &ctx, &spec, now, &gather::Budget::new(max, true)).await?;
    let (name, lang) = (c.name.clone(), input.language);
    let file = crate::analysis::export::file_name(&c.name, "pdf");
    // What the panels come to, as a run of this draft would store it. The CSV files are planned
    // by name only: a preview draws the PDF, and the CSV names do not depend on the rows.
    let one_file = c.csv_one_file.then(|| crate::analysis::export::file_name(&c.name, "csv"));
    let formats = crate::reports::outcome::Formats {
        pdf: true,
        csv: c.formats.contains(&ReportFormat::Csv),
        csv_one: one_file.as_deref(),
    };
    let csv_file = formats.csv.then(|| {
        let (planned, _) = crate::reports::csv::plan(&g, formats.csv_one);
        crate::reports::csv::attachment_name(&planned, &file)
    });
    let outcome = q.outcome.then(|| {
        let mut outcome = crate::reports::outcome::made(&g, formats, Some(file.clone()), csv_file.flatten());
        // A run of this draft fails as a whole when a panel fails; the preview still draws it.
        outcome.made = !outcome.panels.iter().any(|p| p.result == crate::reports::model::PanelResult::Failed);
        outcome
    });
    let rendered = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        crate::reports::pdf::render(&g, &crate::reports::pdf::Cover { title: &name, generated_at: now }, lang)
    })
    .await
    .map_err(|e| ApiError::internal("reports", e))?
    .map_err(|e| ApiError::internal("reports", e))?;
    if let Some(outcome) = outcome {
        use base64::Engine;
        let attachment =
            crate::mail::message::Attachment { name: file, content_type: "application/pdf", data: rendered.bytes };
        let attachment_bytes = i64::try_from(run::encoded_size(&[&attachment])).unwrap_or(i64::MAX);
        let pdf = base64::engine::general_purpose::STANDARD.encode(&attachment.data);
        let kept = PreviewFile {
            org_id: ctx.org_id.clone(),
            user_id: ctx.user.id.clone(),
            input,
            name: attachment.name,
            data: attachment.data.into(),
        };
        let file_id = state.reports.preview_files.keep(kept, state.clock.monotonic_ms());
        let pages = i64::try_from(rendered.pages).unwrap_or(i64::MAX);
        let body = ReportPreview { pdf, pages, attachment_bytes, file_id, outcome };
        return Ok(([(header::CACHE_CONTROL, "no-store")], Json(body)).into_response());
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/pdf".to_string()),
            (header::CONTENT_DISPOSITION, format!("inline; filename=\"{file}\"")),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        rendered.bytes,
    )
        .into_response())
}

/// What the answer with a preview's PDF allows, in place of the policy of every other answer
/// (`net::security_headers`): Kalzit's own pages may show it in a frame, nobody else, and it may
/// load nothing.
const PREVIEW_CSP: &str = "default-src 'none'; frame-ancestors 'self'";

/// The PDF of a preview the caller had drawn (`fileId` of `ReportPreview`), while it is kept. The
/// draft is checked again with the caller's rights of now, the panels' queries are not; when the
/// rights no longer suffice the file is dropped.
async fn preview_file(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    Path((_, file_id)): Path<(String, String)>,
) -> ApiResult<Response> {
    let files = &state.reports.preview_files;
    let file =
        files.find(&file_id, &ctx.org_id, &ctx.user.id, state.clock.monotonic_ms()).ok_or_else(ApiError::not_found)?;
    let allowed = if crate::reports::enabled_for(&state, &ctx.org_id).await? {
        check(&state, &ctx, &file.input, state.clock.now_ms(), true, &[]).await.map(|_| ())
    } else {
        Err(disabled())
    };
    if let Err(e) = allowed {
        files.drop_file(&file_id);
        return Err(e);
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/pdf".to_string()),
            (header::CONTENT_DISPOSITION, format!("inline; filename=\"{}\"", file.name)),
            (header::CACHE_CONTROL, "private, no-store".to_string()),
            (header::CONTENT_SECURITY_POLICY, PREVIEW_CSP.to_string()),
        ],
        file.data.clone(),
    )
        .into_response())
}

/// A small page in German and English; no script, no outside resource.
fn page(status: StatusCode, de: &str, en: &str, form: Option<&str>) -> Response {
    use crate::mail::templates::escape;
    let button = form
        .map(|action| {
            format!(
                "<form method=\"post\" action=\"{}\"><button type=\"submit\">Abmelden / Unsubscribe</button></form>",
                escape(action)
            )
        })
        .unwrap_or_default();
    let body = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\">\
         <title>Kalzit</title></head><body style=\"font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;\
         padding:0 16px;line-height:1.5\"><p lang=\"de\">{}</p><p lang=\"en\">{}</p>{button}</body></html>",
        escape(de),
        escape(en)
    );
    (status, [(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], body)
        .into_response()
}

async fn unsubscribe_page(State(state): State<AppState>, Path(token): Path<String>) -> ApiResult<Response> {
    if run::check_unsubscribe_token(&state.db, &token).await?.is_none() {
        return Ok(page(StatusCode::NOT_FOUND, "Dieser Link gilt nicht.", "This link is not valid.", None));
    }
    Ok(page(
        StatusCode::OK,
        "Keine weiteren Mails mit diesem Bericht?",
        "No more mails with this report?",
        Some(&token),
    ))
}

/// Leaves the address out of the report's runs from now on. Answers alike whether or not it was
/// unsubscribed before.
async fn unsubscribe(State(state): State<AppState>, Path(token): Path<String>) -> ApiResult<Response> {
    let Some((org_id, report_id, hash)) = run::check_unsubscribe_token(&state.db, &token).await? else {
        return Ok(page(StatusCode::NOT_FOUND, "Dieser Link gilt nicht.", "This link is not valid.", None));
    };
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(&state.db).await?;
    {
        let added = sqlx::query(
            "INSERT INTO report_unsubscribes (report_id, email_hash, created_at) VALUES ($1, $2, $3) \
             ON CONFLICT (report_id, email_hash) DO NOTHING",
        )
        .bind(&report_id)
        .bind(&hash)
        .bind(now)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if added == 1 {
            let event = crate::audit::AuditEvent {
                org_id: Some(&org_id),
                actor_user_id: None,
                actor_address: None,
                action: "report.unsubscribed",
                resource_type: Some("report"),
                resource_id: Some(&report_id),
                summary: json!({ "reportId": report_id, "emailHash": hash }),
                at_ms: now,
            };
            crate::audit::record(&mut tx, &event).await?;
        }
    }
    crate::db::commit(tx).await?;
    Ok(page(
        StatusCode::OK,
        "Du bekommst diesen Bericht nicht mehr.",
        "You will not receive this report any more.",
        None,
    ))
}
