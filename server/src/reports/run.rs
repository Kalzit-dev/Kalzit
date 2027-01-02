//! One run of a report, from the rights check to the mail (docs/guide/reports.md, "Runs").
//!
//! - The report runs with the **current** rights of the person who created it, checked at every
//!   run: a member of the organization, not disabled, holding `reports:write`, able to read the
//!   dashboard, and `data:export` for CSV files. While one of them is missing the report is
//!   suspended (the run is recorded as `suspended` with the reason); it resumes at the first run
//!   the rights are back. Only the dashboard's stored queries run.
//! - Every member among the recipients must be able to read the dashboard at the run; one who
//!   cannot (or left, or was disabled) is left out and counted. Addresses outside the organization
//!   go out only while the organization allows them (and their domain), never after they
//!   unsubscribed, and their mails carry a one-click unsubscribe address and no other link.
//! - A run fails as a whole: when a panel's query or steps fail, the files are larger than
//!   `reports.max_attachment_bytes` or the mail server cannot be reached, nothing goes to the
//!   recipients, not even part of the report. A failed first attempt is tried once more after five
//!   minutes; when that fails too, the creator gets a mail, at most one per report and day.
//!   Recipients reached by the first attempt are not mailed again.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use futures_util::future::BoxFuture;
use serde_json::{Value, json};

use super::gather::{Content, Gathered, Spec};
use super::model::{
    RecipientView, Report, ReportFormat, ReportLanguage, ReportOutcome, ReportRun, ReportTimeRange, RunError,
    RunStatus, RunTrigger, Suspension,
};
use super::schedule::Schedule;
use crate::app::AppState;
use crate::authz::{OrgCtx, Permission, Resource};
use crate::error::ApiResult;
use crate::mail::message::{Attachment, Content as MailContent};
use crate::mail::templates::{self, Brand, Details, Lang, Mail, Unsubscribe};

/// The `trigger_kind` of a test run ("send only to me", Redesign089 D6).
pub const TEST_TRIGGER: &str = "test";
/// Test runs one person may start per report and hour.
pub const TESTS_PER_HOUR: i64 = 5;

/// The pause before the one retry of a failed run.
pub const RETRY_AFTER_MS: i64 = 5 * 60_000;
/// How long a claimed run is left to its worker before it counts as interrupted.
pub const LEASE_MS: i64 = 30 * 60_000;
/// At most one failure mail per report in this time.
pub const FAILURE_MAIL_EVERY_MS: i64 = 86_400_000;
/// What a run that ended unexpectedly says; the cause is in the server log only.
pub const UNEXPECTED: &str = "the report could not be made because of an unexpected error, see the server log";
/// Time per recipient.
const MAIL_TIMEOUT: Duration = Duration::from_secs(30);

// ---------------------------------------------------------------------------------------------
// The stored report

pub(crate) const COLUMNS: &str = "SELECT r.id, r.org_id, r.name, r.description, r.dashboard_id, r.panel_ids, r.time_from, \
     r.time_to, r.variables, r.schedule, r.time_zone, r.formats, r.language, r.recipients, r.paused, r.next_run_at, \
     r.owner_id, r.suspended_reason, r.suspended_at, r.failure_mailed_at, r.unsubscribe_key, r.version, r.created_by, r.created_at, \
     r.updated_at, COALESCE(c.one_file, 0) AS csv_one_file FROM reports r \
     LEFT JOIN report_csv_options c ON c.report_id = r.id";

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct Stored {
    pub id: String,
    pub org_id: String,
    pub name: String,
    pub description: String,
    pub dashboard_id: String,
    pub panel_ids: Option<String>,
    pub time_from: Option<String>,
    pub time_to: Option<String>,
    pub variables: String,
    pub schedule: String,
    pub time_zone: String,
    pub formats: String,
    pub language: String,
    pub recipients: String,
    pub paused: i64,
    pub next_run_at: Option<i64>,
    pub owner_id: String,
    pub suspended_reason: Option<String>,
    pub suspended_at: Option<i64>,
    pub failure_mailed_at: Option<i64>,
    pub unsubscribe_key: String,
    pub version: i64,
    pub created_by: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub csv_one_file: i64,
}

impl Stored {
    pub fn panel_ids(&self) -> Option<Vec<String>> {
        self.panel_ids.as_deref().and_then(|p| serde_json::from_str(p).ok())
    }
    pub fn time_range(&self) -> Option<ReportTimeRange> {
        Some(ReportTimeRange { from: self.time_from.clone()?, to: self.time_to.clone()? })
    }
    pub fn variables(&self) -> std::collections::BTreeMap<String, Value> {
        serde_json::from_str(&self.variables).unwrap_or_default()
    }
    pub fn schedule(&self) -> Option<Schedule> {
        serde_json::from_str(&self.schedule).ok()
    }
    pub fn formats(&self) -> Vec<ReportFormat> {
        serde_json::from_str(&self.formats).unwrap_or_default()
    }
    /// Whether every query goes into one CSV file. A release before 0.9.2 may have taken the CSV
    /// format off the report without knowing the option, which then counts for nothing.
    pub fn csv_one_file(&self) -> bool {
        self.csv_one_file != 0 && self.formats().contains(&ReportFormat::Csv)
    }
    pub fn language(&self) -> ReportLanguage {
        ReportLanguage::parse(&self.language)
    }
    pub fn recipients(&self) -> Vec<super::model::Recipient> {
        serde_json::from_str(&self.recipients).unwrap_or_default()
    }
    pub fn zone(&self) -> chrono_tz::Tz {
        self.time_zone.parse().unwrap_or(chrono_tz::UTC)
    }
    /// The suspension's reason as `{code, message}`.
    pub fn suspension(&self) -> Option<Suspension> {
        let raw = self.suspended_reason.as_deref()?;
        let e: Value = serde_json::from_str(raw).ok()?;
        Some(Suspension {
            code: e["code"].as_str().unwrap_or_default().to_string(),
            message: e["message"].as_str().unwrap_or_default().to_string(),
            since: self.suspended_at.unwrap_or_default(),
        })
    }
}

pub async fn load<'e, E>(db: E, org_id: &str, id: &str) -> ApiResult<Option<Stored>>
where
    E: sqlx::Executor<'e, Database = sqlx::Any>,
{
    if uuid::Uuid::parse_str(id).is_err() {
        return Ok(None);
    }
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!("{COLUMNS} WHERE r.org_id = $1 AND r.id = $2")))
        .bind(org_id)
        .bind(id)
        .fetch_optional(db)
        .await?)
}

/// Stores a report's CSV options (`report_csv_options`, an addition the release before does not
/// know); the defaults have no row.
pub async fn store_csv_options(tx: &mut sqlx::AnyConnection, report_id: &str, one_file: bool) -> ApiResult<()> {
    let sql = if one_file {
        "INSERT INTO report_csv_options (report_id, one_file) VALUES ($1, 1) \
         ON CONFLICT (report_id) DO UPDATE SET one_file = 1"
    } else {
        "DELETE FROM report_csv_options WHERE report_id = $1"
    };
    sqlx::query(sql).bind(report_id).execute(tx).await?;
    Ok(())
}

pub(crate) const RUN_COLUMNS: &str = "SELECT id, trigger_kind, triggered_by, scheduled_for, status, attempt, created_at, \
     started_at, finished_at, error_code, error_message, recipients, sent, skipped_recipients, csv_withheld, attachment_bytes, \
     pages, outcome \
     FROM report_runs";

#[derive(sqlx::FromRow)]
pub struct RunRow {
    pub id: String,
    pub trigger_kind: String,
    pub triggered_by: Option<String>,
    pub scheduled_for: Option<i64>,
    pub status: String,
    pub attempt: i64,
    pub created_at: i64,
    pub started_at: Option<i64>,
    pub finished_at: Option<i64>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub recipients: i64,
    pub sent: i64,
    pub skipped_recipients: i64,
    pub csv_withheld: i64,
    pub attachment_bytes: Option<i64>,
    pub pages: Option<i64>,
    pub outcome: Option<String>,
}

