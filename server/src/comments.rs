//! Comments on dashboards (docs/api/comments.md): the rules around them. The routes are in
//! `routes::comments`.
//!
//! Comments are read by whoever may read the dashboard, and by nobody else: they are not part of
//! the dashboard's model, so public links, snapshots, reports, exports, provisioning files and
//! the AI never meet them. A live connection hears only that a thread changed, never its text; it
//! asks for the thread, and that request is checked like any other.

use std::collections::BTreeSet;

use sqlx::AnyConnection;
use tokio::sync::broadcast;

use crate::app::AppState;
use crate::auth::ratelimit::{Capacity, InFlight, RateLimiter};
use crate::cluster::Signal;
use crate::dashboards::model::DashboardModel;
use crate::error::{ApiError, ApiResult};

pub const ENABLED: &str = "collaboration.comments_enabled";
pub const KEEP_RESOLVED_DAYS: &str = "collaboration.comments_keep_resolved_days";
pub const ORG_ENABLED: &str = "collaboration.org_comments_enabled";
/// Who may comment, next to the permission: `view` (whoever reads the dashboard) or `edit`.
pub const ORG_FROM: &str = "collaboration.comments_from";
/// What `ORG_FROM` starts with in a new organization; the ones there are keep theirs.
pub const FROM_DEFAULT: &str = "collaboration.comments_from_default";

pub const MAX_CHARS: usize = 4000;
pub const MAX_MENTIONS: usize = 20;
pub const MAX_OPEN_THREADS: i64 = 500;
pub const MAX_REPLIES: i64 = 200;
/// Comments written or changed per person and minute, and searches for someone to mention.
pub const WRITES_PER_MINUTE: u32 = 30;
pub const SEARCHES_PER_MINUTE: u32 = 60;
/// How long a search waits for the same person's one before it.
pub const SEARCH_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// A thread that changed on a dashboard.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Changed {
    pub dashboard_id: String,
    pub thread_id: String,
}

/// What the server keeps for comments, in `AppState`.
pub struct Comments {
    pub writes: RateLimiter,
    pub searches: RateLimiter,
    /// The search a person has running, by their id: one at a time.
    pub searching: InFlight,
    changes: broadcast::Sender<Option<Changed>>,
}

impl Default for Comments {
    fn default() -> Self {
        Self {
            writes: RateLimiter::new(WRITES_PER_MINUTE, 60, Capacity::SMALL),
            searches: RateLimiter::new(SEARCHES_PER_MINUTE, 60, Capacity::SMALL),
            searching: InFlight::default(),
            changes: broadcast::Sender::new(256),
        }
    }
}

impl Comments {
    /// The changed threads of every dashboard, for live connections; `None`: any may have changed.
    pub fn listen(&self) -> broadcast::Receiver<Option<Changed>> {
        self.changes.subscribe()
    }

    /// A thread changed, here or on another server.
    pub fn changed_here(&self, changed: Changed) {
        // Nobody listens: nobody has comments open.
        let _ = self.changes.send(Some(changed));
    }

    /// What other servers said was not heard for a while.
    pub fn missed(&self) {
        let _ = self.changes.send(None);
    }
}

/// Tells everyone with the dashboard's comments open that a thread changed (after the commit).
pub async fn changed(state: &AppState, dashboard_id: &str, thread_id: &str) {
    let changed = Changed { dashboard_id: dashboard_id.to_string(), thread_id: thread_id.to_string() };
    state.comments.changed_here(changed.clone());
    if let Err(e) = state.cluster.signal(&state.db, &Signal::Comments(changed)).await {
        tracing::debug!("telling the other servers about a comment: {e}");
    }
}

/// Whether comments are on for the organization: the server's switch decides first.
pub async fn enabled(state: &AppState, org_id: &str) -> ApiResult<bool> {
    let server = crate::settings::get(state, ENABLED).await?.as_bool().unwrap_or(false);
    Ok(server && crate::settings::get_org(state, org_id, ORG_ENABLED).await?.as_bool().unwrap_or(false))
}

/// Refuses while comments are off on the server or in the organization.
pub async fn check_enabled(state: &AppState, org_id: &str) -> ApiResult<()> {
    if enabled(state, org_id).await? {
        return Ok(());
    }
    Err(ApiError::new(axum::http::StatusCode::CONFLICT, "conflict", "comments are off").because("comments.off"))
}

/// Gives the new organization `org_id` the server's default of who may comment, read as `from`
/// before the transaction. `view` is what an organization has without a value of its own.
pub async fn start_org(
    conn: &mut sqlx::AnyConnection,
    org_id: &str,
    from: &serde_json::Value,
    user_id: &str,
    now_ms: i64,
) -> ApiResult<()> {
    if from.as_str() == Some("edit") {
        crate::settings::store(conn, Some(org_id), ORG_FROM, from, 0, user_id, now_ms).await?;
    }
    Ok(())
}

/// Whether the organization lets only those comment who may edit the dashboard.
pub async fn editors_only(state: &AppState, org_id: &str) -> ApiResult<bool> {
    Ok(crate::settings::get_org(state, org_id, ORG_FROM).await?.as_str() == Some("edit"))
}

/// Someone a comment mentions, as its text names them: `@[user:<id>]` or `@[team:<id>]`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Mention {
    User(String),
    Team(String),
}

