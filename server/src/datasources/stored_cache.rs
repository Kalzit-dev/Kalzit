//! A correction for Jira data sources saved before Jira kept answers by default
//! (docs/quality/performance/sources-and-timeouts.md, PERF-C1). The form of earlier versions wrote
//! its default, "off", into every source, so an "off" that somebody chose looks the same: at the
//! first start of this version both are switched on, for 60 seconds.
//!
//! Not a migration: the tables stay as they are, so an earlier version can still open the database.
//!
//! - **Once.** The row `DONE_KEY` in `server_settings` and the corrections are one transaction. Of
//!   several servers that start together, one inserts the row; the others wait for it and find the
//!   work done. A source switched off afterwards stays off. After an error nothing is changed, and
//!   the next start tries again.
//! - **Not touched:** a source whose cache is on, with the time it has; a source that says nothing
//!   about it (it follows its kind's default); a source managed by provisioning files, unlocked
//!   ones included, because the file decides and a change here would be drift; `updated_at`,
//!   because nobody edited the source. Sources in the trash are corrected, so a restored one
//!   behaves like the others.

use serde_json::{Value, json};
use sqlx::AnyPool;

use super::cache::DEFAULT_TTL_SECS;

/// The row in `server_settings` that says the correction ran.
pub const DONE_KEY: &str = "migrations.jira_cache";

/// The settings with the cache switched on, `None` when there is nothing to correct.
fn corrected(stored: &str) -> Option<String> {
    let mut settings: Value = serde_json::from_str(stored).ok()?;
    let fields = settings.as_object_mut()?;
    if fields.get("cacheEnabled") != Some(&Value::Bool(false)) {
        return None;
    }
    fields.insert("cacheEnabled".into(), json!(true));
    if let Some(secs) = fields.get_mut("cacheTtlSecs") {
        *secs = json!(DEFAULT_TTL_SECS);
    }
    Some(settings.to_string())
}

/// Runs the correction unless it ran before; how many sources it switched on.
pub async fn run(pool: &AnyPool, now: i64) -> Result<u64, sqlx::Error> {
    // Also what holds back a second server: it waits here until the first one has committed.
    let mark = "INSERT INTO server_settings (key, value, version, updated_by, updated_at) \
                VALUES ($1, '1', 1, NULL, $2) ON CONFLICT (key) DO NOTHING";
    let mut tx = crate::db::begin(pool).await?;
    if sqlx::query(mark).bind(DONE_KEY).bind(now).execute(&mut *tx).await?.rows_affected() == 0 {
        tx.rollback().await?;
        return Ok(0);
    }
    let sources: Vec<(String, String)> = sqlx::query_as(
        "SELECT id, settings FROM datasources WHERE kind = 'jira' AND NOT EXISTS (SELECT 1 FROM \
         provisioned_resources p WHERE p.kind = 'datasource' AND p.resource_id = datasources.id) ORDER BY id",
    )
    .fetch_all(&mut *tx)
    .await?;
    let mut switched_on = 0;
    for (id, mut stored) in sources {
        while let Some(settings) = corrected(&stored) {
            // Only over what was read: another server may have saved the source meanwhile.
            let saved = sqlx::query("UPDATE datasources SET settings = $1 WHERE id = $2 AND settings = $3")
                .bind(settings)
                .bind(&id)
                .bind(&stored)
                .execute(&mut *tx)
                .await?;
            if saved.rows_affected() > 0 {
                switched_on += 1;
                break;
            }
            let row: Option<(String,)> = sqlx::query_as("SELECT settings FROM datasources WHERE id = $1")
                .bind(&id)
                .fetch_optional(&mut *tx)
                .await?;
            let Some((newer,)) = row else { break };
            stored = newer;
        }
    }
    crate::db::commit(tx).await?;
    Ok(switched_on)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_cache_that_is_off_is_switched_on() {
        for (stored, now) in [
            (r#"{"cacheEnabled":false}"#, Some(r#"{"cacheEnabled":true}"#)),
            // However it is written, and with the keys inside a value.
            (
                r#"{ "url": "\"cacheEnabled\":false", "cacheTtlSecs": 86400, "cacheEnabled" : false }"#,
                Some(r#"{"cacheEnabled":true,"cacheTtlSecs":60,"url":"\"cacheEnabled\":false"}"#),
            ),
            (r#"{"cacheEnabled":true,"cacheTtlSecs":30}"#, None),
            (r#"{"cacheTtlSecs":30}"#, None),
            (r#"{"cacheEnabled":null}"#, None),
            ("{}", None),
            ("[]", None),
            ("not JSON", None),
        ] {
            assert_eq!(corrected(stored).as_deref(), now, "{stored}");
        }
    }
}