impl RunRow {
    pub fn view(self) -> ReportRun {
        let outcome: Option<ReportOutcome> = self.outcome.as_deref().and_then(|o| serde_json::from_str(o).ok());
        // What the reason names is kept with the panel that failed the run.
        let params = |code: &str| {
            let panels = outcome.as_ref().map(|o| o.panels.as_slice()).unwrap_or_default();
            panels.iter().filter_map(|p| p.reason.as_ref()).find(|r| r.code == code)?.params.clone()
        };
        ReportRun {
            id: self.id,
            trigger: match self.trigger_kind.as_str() {
                "manual" => RunTrigger::Manual,
                TEST_TRIGGER => RunTrigger::Test,
                _ => RunTrigger::Schedule,
            },
            attempt: self.attempt,
            triggered_by: self.triggered_by,
            scheduled_for: self.scheduled_for,
            status: RunStatus::parse(&self.status),
            created_at: self.created_at,
            started_at: self.started_at,
            finished_at: self.finished_at,
            error: self.error_code.map(|code| RunError {
                params: params(&code),
                code,
                message: self.error_message.unwrap_or_default(),
            }),
            recipients: self.recipients,
            sent: self.sent,
            skipped_recipients: self.skipped_recipients,
            csv_withheld: self.csv_withheld,
            attachment_bytes: self.attachment_bytes,
            pages: self.pages,
            outcome,
        }
    }
}

/// The report as `ctx` may see it, with its recipients as they are now and its last run.
pub async fn view(state: &AppState, ctx: &OrgCtx, s: Stored) -> ApiResult<Report> {
    let addresses = ctx.permissions.contains(&Permission::UsersRead);
    let dashboard_title: Option<(String,)> = sqlx::query_as("SELECT title FROM dashboards WHERE id = $1")
        .bind(&s.dashboard_id)
        .fetch_optional(&state.db)
        .await?;
    let owner_name: Option<(String,)> =
        sqlx::query_as("SELECT name FROM users WHERE id = $1").bind(&s.owner_id).fetch_optional(&state.db).await?;
    let mut recipients = Vec::new();
    for r in s.recipients() {
        match (r.user_id, r.email) {
            (Some(user_id), _) => {
                let row: Option<(String, String)> = sqlx::query_as(
                    "SELECT u.email, u.name FROM users u JOIN org_members m ON m.user_id = u.id AND m.org_id = $1 \
                     WHERE u.id = $2",
                )
                .bind(&s.org_id)
                .bind(&user_id)
                .fetch_optional(&state.db)
                .await?;
                recipients.push(RecipientView {
                    user_id: Some(user_id),
                    email: row.as_ref().map(|r| if addresses { r.0.clone() } else { String::new() }),
                    name: row.map(|r| r.1),
                    external: false,
                    key: None,
                });
            }
            (None, Some(email)) if !addresses => recipients.push(RecipientView {
                user_id: None,
                email: Some(crate::alerting::contact_points::shorten_address(&email)),
                name: None,
                external: true,
                key: Some(recipient_key(&s.unsubscribe_key, &email)),
            }),
            (None, email) => {
                recipients.push(RecipientView { user_id: None, email, name: None, external: true, key: None });
            }
        }
    }
    let last: Option<RunRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{RUN_COLUMNS} WHERE report_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1"
    )))
    .bind(&s.id)
    .fetch_optional(&state.db)
    .await?;
    // One next run for the report's page, the list and the editor's "Next runs": a time its
    // schedule names, in its zone.
    let next_run_at = if s.paused != 0 {
        None
    } else {
        super::schedule::shown_next_run(s.next_run_at, s.schedule().as_ref(), s.zone(), state.clock.now_ms())
    };
    Ok(Report {
        dashboard_title: dashboard_title.map(|t| t.0).unwrap_or_default(),
        panel_ids: s.panel_ids(),
        time_range: s.time_range(),
        variables: s.variables(),
        schedule: s.schedule().unwrap_or(Schedule::Daily { time: "08:00".into() }),
        formats: s.formats(),
        csv_one_file: s.csv_one_file(),
        language: s.language(),
        recipients,
        paused: s.paused != 0,
        next_run_at,
        owner_name: owner_name.map(|n| n.0),
        suspended: s.suspension(),
        last_run: last.map(RunRow::view),
        id: s.id,
        name: s.name,
        description: s.description,
        dashboard_id: s.dashboard_id,
        time_zone: s.time_zone,
        owner_id: s.owner_id,
        created_by: s.created_by,
        created_at: s.created_at,
        updated_at: s.updated_at,
        version: s.version,
    })
}

// ---------------------------------------------------------------------------------------------
// Rights

/// The member `user_id` of `org_id` as a caller, with their current rights; `None` when they are
/// no member, disabled or gone.
pub async fn member_ctx(state: &AppState, org_id: &str, user_id: &str) -> ApiResult<Option<OrgCtx>> {
    let row: Option<(String, String, String, i64, String)> = sqlx::query_as(
        "SELECT u.id, u.email, u.name, u.is_server_admin, m.role FROM users u \
         JOIN org_members m ON m.user_id = u.id AND m.org_id = $1 WHERE u.id = $2 AND u.disabled = 0",
    )
    .bind(org_id)
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?;
    let Some((id, email, name, is_server_admin, role)) = row else { return Ok(None) };
    let permissions = crate::authz::effective_permissions(&state.db, &id, org_id, &role).await?;
    Ok(Some(OrgCtx {
        user: crate::auth::SessionUser { id, email, name, is_server_admin },
        org_id: org_id.to_string(),
        role,
        permissions,
        at_ms: state.clock.now_ms(),
        via: crate::authz::AccessVia::Member,
        member: true,
    }))
}

/// Whether `ctx` may read the dashboard now.
pub async fn reads_dashboard(state: &AppState, ctx: &OrgCtx, dashboard_id: &str) -> ApiResult<bool> {
    match crate::authz::check_resource(&state.db, ctx, Permission::DashboardsRead, Resource::Dashboard(dashboard_id))
        .await
    {
        Ok(()) => {}
        Err(e) if e.code == "not_found" || e.code == "forbidden" => return Ok(false),
        Err(e) => return Err(e),
    }
    let trashed: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT deleted_at FROM dashboards WHERE id = $1 AND org_id = $2")
            .bind(dashboard_id)
            .bind(&ctx.org_id)
            .fetch_optional(&state.db)
            .await?;
    Ok(matches!(trashed, Some((None,))))
}

/// A stable code and an English text, with what a translation of it names (`reasons`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problem {
    pub code: String,
    pub message: String,
    pub params: BTreeMap<String, String>,
    /// The panel it is about; `message` begins with it.
    pub panel: Option<String>,
}

fn problem(code: &str, message: impl Into<String>) -> Problem {
    Problem { code: code.to_string(), message: message.into(), params: BTreeMap::new(), panel: None }
}

/// The creator as the caller the report runs as, or what is missing. A server admin without a
/// membership runs it through their reach while they stay an enabled server admin
/// (`auth::server_admin::background_ctx`).
pub async fn creator_ctx(state: &AppState, report: &Stored) -> ApiResult<Result<OrgCtx, Problem>> {
    let Some(ctx) = crate::auth::server_admin::background_ctx(state, &report.org_id, &report.owner_id).await? else {
        return Ok(Err(problem(
            "reports.creator_gone",
            "the person who created this report is no longer an active member of the organization",
        )));
    };
    if !ctx.permissions.contains(&Permission::ReportsWrite) {
        return Ok(Err(problem(
            "reports.creator_no_permission",
            "the person who created this report lost reports:write",
        )));
    }
    if !reads_dashboard(state, &ctx, &report.dashboard_id).await? {
        return Ok(Err(problem(
            "reports.creator_no_dashboard",
            "the person who created this report can no longer read its dashboard, or it is in the trash",
        )));
    }
    // A data source the report's values pick must still be one the creator may query, of the
    // variable's kind and not in the trash, as for a public link.
    let model = crate::routes::query::readable_model(state, &ctx, &report.dashboard_id).await?;
    if let Ok(values) = super::gather::variables(&model, &report.variables())
        && !crate::routes::query::picks_hold(state, &ctx, &model, &values).await?
    {
        return Ok(Err(problem(
            "reports.creator_no_source",
            "the person who created this report may no longer query a data source its values pick, or it is gone",
        )));
    }
    if report.formats().contains(&ReportFormat::Csv) && !ctx.permissions.contains(&Permission::DataExport) {
        return Ok(Err(problem(
            "reports.creator_no_export",
            "the person who created this report lost data:export, which CSV files need",
        )));
    }
    Ok(Ok(ctx))
}

// ---------------------------------------------------------------------------------------------
// Mail

/// Why a mail did not go out.
#[derive(Clone, Debug)]
pub struct MailFailure {
    pub reason: String,
    /// The mail server could not be reached at all (as opposed to refusing one address).
    pub connection: bool,
}

/// Sends report mails: the mail server in the server, a fake in the tests.
pub trait Mailer: Send + Sync {
    fn send<'a>(
        &'a self,
        to: &'a str,
        content: &'a MailContent,
        attachments: &'a [Attachment],
        unsubscribe: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), MailFailure>>;
}