/// The mentions of a text, each once, and how many characters it has for its reader: a mention
/// counts as one. Anything that only looks like a mention is ordinary text.
pub fn mentions(text: &str) -> (BTreeSet<Mention>, usize) {
    let mut found = BTreeSet::new();
    let mut chars = 0;
    let mut rest = text;
    while let Some(at) = rest.find("@[") {
        chars += rest[..at].chars().count();
        let after = &rest[at + 2..];
        let one = after.split_once(']').and_then(|(inner, tail)| {
            let (kind, id) = inner.split_once(':')?;
            let id = uuid::Uuid::try_parse(id).ok().filter(|u| u.to_string() == id)?.to_string();
            match kind {
                "user" => Some((Mention::User(id), tail)),
                "team" => Some((Mention::Team(id), tail)),
                _ => None,
            }
        });
        match one {
            Some((mention, tail)) => {
                found.insert(mention);
                chars += 1;
                rest = tail;
            }
            None => {
                chars += 2;
                rest = after;
            }
        }
    }
    (found, chars + rest.chars().count())
}

/// Keeps the titles threads show once their panel is gone: those of the version just written
/// (`routes::dashboards::forget_removed_panels`, in its transaction). A panel that is not in
/// it keeps the title it had last.
pub async fn keep_titles(conn: &mut AnyConnection, dashboard_id: &str, model: &DashboardModel) -> ApiResult<()> {
    let known: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT DISTINCT panel_id, panel_title FROM comments WHERE dashboard_id = $1 AND panel_id IS NOT NULL",
    )
    .bind(dashboard_id)
    .fetch_all(&mut *conn)
    .await?;
    for (panel_id, title) in known {
        let Some(panel) = model.panels.iter().find(|p| p.id == panel_id) else { continue };
        if title.as_deref() != Some(panel.title.as_str()) {
            sqlx::query("UPDATE comments SET panel_title = $1 WHERE dashboard_id = $2 AND panel_id = $3")
                .bind(&panel.title)
                .bind(dashboard_id)
                .bind(&panel_id)
                .execute(&mut *conn)
                .await?;
        }
    }
    Ok(())
}

/// Deletes the threads that were marked as done before `before`; answers how many.
async fn delete_resolved(db: &sqlx::AnyPool, before: i64) -> ApiResult<u64> {
    // The replies go with the comment that opened the thread.
    let done = sqlx::query("DELETE FROM comments WHERE thread_id IS NULL AND resolved_at < $1");
    Ok(done.bind(before).execute(db).await?.rows_affected())
}

/// Deletes resolved threads once the server's period has passed; without one (the default) they
/// stay. On one server of a cluster (the leader).
pub fn spawn_cleanup(state: AppState) {
    use crate::db::JobError;
    let cluster_state = state.clone();
    crate::cluster::spawn_job(
        &cluster_state,
        "comments:cleanup",
        "deleting comments that were resolved long ago",
        crate::db::Schedule::hourly(),
        move || {
            let state = state.clone();
            async move {
                let failed = |e: ApiError| {
                    if e.code == "busy" { JobError::Busy(e.message) } else { JobError::Failed(e.message) }
                };
                let days = crate::settings::get(&state, KEEP_RESOLVED_DAYS).await.map_err(failed)?;
                let days = days.as_i64().unwrap_or(0);
                if days <= 0 {
                    return Ok(());
                }
                let before = state.clock.now_ms() - days * 24 * 3_600_000;
                let deleted = delete_resolved(state.background.db(), before).await.map_err(failed)?;
                if deleted > 0 {
                    tracing::info!("deleted {deleted} comment threads {days} days after they were resolved");
                }
                Ok(())
            }
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0193a000-0000-7000-8000-000000000001";

    #[test]
    fn mentions_are_read_by_id_once_and_count_as_one_character() {
        let text = format!("Hallo @[user:{ID}], bitte mit @[team:{ID}] und @[user:{ID}]");
        let (found, chars) = mentions(&text);
        assert_eq!(found, BTreeSet::from([Mention::User(ID.into()), Mention::Team(ID.into())]));
        assert_eq!(chars, "Hallo @, bitte mit @ und @".chars().count());
    }

    #[test]
    fn what_only_looks_like_a_mention_is_text() {
        let upper = format!("@[user:{}]", ID.to_uppercase().replace('0', "A"));
        for text in ["@[", "@[user:]", "@[user:abc]", "@[role:x]", "@[user:abc", "@Jörg", &upper, "a@[b]c @["] {
            assert_eq!(mentions(text), (BTreeSet::new(), text.chars().count()), "{text}");
        }
        let nested = format!("@[@[user:{ID}]");
        assert_eq!(mentions(&nested), (BTreeSet::from([Mention::User(ID.into())]), 3));
    }

    #[tokio::test]
    async fn resolved_threads_go_with_their_replies_and_open_ones_stay() {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::db::connect(&crate::config::sqlite_url(&dir.path().join("k.db")), 2).await.unwrap();
        for sql in [
            "INSERT INTO orgs (id, name, created_at) VALUES ('o', 'O', 0)",
            "INSERT INTO dashboards (id, org_id, title, search_title, version, created_at, updated_at) \
             VALUES ('d', 'o', 'D', 'd', 1, 0, 0)",
            "INSERT INTO comments (id, org_id, dashboard_id, body, created_at, resolved_at) \
             VALUES ('old', 'o', 'd', '', 0, 10), ('new', 'o', 'd', '', 0, 90), ('open', 'o', 'd', '', 0, NULL)",
            "INSERT INTO comments (id, org_id, dashboard_id, thread_id, body, created_at) \
             VALUES ('r1', 'o', 'd', 'old', '', 0), ('r2', 'o', 'd', 'open', '', 0)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert_eq!(delete_resolved(&db, 50).await.unwrap(), 1);
        let left: Vec<(String,)> = sqlx::query_as("SELECT id FROM comments ORDER BY id").fetch_all(&db).await.unwrap();
        assert_eq!(left.iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["new", "open", "r2"]);
        db.close().await;
    }
}
