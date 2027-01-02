//! `kalzit signin-page reset`: back to the standard sign-in page without signing in, for a page
//! nobody can use any more. A running server follows within seconds (`cluster`) or, on SQLite, when
//! its copy of the settings is renewed (30 seconds).

use anyhow::{Context, Result};
use serde_json::json;

use super::{FORM_KEY, METHODS_KEY, SETTINGS, picture};
use crate::clock::{Clock, SystemClock};
use crate::config::Config;

/// What the command did, as it is printed.
pub async fn run(config: &Config) -> Result<String> {
    // As root on another account's data: the files the database creates stay that account's.
    let rights = crate::updates::cli::Rights::detect(&config.paths.data_dir)?;
    rights.as_owner()?;
    let db = crate::db::connect(&config.database_url(), 1).await.context("opening the database")?;
    let done = reset(&db, SystemClock.now_ms()).await;
    db.close().await;
    let (settings, picture) = done?;
    let mut lines = vec![match (settings, picture) {
        (0, false) => "The sign-in page already has its default settings.".to_string(),
        (n, _) => format!("The sign-in page is back to its defaults ({n} settings reset)."),
    }];
    if picture {
        lines.push("The background picture is kept as the previous one and can be restored in the settings.".into());
    }
    lines.push("A running server shows it within 30 seconds.".into());
    for key in SETTINGS.iter().chain(&[METHODS_KEY, FORM_KEY]) {
        let name = crate::settings::env_var_name(key);
        if std::env::var_os(&name).is_some() {
            lines.push(format!("{name} is set in the environment and still applies where the server has it."));
        }
    }
    Ok(lines.join("\n"))
}

/// Resets the settings and puts the picture away; answers how many settings had a value and
/// whether there was a picture. Own text pages stay: they hold work, and no link leads to them any
/// more.
pub async fn reset(db: &sqlx::AnyPool, now: i64) -> Result<(usize, bool)> {
    let mut tx = crate::db::begin(db).await?;
    let mut reset = 0;
    for key in SETTINGS.iter().chain(&[METHODS_KEY, FORM_KEY]) {
        // The marker of a reset with the next version, as `settings::reset` leaves it.
        reset += sqlx::query(
            "UPDATE server_settings SET value = 'null', version = version + 1, updated_by = NULL, updated_at = $1 \
             WHERE key = $2 AND value <> 'null'",
        )
        .bind(now)
        .bind(*key)
        .execute(&mut *tx)
        .await?
        .rows_affected() as usize;
    }
    let had_picture = picture::current(&mut *tx).await.map_err(|e| anyhow::anyhow!(e.message))?.is_some();
    if had_picture {
        picture::retire(&mut tx).await.map_err(|e| anyhow::anyhow!(e.message))?;
    }
    crate::cluster::record(&mut tx, "", &crate::cluster::Change::Settings(None))
        .await
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    let event = crate::audit::AuditEvent {
        org_id: None,
        actor_user_id: None,
        actor_address: None,
        action: "signin_page.reset",
        resource_type: Some("settings"),
        resource_id: Some("signin-page"),
        summary: json!({ "settings": reset, "picture": had_picture }),
        at_ms: now,
    };
    crate::audit::record(&mut tx, &event).await?;
    crate::db::commit(tx).await?;
    Ok((reset, had_picture))
}