/// The mail server of Administration > Mail.
pub struct SmtpMailer {
    pub state: AppState,
}

impl Mailer for SmtpMailer {
    fn send<'a>(
        &'a self,
        to: &'a str,
        content: &'a MailContent,
        attachments: &'a [Attachment],
        unsubscribe: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), MailFailure>> {
        Box::pin(async move {
            let effective = crate::mail::settings::effective(&self.state)
                .await
                .map_err(|e| MailFailure { reason: e.message, connection: true })?;
            if !effective.configured() {
                return Err(MailFailure { reason: "mail.not_configured".into(), connection: true });
            }
            match tokio::time::timeout(
                MAIL_TIMEOUT,
                crate::mail::send_with(&self.state, &effective, to, content, attachments, unsubscribe),
            )
            .await
            {
                Ok(Ok(_)) => Ok(()),
                Ok(Err(e)) => Err(MailFailure { reason: e.reason.to_string(), connection: e.connection }),
                Err(_) => Err(MailFailure { reason: "timeout".into(), connection: true }),
            }
        })
    }
}

/// The hash an outside address is kept as among the unsubscribes: an HMAC of the normalized
/// address with the report's own key, so it holds across a rotation of the secrets key.
pub fn address_hash(report_key: &str, email: &str) -> String {
    hash_as(b"kalzit-report-address\0", report_key, email)
}

/// The hash that marks a typed address as a member's (`note_members`), in the table of the
/// unsubscribes: no unsubscribe address carries it, so it never counts as an unsubscribe, and
/// `reports.recipients` stays as servers from before 0.9.0 read it.
fn member_hash(report_key: &str, email: &str) -> String {
    hash_as(b"kalzit-report-member\0", report_key, email)
}

