//! What "Needs attention" on the start page lists (docs/api/start.md, "Needs attention"): firing
//! rules, sources whose last test failed, the person's own reports and public links with a
//! problem, and silences about to end. Every kind asks for its own right, and no row says more
//! than the list of its area does. Nothing is evaluated, tested or sent for it.

use serde::Serialize;

use super::blocks::Person;
use super::settings::AttentionPart;
use crate::app::AppState;
use crate::authz::{DatasourceAccess, Permission};
use crate::error::ApiResult;

/// Rows per kind; a start page shows fewer, and says that there are more.
const MAX_ROWS: usize = 50;
/// The own links looked at, those that end first: each is checked with its creator's rights.
const MAX_LINKS: usize = 20;
/// The own reports looked at, each with the right to its dashboard.
const MAX_REPORTS: i64 = 50;
/// A silence shows this long before it ends, a public link that long.
const SILENCE_ENDS_MS: i64 = 2 * 60 * 60 * 1000;
const LINK_ENDS_MS: i64 = 7 * 24 * 60 * 60 * 1000;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum AttentionReason {
    Firing,
    Error,
    NoData,
    /// A source whose last connection test failed.
    Unreachable,
    /// A report whose last run failed.
    Failed,
    Suspended,
    /// A silence or a public link that ends soon.
    Ending,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct AttentionRow {
    pub kind: AttentionPart,
    pub id: String,
    /// Of the rule, source or report, the title of the linked dashboard, or the comment of the
    /// silence; `null` for a dashboard the person may not read any more.
    pub name: Option<String>,
    pub reason: AttentionReason,
    /// Since when, for something that ends soon until when; `null` when that is not known.
    pub at: Option<i64>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Attention {
    /// By kind: rules, sources, reports, links, silences.
    pub rows: Vec<AttentionRow>,
    /// Some kind has more rows than are answered.
    pub more: bool,
}

impl Attention {
    fn add(&mut self, rows: Vec<AttentionRow>) {
        self.more |= rows.len() > MAX_ROWS;
        self.rows.extend(rows.into_iter().take(MAX_ROWS));
    }
}

/// The rows of `kinds` (all without) the person has the right to.
pub async fn load(state: &AppState, person: &Person<'_>, kinds: Option<&[AttentionPart]>) -> ApiResult<Attention> {
    let may = |kind: AttentionPart, permission: Permission| {
        person.ctx.permissions.contains(&permission) && kinds.is_none_or(|kinds| kinds.contains(&kind))
    };
    let now = state.clock.now_ms();
    let mut out = Attention::default();
    if may(AttentionPart::Rules, Permission::AlertsRead) {
        out.add(rules(state, person).await?);
    }
    if may(AttentionPart::Sources, Permission::DatasourcesRead) {
        out.add(sources(state, person).await?);
    }
    if may(AttentionPart::Reports, Permission::ReportsRead) {
        out.add(reports(state, person).await?);
    }
    if may(AttentionPart::Shares, Permission::DashboardsShare) {
        out.add(links(state, person, now).await?);
    }
    if may(AttentionPart::Silences, Permission::AlertsRead) {
        out.add(silences(state, person, now).await?);
    }
    Ok(out)
}

/// The rules in a state that wants somebody, the most severe first, then the newest. States and
/// names only: what everybody with `alerts:read` sees, whatever their rights on the source.
async fn rules(state: &AppState, person: &Person<'_>) -> ApiResult<Vec<AttentionRow>> {
    let found: Vec<(String, String, String, i64)> = sqlx::query_as(
        "SELECT r.id, r.name, i.state, MIN(i.state_since) FROM alert_instances i JOIN alert_rules r ON r.id = i.rule_id \
         WHERE i.org_id = $1 AND r.paused = 0 AND i.state IN ('firing', 'error', 'no_data') \
         GROUP BY r.id, r.name, i.state",
    )
    .bind(&person.ctx.org_id)
    .fetch_all(&state.db)
    .await?;
    let mut ranked: Vec<(u8, AttentionRow)> = found
        .into_iter()
        .map(|(id, name, rule_state, since)| {
            let (rank, reason) = match rule_state.as_str() {
                "firing" => (0, AttentionReason::Firing),
                "error" => (1, AttentionReason::Error),
                _ => (2, AttentionReason::NoData),
            };
            (rank, AttentionRow { kind: AttentionPart::Rules, id, name: Some(name), reason, at: Some(since) })
        })
        .collect();
    ranked.sort_by(|(a, x), (b, y)| a.cmp(b).then(y.at.cmp(&x.at)).then(x.id.cmp(&y.id)));
    // A rule once, in its most severe state.
    let mut seen = std::collections::HashSet::new();
    ranked.retain(|(_, row)| seen.insert(row.id.clone()));
    Ok(ranked.into_iter().map(|(_, row)| row).collect())
}

async fn sources(state: &AppState, person: &Person<'_>) -> ApiResult<Vec<AttentionRow>> {
    let access = DatasourceAccess::load(&state.db, person.ctx).await?;
    let failed: Vec<(String, String, Option<i64>, i64)> = sqlx::query_as(
        "SELECT d.id, d.name, h.failing_since, h.tested_at FROM datasources d \
         JOIN datasource_health h ON h.datasource_id = d.id \
         WHERE d.org_id = $1 AND d.deleted_at IS NULL AND h.ok = 0 ORDER BY h.tested_at DESC, d.id",
    )
    .bind(&person.ctx.org_id)
    .fetch_all(&state.db)
    .await?;
    let readable = failed.into_iter().filter(|(id, ..)| access.allows(Permission::DatasourcesRead, id));
    Ok(readable
        .map(|(id, name, since, tested_at)| AttentionRow {
            kind: AttentionPart::Sources,
            id,
            name: Some(name),
            reason: AttentionReason::Unreachable,
            at: Some(since.unwrap_or(tested_at)),
        })
        .collect())
}

/// The person's own reports that are suspended, or whose last finished run failed. As in the list of
/// reports, only those on a dashboard the person can read.
async fn reports(state: &AppState, person: &Person<'_>) -> ApiResult<Vec<AttentionRow>> {
    if !crate::reports::enabled_for(state, &person.ctx.org_id).await? {
        return Ok(Vec::new());
    }
    let found: Vec<(String, String, String, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT r.id, r.name, r.dashboard_id, r.suspended_at, l.finished_at FROM reports r \
         LEFT JOIN report_runs l ON l.status = 'failed' AND l.id = (SELECT n.id FROM report_runs n \
         WHERE n.report_id = r.id AND n.status IN ('ok', 'partial', 'failed') \
         ORDER BY n.created_at DESC, n.id DESC LIMIT 1) \
         WHERE r.org_id = $1 AND r.owner_id = $2 AND r.paused = 0 \
         AND (r.suspended_at IS NOT NULL OR l.id IS NOT NULL) ORDER BY r.updated_at DESC, r.id LIMIT $3",
    )
    .bind(&person.ctx.org_id)
    .bind(&person.ctx.user.id)
    .bind(MAX_REPORTS)
    .fetch_all(&state.db)
    .await?;
    let mut rows = Vec::new();
    for (id, name, dashboard_id, suspended_at, failed_at) in found {
        if crate::reports::run::reads_dashboard(state, person.ctx, &dashboard_id).await? {
            let (reason, at) = match suspended_at {
                Some(at) => (AttentionReason::Suspended, Some(at)),
                None => (AttentionReason::Failed, failed_at),
            };
            rows.push(AttentionRow { kind: AttentionPart::Reports, id, name: Some(name), reason, at });
        }
    }
    Ok(rows)
}

/// The person's own public links that are suspended or end soon, whatever an admin sees besides.
async fn links(state: &AppState, person: &Person<'_>, now: i64) -> ApiResult<Vec<AttentionRow>> {
    let own = crate::routes::sharing::own_open_links(state, person.ctx, now, MAX_LINKS).await?;
    Ok(own
        .into_iter()
        .filter_map(|link| {
            let (reason, at) = match link.suspended {
                // Found anew with every request, so nobody knows since when.
                true => (AttentionReason::Suspended, None),
                false if link.expires_at <= now + LINK_ENDS_MS => (AttentionReason::Ending, Some(link.expires_at)),
                false => return None,
            };
            Some(AttentionRow { kind: AttentionPart::Shares, id: link.id, name: link.title, reason, at })
        })
        .collect())
}

/// The silences in effect that end soon, the next one first.
async fn silences(state: &AppState, person: &Person<'_>, now: i64) -> ApiResult<Vec<AttentionRow>> {
    let found: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT id, comment, ends_at FROM alert_silences WHERE org_id = $1 AND ended_at IS NULL \
         AND starts_at <= $2 AND ends_at > $2 AND ends_at <= $3 ORDER BY ends_at, id LIMIT $4",
    )
    .bind(&person.ctx.org_id)
    .bind(now)
    .bind(now + SILENCE_ENDS_MS)
    .bind(MAX_ROWS as i64 + 1)
    .fetch_all(&state.db)
    .await?;
    Ok(found
        .into_iter()
        .map(|(id, comment, ends_at)| AttentionRow {
            kind: AttentionPart::Silences,
            id,
            name: Some(comment),
            reason: AttentionReason::Ending,
            at: Some(ends_at),
        })
        .collect())
}