fn hash_as(purpose: &[u8], report_key: &str, email: &str) -> String {
    use hmac::{KeyInit, Mac};
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(report_key.as_bytes()).expect("HMAC takes any key");
    mac.update(purpose);
    mac.update(email.trim().to_lowercase().as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

/// Names an outside address of a report without saying it, for people who see it shortened: an HMAC
/// with the report's own key, apart from the hash its unsubscribe address carries.
pub fn recipient_key(report_key: &str, email: &str) -> String {
    use hmac::{KeyInit, Mac};
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(report_key.as_bytes()).expect("HMAC takes any key");
    mac.update(b"kalzit-report-recipient\0");
    mac.update(email.trim().to_lowercase().as_bytes());
    hex::encode(&mac.finalize().into_bytes()[..16])
}

fn token_mac(report_key: &str, report_id: &str, hash: &str) -> Vec<u8> {
    use hmac::{KeyInit, Mac};
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(report_key.as_bytes()).expect("HMAC takes any key");
    mac.update(format!("kalzit-report-unsubscribe\0{report_id}\0{hash}").as_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// The token of an unsubscribe address: the report, the address's hash and a signature with the
/// report's key; never the address itself, and independent of the secrets key.
pub fn unsubscribe_token(report_id: &str, report_key: &str, email: &str) -> String {
    let hash = address_hash(report_key, email);
    format!("{report_id}.{hash}.{}", hex::encode(token_mac(report_key, report_id, &hash)))
}

/// The report and address hash a token names, when its signature holds with the report's key.
pub async fn check_unsubscribe_token(db: &sqlx::AnyPool, token: &str) -> ApiResult<Option<(String, String, String)>> {
    let mut parts = token.split('.');
    let (Some(report_id), Some(hash), Some(mac), None) = (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Ok(None);
    };
    if uuid::Uuid::parse_str(report_id).is_err() || hash.len() != 64 {
        return Ok(None);
    }
    let Ok(mac) = hex::decode(mac) else { return Ok(None) };
    let row: Option<(String, String)> = sqlx::query_as("SELECT org_id, unsubscribe_key FROM reports WHERE id = $1")
        .bind(report_id)
        .fetch_optional(db)
        .await?;
    let Some((org_id, key)) = row else { return Ok(None) };
    use subtle::ConstantTimeEq;
    let holds: bool = token_mac(&key, report_id, hash).ct_eq(&mac).into();
    Ok(holds.then(|| (org_id, report_id.to_string(), hash.to_string())))
}

/// A new report's unsubscribe key.
pub fn new_unsubscribe_key() -> String {
    let bytes: [u8; 32] = rand::random();
    hex::encode(bytes)
}
fn range_text(g: &Gathered, lang: ReportLanguage) -> String {
    let zone = g.zone.name();
    let at = |ms: i64| templates::moment(ms, Some(zone), lang.mail());
    match lang {
        ReportLanguage::De => format!("{} bis {} ({zone})", at(g.range.from), at(g.range.to)),
        ReportLanguage::En => format!("{} to {} ({zone})", at(g.range.from), at(g.range.to)),
    }
}

/// The report's next time after `now` as its mails name it; none while it is paused.
fn next_time(report: &Stored, now: i64) -> Option<String> {
    let zone = report.zone();
    let next = report.schedule().filter(|_| report.paused == 0)?.compile().ok()?.next_after(now, zone)?;
    Some(templates::moment(next, Some(zone.name()), report.language().mail()))
}

/// The line of the mail that names the panels missing from the CSV files, or from the one CSV file.
fn left_out_line(panels: &[&str], lang: ReportLanguage, one_file: bool) -> String {
    let panels = panels.join(", ");
    match lang {
        ReportLanguage::De => {
            let files = if one_file { "der CSV-Datei" } else { "den CSV-Dateien" };
            format!(
                "Nicht in {files}, weil sie Dokumente, Graphen oder Traces zeigen und keinen Schritt zur Tabelle haben: {panels}."
            )
        }
        ReportLanguage::En => {
            let files = if one_file { "the CSV file" } else { "the CSV files" };
            format!("Not in {files}, since they show documents, graphs or traces without a step to a table: {panels}.")
        }
    }
}

/// Who a report's mail comes from, and where its button leads.
struct Sender<'a> {
    brand: &'a Brand,
    org: Option<&'a str>,
    /// The person the report belongs to.
    creator: &'a str,
    /// The dashboard's address, for members only: a mail to an outside address has no link into
    /// Kalzit.
    dashboard: Option<&'a str>,
}

/// The mail with the report (board Mails.dc.html, frame 12). `unsubscribe` is set for outside
/// addresses only.
#[expect(clippy::too_many_arguments, reason = "the parts of one mail, passed through")]
fn report_mail(
    report: &Stored,
    g: &Gathered,
    files: &[Attachment],
    left_out: &[super::csv::LeftOut],
    from: &Sender<'_>,
    unsubscribe: Option<&str>,
    test: bool,
    now: i64,
) -> MailContent {
    let language = report.language();
    let lang = language.mail();
    let word = |de: &str, en: &str| if lang == Lang::De { de.to_string() } else { en.to_string() };
    let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
    let left: Vec<&str> = left_out.iter().map(|l| l.panel.as_str()).collect();
    let mut paragraphs = Vec::new();
    if test {
        paragraphs.push(word(
            "Ein Testlauf, nur an dich gesendet. Die Empfänger des Berichts haben nichts bekommen.",
            "A test run, sent only to you. The report's recipients received nothing.",
        ));
    }
    let range = range_text(g, language);
    paragraphs.push(match lang {
        Lang::De => format!("Der Bericht zum Dashboard „{}“ für den Zeitraum {range}.", g.dashboard_title),
        Lang::En => format!("The report of the dashboard \"{}\" for the time range {range}.", g.dashboard_title),
    });
    paragraphs.extend(templates::paragraphs(&report.description));
    let mut facts = vec![(word("Im Anhang", "Attached"), names.join(", "))];
    if let Some(next) = next_time(report, now).filter(|_| !test) {
        facts.push((word("Nächster Bericht", "Next report"), next));
    }
    let mut after = Vec::new();
    if !left.is_empty() {
        after.push(left_out_line(&left, language, report.csv_one_file()));
    }
    // The CSV files hold only the values: what is not raw or exact among them is said here.
    if files.iter().any(|f| f.content_type != "application/pdf") {
        after.extend(super::value_notes::csv_lines(g, language, report.csv_one_file()));
    }
    let why = match (unsubscribe, test) {
        (Some(_), _) => word(
            "Du bekommst diesen Bericht, weil diese Adresse als Empfänger eingetragen ist.",
            "You get this report because this address is listed as a recipient.",
        ),
        (None, true) => word(
            "Du bekommst diese Mail, weil du einen Testlauf des Berichts gestartet hast.",
            "You get this mail because you started a test run of the report.",
        ),
        (None, false) => match lang {
            Lang::De => format!(
                "Du bekommst diesen Bericht, weil du als Empfänger eingetragen bist. {} oder ein Admin nimmt dich \
                 wieder heraus.",
                from.creator
            ),
            Lang::En => format!(
                "You get this report because you are listed as a recipient. {} or an admin can take you off again.",
                from.creator
            ),
        },
    };
    let note = unsubscribe.map(|_| {
        let account = match (from.org, lang) {
            (Some(org), Lang::De) => format!("ein Konto bei {org} brauchst du nicht"),
            (None, Lang::De) => "ein Konto brauchst du nicht".to_string(),
            (Some(org), Lang::En) => format!("you do not need an account at {org}"),
            (None, Lang::En) => "you do not need an account".to_string(),
        };
        let text = match lang {
            Lang::De => {
                format!("Der Bericht liegt im Anhang; {account}, und diese Mail enthält keinen Link in das Dashboard.")
            }
            Lang::En => {
                format!("The report is attached; {account}, and this mail holds no link into the dashboard.")
            }
        };
        (String::new(), text)
    });
    Mail {
        lang,
        subject: format!("{}: {}", word("Bericht", "Report"), report.name),
        kind: word("Bericht", "Report"),
        heading: report.name.clone(),
        paragraphs,
        facts,
        button: from.dashboard.map(|url| (word("Dashboard öffnen", "Open dashboard"), url.to_string())),
        note,
        why,
        org: from.org.map(str::to_string),
    }
    .render_with(
        from.brand,
        &Details {
            after,
            // An outside address learns the organization, never who the report belongs to.
            behalf: unsubscribe.is_none().then(|| from.creator.to_string()),
            unsubscribe: unsubscribe.map(|link| Unsubscribe {
                label: word("Berichte abbestellen", "Unsubscribe"),
                rest: word(
                    "geht mit einem Klick, auch über die Abmeldefunktion deines Mailprogramms.",
                    "with one click, also through your mail program's unsubscribe function.",
                ),
                link: link.to_string(),
            }),
            ..Details::default()
        },
    )
}

/// The mail to the creator after the retry failed too. `runs` is the address of the report's runs.
fn failure_mail(
    report: &Stored,
    error: &Problem,
    brand: &Brand,
    org: Option<&str>,
    runs: Option<&str>,
    now: i64,
) -> MailContent {
    let lang = report.language().mail();
    let word = |de: &str, en: &str| if lang == Lang::De { de.to_string() } else { en.to_string() };
    let said = super::reasons::run_text(&error.code, &error.params, report.language());
    let reason = said.as_ref().unwrap_or(&error.message);
    let mut facts = vec![(word("Grund", "Reason"), format!("{reason} ({})", error.code))];
    // The server's own text names the panel itself.
    facts.extend(error.panel.clone().filter(|_| said.is_some()).map(|panel| ("Panel".to_string(), panel)));
    let next = next_time(report, now);
    let again = next.is_some();
    facts.extend(next.map(|at| (word("Nächster Versuch", "Next attempt"), at)));
    Mail {
        lang,
        subject: format!("{}: {}", word("Bericht nicht gesendet", "Report not sent"), report.name),
        kind: word("Bericht", "Report"),
        heading: match lang {
            Lang::De => format!("Der Bericht „{}“ wurde nicht gesendet", report.name),
            Lang::En => format!("The report \"{}\" was not sent", report.name),
        },
        paragraphs: vec![word(
            "Auch der zweite Versuch ist gescheitert. Die Empfänger haben nichts bekommen. Den Verlauf siehst du \
             unter Berichte.",
            "The second attempt failed too. The recipients received nothing. Reports shows the history.",
        )],
        facts,
        button: runs.map(|url| (word("Verlauf des Berichts öffnen", "Open the report's runs"), url.to_string())),
        note: again.then(|| {
            let text = word(
                "Tust du nichts, läuft der Bericht zum nächsten Termin wieder.",
                "If you do nothing, the report runs again at its next time.",
            );
            (String::new(), text)
        }),
        why: word(
            "Du bekommst diese Mail, weil dir der Bericht gehört; höchstens eine solche Mail pro Bericht und Tag.",
            "You get this mail because the report belongs to you; at most one such mail per report and day.",
        ),
        org: org.map(str::to_string),
    }
    .render(brand)
}

async fn org_name(state: &AppState, org_id: &str) -> ApiResult<Option<String>> {
    Ok(sqlx::query_scalar("SELECT name FROM orgs WHERE id = $1").bind(org_id).fetch_optional(&state.db).await?)
}

// ---------------------------------------------------------------------------------------------
// The run

/// Who gets the mail, and whether with the CSV files.
struct Target {
    email: String,
    external: bool,
    /// Only recipients holding `data:export` get the CSV files; outside addresses never do.
    csv: bool,
}

/// The member of the organization, active or not, that `email` belongs to, case-insensitively: the
/// account's id, and whether it is a technical one.
pub async fn member_of<'e, E>(db: E, org_id: &str, email: &str) -> ApiResult<Option<(String, bool)>>
where
    E: sqlx::Executor<'e, Database = sqlx::Any>,
{
    let row: Option<(String, i64)> = sqlx::query_as(
        "SELECT u.id, u.technical FROM users u JOIN org_members m ON m.user_id = u.id \
         WHERE m.org_id = $1 AND LOWER(u.email) = $2",
    )
    .bind(org_id)
    .bind(email.trim().to_lowercase())
    .fetch_optional(db)
    .await?;
    Ok(row.map(|(id, technical)| (id, technical != 0)))
}

/// Whether the report has `hash` among its unsubscribes and marks.
async fn marked(state: &AppState, report_id: &str, hash: &str) -> ApiResult<bool> {
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT created_at FROM report_unsubscribes WHERE report_id = $1 AND email_hash = $2")
            .bind(report_id)
            .bind(hash)
            .fetch_optional(&state.db)
            .await?;
    Ok(row.is_some())
}

/// Marks the typed addresses of a saved report that are a member's, so they get nothing once they
/// stop being one, instead of counting as outside addresses. `before` are the recipients until
/// this save: an address taken off the report or added again starts without a mark. Nothing but a
/// run reads the marks; no answer, export or log names them.
pub async fn note_members(
    db: &mut sqlx::AnyConnection,
    report: &Stored,
    before: &[super::model::Recipient],
    now: i64,
) -> ApiResult<()> {
    let typed =
        |list: &[super::model::Recipient]| list.iter().filter_map(|r| r.email.clone()).collect::<BTreeSet<String>>();
    let (before, after) = (typed(before), typed(&report.recipients()));
    for email in before.union(&after) {
        let hash = member_hash(&report.unsubscribe_key, email);
        if after.contains(email) && member_of(&mut *db, &report.org_id, email).await?.is_some() {
            sqlx::query(
                "INSERT INTO report_unsubscribes (report_id, email_hash, created_at) VALUES ($1, $2, $3) \
                 ON CONFLICT (report_id, email_hash) DO NOTHING",
            )
            .bind(&report.id)
            .bind(&hash)
            .bind(now)
            .execute(&mut *db)
            .await?;
        } else if !(before.contains(email) && after.contains(email)) {
            sqlx::query("DELETE FROM report_unsubscribes WHERE report_id = $1 AND email_hash = $2")
                .bind(&report.id)
                .bind(&hash)
                .execute(&mut *db)
                .await?;
        }
    }
    Ok(())
}

/// Whether `user_id` is a person with a mailbox: an account that exists and is no service account.
pub async fn is_person(db: &sqlx::AnyPool, user_id: &str) -> ApiResult<bool> {
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT service_account FROM users WHERE id = $1").bind(user_id).fetch_optional(db).await?;
    Ok(matches!(row, Some((0,))))
}

/// One person as a recipient: the one who started a test run, or whose address is on the report.
/// They get it while they are an active member who may read the dashboard (checked like any member
/// among the recipients), never a service account. `None` when they may not receive it now.
async fn person_target(state: &AppState, report: &Stored, user_id: &str) -> ApiResult<Option<Target>> {
    if !is_person(&state.db, user_id).await? {
        return Ok(None);
    }
    let Some(ctx) = member_ctx(state, &report.org_id, user_id).await? else { return Ok(None) };
    if !reads_dashboard(state, &ctx, &report.dashboard_id).await? {
        return Ok(None);
    }
    let csv = ctx.permissions.contains(&Permission::DataExport);
    Ok(Some(Target { email: ctx.user.email, external: false, csv }))
}

/// The recipients that may receive the report now, and how many were left out. A test run goes
/// to the person who started it (`test_for`) and nobody else.
async fn targets(state: &AppState, report: &Stored, test_for: Option<&str>) -> ApiResult<(Vec<Target>, i64)> {
    if let Some(user_id) = test_for {
        return Ok(match person_target(state, report, user_id).await? {
            Some(t) => (vec![t], 0),
            None => (Vec::new(), 1),
        });
    }
    let mut out: Vec<Target> = Vec::new();
    let mut skipped = 0;
    let external_ok = super::external_allowed(state, &report.org_id).await?;
    let domains = super::external_domains(state, &report.org_id).await?;
    let public = crate::mail::public_url(state).is_some();
    let mut seen = BTreeSet::new();
    for r in report.recipients() {
        match (r.user_id, r.email) {
            (Some(user_id), _) => {
                let ctx = member_ctx(state, &report.org_id, &user_id).await?;
                let ok = match &ctx {
                    Some(ctx) => reads_dashboard(state, ctx, &report.dashboard_id).await?,
                    None => false,
                };
                match ctx.filter(|_| ok) {
                    Some(ctx) if seen.insert(ctx.user.email.to_lowercase()) => {
                        let csv = ctx.permissions.contains(&Permission::DataExport);
                        out.push(Target { email: ctx.user.email, external: false, csv })
                    }
                    Some(_) => {}
                    None => skipped += 1,
                }
            }
            (None, Some(email)) => {
                let member = member_of(&state.db, &report.org_id, &email).await?;
                let mark = member_hash(&report.unsubscribe_key, &email);
                if member.is_some() {
                    // Somebody may have become a member since the save. Not when a save changed the
                    // recipients meanwhile: it sets the marks itself.
                    sqlx::query(
                        "INSERT INTO report_unsubscribes (report_id, email_hash, created_at) \
                         SELECT id, CAST($1 AS TEXT), CAST($2 AS BIGINT) FROM reports \
                         WHERE id = $3 AND recipients = $4 \
                         ON CONFLICT (report_id, email_hash) DO NOTHING",
                    )
                    .bind(&mark)
                    .bind(state.clock.now_ms())
                    .bind(&report.id)
                    .bind(&report.recipients)
                    .execute(&state.db)
                    .await?;
                }
                let hash = address_hash(&report.unsubscribe_key, &email);
                let unsubscribed = marked(state, &report.id, &hash).await?;
                if !external_ok || !public || unsubscribed || !super::domain_allowed(&email, &domains) {
                    skipped += 1;
                    continue;
                }
                // A member's address goes by the account, with its read check. One that was a
                // member's gets nothing. The run counts who was left out and does not say why.
                let target = match member {
                    Some((_, true)) => None,
                    Some((user_id, false)) => person_target(state, report, &user_id).await?,
                    None if marked(state, &report.id, &mark).await? => None,
                    None => Some(Target { email, external: true, csv: false }),
                };
                match target {
                    Some(target) if seen.insert(target.email.to_lowercase()) => out.push(target),
                    Some(_) => {}
                    None => skipped += 1,
                }
            }
            (None, None) => skipped += 1,
        }
    }
    Ok((out, skipped))
}
/// What a run ended with.
enum Outcome {
    Done {
        status: RunStatus,
        recipients: i64,
        sent: i64,
        skipped: i64,
        csv_withheld: i64,
        bytes: i64,
        pages: Option<i64>,
        note: Option<Problem>,
        outcome: ReportOutcome,
    },
    Suspended(Problem),
    /// `retry`: worth another attempt (the mail server, a source that did not answer).
    Failed {
        problem: Problem,
        retry: bool,
        sent_to: Vec<String>,
        /// What the panels came to, when the run got that far.
        outcome: Option<ReportOutcome>,
    },
}

/// Why a report cannot go out, with what its panels came to when they ran (a failed panel).
pub struct NotMade {
    pub problem: Problem,
    pub gathered: Option<Gathered>,
}

/// What a report shows, run as `ctx`, with the reason the whole report cannot go out.
pub async fn make(
    state: &AppState,
    ctx: &OrgCtx,
    report: &Stored,
    now: i64,
    budget: &super::gather::Budget,
) -> ApiResult<Result<Gathered, NotMade>> {
    let panel_ids = report.panel_ids();
    let range = report.time_range();
    let variables = report.variables();
    let spec = Spec {
        dashboard_id: &report.dashboard_id,
        panel_ids: panel_ids.as_deref(),
        time_range: range.as_ref().map(|r| (r.from.as_str(), r.to.as_str())),
        variables: &variables,
        zone: report.zone(),
    };
    let g = match super::gather::gather(state, ctx, &spec, now, budget).await {
        Ok(g) => g,
        Err(e) if e.code == "validation" || e.code == "payload_too_large" => {
            let code = e.reason.as_ref().map_or("validation".to_string(), |r| r.code.clone());
            return Ok(Err(NotMade { problem: problem(&code, e.message), gathered: None }));
        }
        Err(e) if e.code == "not_found" => {
            let problem = problem("reports.dashboard_unavailable", "the dashboard is gone");
            return Ok(Err(NotMade { problem, gathered: None }));
        }
        Err(e) => return Err(e),
    };
    let failed = g.panels.iter().find_map(|p| match &p.content {
        Content::Unavailable { code, message, params } if !super::outcome::placeholder_only(code) => {
            let title = if p.title.is_empty() { p.id.as_str() } else { p.title.as_str() };
            Some(Problem {
                code: code.clone(),
                message: format!("panel {title}: {message}"),
                params: params.clone(),
                panel: Some(title.to_string()),
            })
        }
        _ => None,
    });
    match failed {
        Some(problem) => Ok(Err(NotMade { problem, gathered: Some(g) })),
        None => Ok(Ok(g)),
    }
}

/// A report's files: the PDF, the CSV files (one file, or a zip of several), the panels left out
/// of the CSV files, the PDF's pages and what they show.
pub struct Made {
    pub pdf: Option<Attachment>,
    pub csv: Option<Attachment>,
    /// The one CSV file (`Report.csvOneFile`) would pass the limit it was written within, so it
    /// was not finished.
    pub csv_too_large: bool,
    pub left_out: Vec<super::csv::LeftOut>,
    pub pages: Option<usize>,
    pub gathered: Gathered,
    /// What each panel came to in these files (Redesign089 D5).
    pub outcome: ReportOutcome,
}

/// Waits for a place to gather and render (`reports::MAX_RENDERING`).
pub async fn rendering_place(state: &AppState) -> Result<tokio::sync::OwnedSemaphorePermit, Problem> {
    state
        .reports
        .rendering
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| problem("reports.internal", "the server is stopping"))
}

/// The files of a report, made while `permit` is held; the CSV files only when `with_csv`. One CSV
/// file for every query is written up to `max_bytes`: queries with few columns in common make it
/// far larger than their results.
pub async fn files(
    permit: tokio::sync::OwnedSemaphorePermit,
    report: &Stored,
    g: Gathered,
    now: i64,
    with_csv: bool,
    max_bytes: u64,
) -> Result<Made, Problem> {
    let formats = report.formats();
    let lang = report.language();
    let title = report.name.clone();
    let base = crate::analysis::export::file_name(&report.name, "pdf");
    let one_file = report.csv_one_file().then(|| crate::analysis::export::file_name(&report.name, "csv"));
    let work = move || -> Result<Made, Problem> {
        let _permit = permit;
        let pdf_wanted = formats.contains(&ReportFormat::Pdf);
        let csv_made = with_csv && formats.contains(&ReportFormat::Csv);
        let mut made = Made {
            pdf: None,
            csv: None,
            csv_too_large: false,
            left_out: Vec::new(),
            pages: None,
            gathered: g,
            outcome: ReportOutcome { made: true, pdf_file: None, csv_file: None, panels: Vec::new() },
        };
        if pdf_wanted {
            let cover = super::pdf::Cover { title: &title, generated_at: now };
            let deadline = std::time::Instant::now() + super::pdf::RENDER_DEADLINE;
            let rendered = super::pdf::render_until(&made.gathered, &cover, lang, deadline)
                .map_err(|e| problem("reports.render_failed", e))?;
            made.pages = Some(rendered.pages);
            made.pdf = Some(Attachment { name: base.clone(), content_type: "application/pdf", data: rendered.bytes });
        }
        let table =
            |f: super::csv::File| Attachment { name: f.name, content_type: "text/csv; charset=utf-8", data: f.data };
        if let Some(name) = one_file.as_deref().filter(|_| csv_made) {
            let max = usize::try_from(max_bytes).unwrap_or(usize::MAX);
            let (csv, left) = super::csv::one_file(&made.gathered, lang, name, max);
            made.left_out = left;
            made.csv_too_large = csv.is_err();
            made.csv = csv.ok().flatten().map(table);
        } else if csv_made {
            let (csv, left) = super::csv::files(&made.gathered, lang);
            made.left_out = left;
            made.csv = match csv.len() {
                0 => None,
                1 => csv.into_iter().next().map(table),
                _ => {
                    let data = super::csv::zip(&csv).map_err(|e| problem("reports.render_failed", e))?;
                    let name = base.trim_end_matches(".pdf").to_string() + ".zip";
                    Some(Attachment { name, content_type: "application/zip", data })
                }
            };
        }
        made.outcome = super::outcome::made(
            &made.gathered,
            super::outcome::Formats { pdf: pdf_wanted, csv: csv_made, csv_one: one_file.as_deref() },
            made.pdf.as_ref().map(|f| f.name.clone()),
            made.csv.as_ref().map(|f| f.name.clone()).or(one_file.clone().filter(|_| made.csv_too_large)),
        );
        Ok(made)
    };
    tokio::task::spawn_blocking(work).await.map_err(|e| {
        tracing::error!("making the files of a report: {e}");
        problem("reports.internal", UNEXPECTED)
    })?
}

/// The size of files in a mail: base64 with a line break every 76 characters.
pub fn encoded_size(files: &[&Attachment]) -> u64 {
    files
        .iter()
        .map(|f| {
            let n = f.data.len() as u64;
            n.div_ceil(3) * 4 + n.div_ceil(57) * 2
        })
        .sum()
}

async fn store_sent_to(state: &AppState, run_id: &str, sent_to: &[String]) {
    let json = serde_json::to_string(sent_to).expect("addresses always serialize");
    if let Err(e) = sqlx::query("UPDATE report_runs SET sent_to = $1 WHERE id = $2")
        .bind(json)
        .bind(run_id)
        .execute(&state.db)
        .await
    {
        tracing::warn!(run = %run_id, "the recipients reached cannot be stored: {e}");
    }
}

async fn attempt(
    state: &AppState,
    mailer: &dyn Mailer,
    report: &Stored,
    run_id: &str,
    sent_before: &[String],
    test_for: Option<&str>,
) -> ApiResult<Outcome> {
    let now = state.clock.now_ms();
    let ctx = match creator_ctx(state, report).await? {
        Ok(ctx) => ctx,
        Err(p) => return Ok(Outcome::Suspended(p)),
    };
    // A creator who reaches the organization as server admin: what the run writes is marked so.
    let via = ctx.via_server_admin();
    let run = attempt_as(state, mailer, report, run_id, sent_before, &ctx, now, test_for);
    crate::audit::as_server_admin_if(via, run).await
}

/// `attempt` once the creator's context `ctx` holds.
#[expect(clippy::too_many_arguments, reason = "the parts of one run, passed through")]
async fn attempt_as(
    state: &AppState,
    mailer: &dyn Mailer,
    report: &Stored,
    run_id: &str,
    sent_before: &[String],
    ctx: &OrgCtx,
    now: i64,
    test_for: Option<&str>,
) -> ApiResult<Outcome> {
    let fail = |problem: Problem, retry: bool| Outcome::Failed {
        problem,
        retry,
        sent_to: sent_before.to_vec(),
        outcome: None,
    };
    let (targets, mut skipped) = targets(state, report, test_for).await?;
    if targets.is_empty() {
        return Ok(fail(problem("reports.no_recipients", "no recipient may receive this report now"), false));
    }
    let formats = report.formats();
    let pdf_wanted = formats.contains(&ReportFormat::Pdf);
    let csv_wanted = formats.contains(&ReportFormat::Csv) && targets.iter().any(|t| t.csv);
    let limits = super::limits(state).await?;
    let permit = match rendering_place(state).await {
        Ok(p) => p,
        Err(p) => return Ok(fail(p, true)),
    };
    let budget = super::gather::Budget::new(limits.max_attachment_bytes, !csv_wanted);
    let one_file = report.csv_one_file().then(|| crate::analysis::export::file_name(&report.name, "csv"));
    let formats_made = super::outcome::Formats { pdf: pdf_wanted, csv: csv_wanted, csv_one: one_file.as_deref() };
    let g = match make(state, ctx, report, now, &budget).await? {
        Ok(g) => g,
        Err(NotMade { problem, gathered }) => {
            let outcome = gathered.as_ref().map(|g| super::outcome::not_made(g, formats_made));
            return Ok(Outcome::Failed { problem, retry: true, sent_to: sent_before.to_vec(), outcome });
        }
    };
    let made = match files(permit, report, g, now, csv_wanted, limits.max_attachment_bytes).await {
        Ok(made) => made,
        Err(p) => return Ok(fail(p, false)),
    };
    let with_outcome = |p: Problem| Outcome::Failed {
        problem: p,
        retry: false,
        sent_to: sent_before.to_vec(),
        outcome: Some(made.outcome.clone()),
    };
    if made.csv_too_large {
        return Ok(with_outcome(problem(
            "reports.attachment_too_large",
            format!(
                "the one CSV file takes more than the {} bytes a report mail may carry",
                limits.max_attachment_bytes
            ),
        )));
    }
    let largest: Vec<&Attachment> = made.pdf.iter().chain(made.csv.iter()).collect();
    if largest.is_empty() || (!pdf_wanted && made.csv.is_none()) {
        return Ok(with_outcome(problem(
            "reports.nothing_to_send",
            "the report has no file to send: no PDF and no table for CSV",
        )));
    }
    let bytes = encoded_size(&largest);
    if bytes > limits.max_attachment_bytes {
        return Ok(with_outcome(problem(
            "reports.attachment_too_large",
            format!(
                "the files take {bytes} bytes in the mail, more than the {} a report mail may carry",
                limits.max_attachment_bytes
            ),
        )));
    }
    let brand = crate::mail::brand_or_own(state).await;
    let org = org_name(state, &report.org_id).await?;
    let dashboard = crate::mail::public_url(state).map(|base| format!("{base}/dashboards/{}", report.dashboard_id));
    let mut sent_to = sent_before.to_vec();
    let mut refused = 0;
    let mut csv_withheld = 0;
    let mut receiving = 0;
    for t in &targets {
        let mut files: Vec<Attachment> = made.pdf.iter().cloned().collect();
        if t.csv {
            files.extend(made.csv.iter().cloned());
        } else if made.csv.is_some() || formats.contains(&ReportFormat::Csv) {
            csv_withheld += 1;
        }
        if files.is_empty() {
            // A CSV-only report for someone who may not have the CSV files: nothing to send.
            skipped += 1;
            continue;
        }
        receiving += 1;
        if sent_to.contains(&t.email) {
            continue;
        }
        let unsubscribe = if t.external {
            crate::mail::public_url(state).map(|base| {
                format!(
                    "{base}/api/reports/unsubscribe/{}",
                    unsubscribe_token(&report.id, &report.unsubscribe_key, &t.email)
                )
            })
        } else {
            None
        };
        let left_out = if t.csv { made.left_out.as_slice() } else { &[] };
        let content = report_mail(
            report,
            &made.gathered,
            &files,
            left_out,
            &Sender {
                brand: &brand,
                org: org.as_deref(),
                creator: &ctx.user.name,
                dashboard: dashboard.as_deref().filter(|_| !t.external),
            },
            unsubscribe.as_deref(),
            test_for.is_some(),
            now,
        );
        match mailer.send(&t.email, &content, &files, unsubscribe.as_deref()).await {
            Ok(()) => {
                sent_to.push(t.email.clone());
                // Stored at once, so a run resumed after a stop does not mail them again.
                store_sent_to(state, run_id, &sent_to).await;
            }
            Err(e) if e.connection => {
                return Ok(Outcome::Failed {
                    problem: problem(&e.reason, "the mail server could not be reached or did not answer"),
                    retry: true,
                    sent_to,
                    outcome: Some(made.outcome.clone()),
                });
            }
            Err(e) => {
                tracing::info!(report = %report.id, "a report mail was refused for one recipient: {}", e.reason);
                refused += 1;
            }
        }
    }
    if sent_to.is_empty() {
        let p = if refused > 0 {
            problem("reports.all_refused", "the mail server refused every recipient")
        } else {
            problem("reports.no_recipients", "no recipient may receive this report now")
        };
        return Ok(Outcome::Failed { problem: p, retry: false, sent_to, outcome: Some(made.outcome) });
    }
    let skipped = skipped + refused;
    let note =
        (skipped > 0).then(|| problem("reports.recipients_left_out", format!("{skipped} recipients were left out")));
    Ok(Outcome::Done {
        status: if skipped > 0 { RunStatus::Partial } else { RunStatus::Ok },
        recipients: receiving + skipped - refused,
        sent: i64::try_from(sent_to.len()).unwrap_or(0),
        skipped,
        csv_withheld,
        bytes: i64::try_from(bytes).unwrap_or(i64::MAX),
        pages: made.pages.map(|p| p as i64),
        note,
        outcome: made.outcome,
    })
}
/// What `execute` reads of a claimed run.
#[derive(sqlx::FromRow)]
struct Claimed {
    org_id: String,
    report_id: String,
    attempt: i64,
    sent_to: Option<String>,
    trigger_kind: String,
    triggered_by: Option<String>,
}

/// Runs the claimed run `run_id` to its end and stores how it ended.
pub async fn execute(state: &AppState, mailer: &dyn Mailer, run_id: &str) -> ApiResult<()> {
    let row: Option<Claimed> = sqlx::query_as(
        "SELECT org_id, report_id, attempt, sent_to, trigger_kind, triggered_by FROM report_runs WHERE id = $1",
    )
    .bind(run_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(Claimed { org_id, report_id, attempt: attempt_no, sent_to, trigger_kind: trigger, triggered_by }) = row
    else {
        return Ok(());
    };
    // A test run without the person who started it reaches nobody.
    let test = trigger == TEST_TRIGGER;
    let test_for = test.then(|| triggered_by.unwrap_or_default());
    let Some(report) = load(&state.db, &org_id, &report_id).await? else { return Ok(()) };
    if !super::enabled_for(state, &org_id).await? {
        // Turned off for the server or the organization after the run was queued.
        sqlx::query(
            "UPDATE report_runs SET status = 'skipped', finished_at = $1, lease_until = NULL, sent_to = NULL, \
             error_code = $3, error_message = $4 WHERE id = $2",
        )
        .bind(state.clock.now_ms())
        .bind(run_id)
        .bind("reports.disabled")
        .bind("reports are turned off")
        .execute(&state.db)
        .await?;
        return Ok(());
    }
    let sent_before: Vec<String> = sent_to.as_deref().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    let made = attempt(state, mailer, &report, run_id, &sent_before, test_for.as_deref());
    let outcome = match crate::panic_log::caught("making a report", made).await {
        Some(Ok(o)) => o,
        Some(Err(e)) => Outcome::Failed {
            problem: problem("reports.internal", e.message),
            retry: true,
            sent_to: sent_before,
            outcome: None,
        },
        // Not tried again: the same report would most likely end the same way. Who already has
        // the mail was stored while it went out.
        None => {
            let sent: Option<String> = sqlx::query_scalar("SELECT sent_to FROM report_runs WHERE id = $1")
                .bind(run_id)
                .fetch_one(&state.db)
                .await?;
            Outcome::Failed {
                problem: problem("reports.internal", UNEXPECTED),
                retry: false,
                sent_to: sent.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(sent_before),
                outcome: None,
            }
        }
    };
    finish(state, mailer, &report, run_id, attempt_no, outcome, test).await
}

/// Stores how a run ended. A test run (`test`) only records itself: it is not tried again, the
/// creator gets no failure mail, and the report's suspension stays as the scheduled runs left it.
async fn finish(
    state: &AppState,
    mailer: &dyn Mailer,
    report: &Stored,
    run_id: &str,
    attempt_no: i64,
    outcome: Outcome,
    test: bool,
) -> ApiResult<()> {
    let now = state.clock.now_ms();
    match outcome {
        Outcome::Done { status, recipients, sent, skipped, csv_withheld, bytes, pages, note, outcome } => {
            let mut tx = crate::db::begin(&state.db).await?;
            sqlx::query(
                "UPDATE report_runs SET status = $1, finished_at = $2, lease_until = NULL, sent_to = NULL, \
                 recipients = $3, sent = $4, skipped_recipients = $5, attachment_bytes = $6, pages = $7, \
                 error_code = $8, error_message = $9, csv_withheld = $11, outcome = $12 WHERE id = $10",
            )
            .bind(status.as_str())
            .bind(now)
            .bind(recipients)
            .bind(sent)
            .bind(skipped)
            .bind(bytes)
            .bind(pages)
            .bind(note.as_ref().map(|n| n.code.clone()))
            .bind(note.as_ref().map(|n| n.message.clone()))
            .bind(run_id)
            .bind(csv_withheld)
            .bind(outcome_json(&outcome))
            .execute(&mut *tx)
            .await?;
            // Rights are back: the report is no longer suspended.
            if !test {
                sqlx::query("UPDATE reports SET suspended_reason = NULL, suspended_at = NULL WHERE id = $1")
                    .bind(&report.id)
                    .execute(&mut *tx)
                    .await?;
            }
            crate::db::commit(tx).await?;
        }
        Outcome::Suspended(p) => {
            let mut tx = crate::db::begin(&state.db).await?;
            sqlx::query(
                "UPDATE report_runs SET status = $1, finished_at = $2, lease_until = NULL, sent_to = NULL, \
                 error_code = $3, error_message = $4 WHERE id = $5",
            )
            .bind(RunStatus::Suspended.as_str())
            .bind(now)
            .bind(&p.code)
            .bind(crate::text::without_nul(&p.message).as_ref())
            .bind(run_id)
            .execute(&mut *tx)
            .await?;
            if test {
                crate::db::commit(tx).await?;
                return Ok(());
            }
            let reason = json!({ "code": p.code, "message": p.message }).to_string();
            sqlx::query(
                "UPDATE reports SET suspended_reason = $1, suspended_at = COALESCE(suspended_at, $2) WHERE id = $3",
            )
            .bind(&reason)
            .bind(now)
            .bind(&report.id)
            .execute(&mut *tx)
            .await?;
            crate::db::commit(tx).await?;
            tracing::info!(report = %report.id, "report suspended: {}", p.code);
        }
        Outcome::Failed { problem: p, retry, sent_to, outcome } => {
            let sent_json = serde_json::to_string(&sent_to).expect("addresses always serialize");
            let outcome = outcome.as_ref().map(outcome_json);
            if retry && attempt_no < 2 && !test {
                sqlx::query(
                    "UPDATE report_runs SET status = $1, attempt = 2, not_before = $2, lease_until = NULL, sent_to = $3, \
                     error_code = $4, error_message = $5, outcome = $7 WHERE id = $6",
                )
                .bind(RunStatus::Queued.as_str())
                .bind(now + RETRY_AFTER_MS)
                .bind(&sent_json)
                .bind(&p.code)
                .bind(crate::text::without_nul(&p.message).as_ref())
                .bind(run_id)
                .bind(&outcome)
                .execute(&state.db)
                .await?;
                tracing::info!(report = %report.id, "report run failed ({}); trying once more in 5 minutes", p.code);
                return Ok(());
            }
            sqlx::query(
                "UPDATE report_runs SET status = $1, finished_at = $2, lease_until = NULL, sent_to = NULL, sent = $3, \
                 error_code = $4, error_message = $5, outcome = $7 WHERE id = $6",
            )
            .bind(RunStatus::Failed.as_str())
            .bind(now)
            .bind(i64::try_from(sent_to.len()).unwrap_or(0))
            .bind(&p.code)
            .bind(crate::text::without_nul(&p.message).as_ref())
            .bind(run_id)
            .bind(&outcome)
            .execute(&state.db)
            .await?;
            tracing::warn!(report = %report.id, "report run failed: {} ({})", p.message, p.code);
            if !test {
                tell_creator(state, mailer, report, &p, now).await?;
            }
        }
    }
    Ok(())
}

/// The outcome as the run keeps it: titles, file names and reasons, never data.
fn outcome_json(outcome: &ReportOutcome) -> String {
    serde_json::to_string(outcome).expect("an outcome always serializes")
}

/// The failure mail to the creator, at most one per report and day.
async fn tell_creator(state: &AppState, mailer: &dyn Mailer, report: &Stored, p: &Problem, now: i64) -> ApiResult<()> {
    let claimed = sqlx::query(
        "UPDATE reports SET failure_mailed_at = $1 WHERE id = $2 AND (failure_mailed_at IS NULL OR failure_mailed_at <= $3)",
    )
    .bind(now)
    .bind(&report.id)
    .bind(now - FAILURE_MAIL_EVERY_MS)
    .execute(&state.db)
    .await?
    .rows_affected();
    if claimed == 0 {
        return Ok(());
    }
    // A service account's address is made up; it gets no mail.
    let row: Option<(String,)> =
        sqlx::query_as("SELECT email FROM users WHERE id = $1 AND disabled = 0 AND service_account = 0")
            .bind(&report.owner_id)
            .fetch_optional(&state.db)
            .await?;
    let Some((email,)) = row else { return Ok(()) };
    let runs = crate::mail::public_url(state).map(|base| format!("{base}/reports/{}/runs", report.id));
    let (brand, org) = (crate::mail::brand_or_own(state).await, org_name(state, &report.org_id).await?);
    let content = failure_mail(report, p, &brand, org.as_deref(), runs.as_deref(), now);
    if let Err(e) = mailer.send(&email, &content, &[], None).await {
        tracing::warn!(report = %report.id, "the failure mail to the creator was not sent: {}", e.reason);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored(language: &str) -> Stored {
        Stored {
            id: "r1".into(),
            org_id: "o".into(),
            name: "Vertrieb <Woche>".into(),
            description: "Erste Zeile\nZweite Zeile".into(),
            dashboard_id: "d1".into(),
            panel_ids: None,
            time_from: None,
            time_to: None,
            variables: "{}".into(),
            schedule: r#"{"kind":"daily","time":"10:00"}"#.into(),
            time_zone: "Europe/Berlin".into(),
            formats: r#"["pdf","csv"]"#.into(),
            language: language.into(),
            recipients: "[]".into(),
            paused: 0,
            next_run_at: None,
            owner_id: "u".into(),
            suspended_reason: None,
            suspended_at: None,
            failure_mailed_at: None,
            unsubscribe_key: String::new(),
            version: 1,
            created_by: None,
            created_at: 0,
            updated_at: 0,
            csv_one_file: 0,
        }
    }

    /// 2026-11-05T13:20:00Z.
    const NOW: i64 = 1_793_884_800_000;
    const PUBLIC: &str = "https://kalzit.example";

    fn mail_of(language: &str, outside: bool) -> MailContent {
        let g = Gathered {
            dashboard_title: "Bestellungen je Region".into(),
            range: crate::shapes::TimeRange { from: NOW - 7 * 86_400_000, to: NOW },
            zone: chrono_tz::Europe::Berlin,
            variables: BTreeMap::new(),
            constants: BTreeMap::new(),
            panels: Vec::new(),
        };
        let files = [Attachment { name: "vertrieb.pdf".into(), content_type: "application/pdf", data: Vec::new() }];
        let brand = Brand::kalzit("kalzit.example");
        let dashboard = format!("{PUBLIC}/dashboards/d1");
        let from = Sender {
            brand: &brand,
            org: Some("Sunstone Analytics"),
            creator: "Jonas Weber",
            dashboard: (!outside).then_some(dashboard.as_str()),
        };
        let leave = format!("{PUBLIC}/api/reports/unsubscribe/tok");
        let unsubscribe = outside.then_some(leave.as_str());
        report_mail(&stored(language), &g, &files, &[], &from, unsubscribe, false, NOW)
    }

    fn links(html: &str) -> Vec<&str> {
        html.split("href=\"").skip(1).map(|rest| &rest[..rest.find('"').unwrap()]).collect()
    }

    /// Board Mails.dc.html, frame 12: the shared frame; members get the way to the dashboard, an
    /// outside address the way out of the report and no other link, and no name of a person.
    #[test]
    fn report_mails_have_the_shared_frame_and_outside_addresses_no_link_into_kalzit() {
        let c = mail_of("de", false);
        assert!(c.html.contains("class=\"k-card\"") && c.html.contains("src=\"cid:mark@kalzit\""), "{}", c.html);
        assert_eq!(c.images.len(), 1, "the mark travels with the mail");
        assert_eq!(c.subject, "Bericht: Vertrieb <Woche>");
        assert!(c.html.contains(">Vertrieb &lt;Woche&gt;</h1>"), "{}", c.html);
        assert!(c.html.contains(">Im Anhang</th>") && c.html.contains(">vertrieb.pdf</td>"), "{}", c.html);
        assert!(c.html.contains(">6. November 2026, 10:00</td>"), "the next report: {}", c.html);
        assert!(c.html.contains(">Zweite Zeile</p>"), "{}", c.html);
        assert!(links(&c.html).iter().all(|l| *l == "https://kalzit.example/dashboards/d1"), "{}", c.html);
        assert!(!links(&c.html).is_empty() && c.html.contains("im Auftrag von Jonas Weber."), "{}", c.html);

        for language in ["de", "en"] {
            let c = mail_of(language, true);
            assert_eq!(links(&c.html), ["https://kalzit.example/api/reports/unsubscribe/tok"], "{}", c.html);
            let addresses: Vec<&str> = c.text.split_whitespace().filter(|w| w.contains("://")).collect();
            assert_eq!(addresses, ["https://kalzit.example/api/reports/unsubscribe/tok"], "{}", c.text);
            for part in [&c.html, &c.text] {
                assert!(!part.contains("Jonas") && part.contains("Sunstone Analytics"), "{part}");
            }
        }
    }

    #[test]
    fn the_failure_mail_says_why_and_leads_to_the_runs() {
        let brand = Brand::kalzit("kalzit.example");
        let runs = "https://kalzit.example/reports/r1/runs";
        let p = problem("timeout", "the mail server <x> did not answer");
        let c = failure_mail(&stored("en"), &p, &brand, Some("Sunstone"), Some(runs), NOW);
        assert_eq!(c.subject, "Report not sent: Vertrieb <Woche>");
        assert!(c.html.contains("class=\"k-card\"") && c.html.contains(">Reason</th>"), "{}", c.html);
        assert!(!c.html.contains("<x>") && links(&c.html).iter().all(|l| *l == runs), "{}", c.html);
        assert!(c.html.contains(">November 6, 2026, 10:00</td>"), "{}", c.html);
        // A paused report names no next time and promises none.
        let paused = Stored { paused: 1, ..stored("en") };
        let c = failure_mail(&paused, &p, &brand, None, None, NOW);
        assert!(!c.html.contains("Next attempt") && !c.html.contains("next time"), "{}", c.html);
        assert!(links(&c.html).is_empty(), "{}", c.html);
    }

    /// A known reason reads in the report's language with its code, and names the panel it is
    /// about; an unknown one keeps the server's text.
    #[test]
    fn the_failure_mail_says_why_in_the_reports_language() {
        let brand = Brand::kalzit("kalzit.example");
        let html = |language: &str, p: &Problem| failure_mail(&stored(language), p, &brand, None, None, NOW).html;
        let lost = problem("mail.no_answer", "the mail server could not be reached or did not answer");
        let de = html("de", &lost);
        assert!(de.contains(">Der Mailserver hat nicht rechtzeitig geantwortet. (mail.no_answer)</td>"), "{de}");
        assert!(!de.contains("the mail server") && !de.contains(">Panel</th>"), "{de}");
        let en = html("en", &lost);
        assert!(en.contains(">The mail server did not answer in time. (mail.no_answer)</td>"), "{en}");

        let missing = Problem {
            panel: Some("Umsatz".into()),
            ..problem("reports.query_missing", "panel Umsatz: query A gave no answer")
        };
        let de = html("de", &missing);
        assert!(de.contains(">Eine Abfrage hat keine Antwort geliefert. (reports.query_missing)</td>"), "{de}");
        assert!(de.contains(">Panel</th>") && de.contains(">Umsatz</td>") && !de.contains("gave no answer"), "{de}");

        let unknown = Problem { code: "steps.odd".into(), message: "panel Umsatz: odd".into(), ..missing };
        let de = html("de", &unknown);
        assert!(de.contains(">panel Umsatz: odd (steps.odd)</td>") && !de.contains(">Panel</th>"), "{de}");
    }

    #[test]
    fn the_mail_speaks_of_one_csv_file_or_of_several() {
        let start = |lang, one_file| {
            let line = left_out_line(&["Bestellungen", "Trace"], lang, one_file);
            assert!(line.ends_with(": Bestellungen, Trace."), "{line}");
            line.split(',').next().unwrap().to_string()
        };
        assert_eq!(start(ReportLanguage::De, false), "Nicht in den CSV-Dateien");
        assert_eq!(start(ReportLanguage::De, true), "Nicht in der CSV-Datei");
        assert_eq!(start(ReportLanguage::En, false), "Not in the CSV files");
        assert_eq!(start(ReportLanguage::En, true), "Not in the CSV file");
    }
}
