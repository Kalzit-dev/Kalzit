//! Presence on dashboards (docs/api/live.md, "Presence"): who is told about whom, and that a
//! lost right, a session's end and the switches count at once.

use super::*;

impl T {
    /// Presence is on, and only an event makes a connection check its access again.
    async fn with_presence() -> T {
        let t = T::new().await;
        t.setting("/admin/settings/collaboration.presence_enabled", json!(true), 0).await;
        *t.state.live.limits.write().unwrap() = Limits { recheck: Duration::from_secs(3600), ..quick() };
        t
    }

    /// Sets a setting that was changed `version` times before.
    async fn setting(&self, path: &str, value: Value, version: i64) {
        let body = json!({ "value": value, "version": version });
        let (status, body) = self.send(Method::PATCH, &format!("/api{path}"), Some(body), Some(&self.owner)).await;
        assert!(status.is_success(), "{path}: {status} {body}");
    }

    /// A dashboard with the panel `p1`.
    async fn dashboard(&self) -> String {
        let model = json!({
            "schemaVersion": 1, "title": "Leitstand", "timeRange": { "from": "now-6h", "to": "now" },
            "panels": [{
                "id": "p1", "type": "text", "title": "Notiz", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                "targets": [], "transformations": [], "options": {}, "fieldConfig": {}
            }]
        });
        self.post("/dashboards", json!({ "model": model })).await["id"].as_str().unwrap().to_string()
    }

    async fn show_me(&self, cookie: &str, shown: bool) {
        let (status, me) =
            self.send(Method::PATCH, "/api/me", Some(json!({ "showPresence": shown })), Some(cookie)).await;
        assert_eq!((status, &me["showPresence"]), (StatusCode::OK, &json!(shown)), "{me}");
    }

    /// The account of a session.
    async fn id(&self, cookie: &str) -> String {
        let (_, me) = self.send(Method::GET, "/api/me", None, Some(cookie)).await;
        me["id"].as_str().unwrap().to_string()
    }

    async fn joined(&self, cookie: &str, dashboard: &str, state: &str) -> Ws {
        let mut ws = self.connect(cookie).await;
        say(&mut ws, join(dashboard, state)).await;
        assert_eq!(next_of(&mut ws, "joined").await, json!({ "type": "joined", "id": "d", "idleAfterMs": 300_000 }));
        ws
    }
}

fn join(dashboard: &str, state: &str) -> Value {
    json!({ "type": "join", "id": "d", "dashboardId": dashboard, "state": state })
}

/// The names: the reader's own first, the others by name. The clock stands still here, so those
/// who arrived "at once" come in any order; the order is tested in `crate::presence`.
fn names(presence: &Value) -> Vec<&str> {
    own_first(presence["people"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect())
}

fn own_first(mut names: Vec<&str>) -> Vec<&str> {
    if let Some((_, others)) = names.split_first_mut() {
        others.sort_unstable();
    }
    names
}

/// The `presence` message that names exactly `expected`, skipping earlier ones.
async fn until(ws: &mut Ws, expected: &[&str]) -> Value {
    loop {
        let msg = next_of(ws, "presence").await;
        if names(&msg) == own_first(expected.to_vec()) {
            assert_eq!(msg["total"], expected.len());
            return msg;
        }
    }
}

#[tokio::test]
async fn people_on_a_dashboard_see_each_other_come_edit_and_leave() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let (viewer, editor) = (t.session(Some("viewer")).await, t.session(Some("editor")).await);
    let mut a = t.joined(&viewer, &dashboard, "watching").await;
    until(&mut a, &["viewer"]).await;
    let mut b = t.joined(&editor, &dashboard, "watching").await;
    let both = until(&mut a, &["viewer", "editor"]).await;
    assert_eq!(
        both["people"][1],
        json!({ "id": t.id(&editor).await, "name": "editor", "state": "watching", "since": NOW, "phone": false })
    );
    until(&mut b, &["editor", "viewer"]).await;
    // The editor works on a panel that is not saved yet, then on a saved one: a viewer learns
    // only of the second.
    say(&mut b, json!({ "type": "doing", "id": "d", "state": "editing", "panelId": "neu" })).await;
    let edits = loop {
        let msg = until(&mut a, &["viewer", "editor"]).await;
        if msg["people"][1]["state"] == "editing" {
            break msg;
        }
    };
    assert!(edits["people"][1].get("panelId").is_none(), "{edits}");
    say(&mut b, json!({ "type": "doing", "id": "d", "state": "editing", "panelId": "p1", "idle": true })).await;
    let edits = until(&mut a, &["viewer", "editor"]).await;
    assert_eq!((&edits["people"][1]["panelId"], &edits["people"][1]["idleSince"]), (&json!("p1"), &json!(NOW)));
    // Who may not change the dashboard is not shown as editing it, whatever they say.
    say(&mut a, json!({ "type": "doing", "id": "d", "state": "editing", "idle": true })).await;
    let seen = loop {
        let msg = until(&mut b, &["editor", "viewer"]).await;
        if msg["people"][1].get("idleSince").is_some() {
            break msg;
        }
    };
    assert_eq!(seen["people"][1]["state"], "watching");
    say(&mut b, json!({ "type": "unsubscribe", "id": "d" })).await;
    until(&mut a, &["viewer"]).await;
    // Closing the window leaves too.
    let c = t.joined(&editor, &dashboard, "watching").await;
    until(&mut a, &["viewer", "editor"]).await;
    drop(c);
    until(&mut a, &["viewer"]).await;
    // Nothing of it was written down.
    let (rows,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM presence").fetch_one(&t.state.db).await.unwrap();
    let (audited,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM audit_events WHERE action LIKE '%presence%'")
        .fetch_one(&t.state.db)
        .await
        .unwrap();
    assert_eq!((rows, audited), (0, 0));
    t.finish().await;
}

#[tokio::test]
async fn whoever_is_not_shown_meets_only_people_who_edit_with_them() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let (viewer, editor) = (t.session(Some("viewer")).await, t.session(Some("editor")).await);
    t.show_me(&editor, false).await;
    let mut a = t.joined(&viewer, &dashboard, "watching").await;
    let mut o = t.joined(&t.owner, &dashboard, "editing").await;
    until(&mut a, &["viewer", "Jörg"]).await;
    until(&mut o, &["Jörg", "viewer"]).await;
    let mut h = t.joined(&editor, &dashboard, "watching").await;
    let alone = until(&mut h, &["editor"]).await;
    assert_eq!(alone["hidden"], true);
    say(&mut h, json!({ "type": "doing", "id": "d", "state": "editing" })).await;
    until(&mut o, &["Jörg", "editor", "viewer"]).await;
    until(&mut h, &["editor", "Jörg"]).await;
    // Shown again: everyone sees them at once. The viewer heard nothing of them before.
    t.show_me(&editor, true).await;
    let msg = next_of(&mut a, "presence").await;
    assert_eq!(names(&msg), ["viewer", "Jörg", "editor"], "{msg}");
    until(&mut h, &["editor", "Jörg", "viewer"]).await;
    t.finish().await;
}

#[tokio::test]
async fn presence_needs_the_switches_and_the_right_to_read() {
    let t = T::new().await;
    let dashboard = t.dashboard().await;
    let refused = async |cookie: &str, dashboard: &str| {
        let mut ws = t.connect(cookie).await;
        say(&mut ws, join(dashboard, "watching")).await;
        let e = next_of(&mut ws, "error").await;
        assert_eq!(e["id"], "d");
        (e["error"]["code"].as_str().unwrap().to_string(), e["error"]["reason"].as_str().unwrap_or("").to_string())
    };
    let off = ("conflict".to_string(), "live.presence_off".to_string());
    assert_eq!(refused(&t.owner, &dashboard).await, off, "off by default");
    t.setting("/admin/settings/collaboration.presence_enabled", json!(true), 0).await;
    let org = format!("/orgs/{}/settings/collaboration.org_presence_enabled", t.org);
    t.setting(&org, json!(false), 0).await;
    assert_eq!(refused(&t.owner, &dashboard).await, off, "off for the organization");
    t.setting(&org, json!(true), 1).await;
    assert_eq!(refused(&t.owner, "gibt-es-nicht").await.0, "not_found");
    sqlx::query("UPDATE dashboards SET deleted_at = 1").execute(&t.state.db).await.unwrap();
    assert_eq!(refused(&t.owner, &dashboard).await.0, "not_found", "in the trash");
    t.finish().await;
}

/// The regular check runs once an hour here, so only the change itself can end it.
#[tokio::test]
async fn a_lost_right_or_session_ends_presence_at_once() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let (viewer, editor) = (t.session(Some("viewer")).await, t.session(Some("editor")).await);
    let mut o = t.joined(&t.owner, &dashboard, "watching").await;
    let mut a = t.joined(&viewer, &dashboard, "watching").await;
    let mut b = t.joined(&editor, &dashboard, "watching").await;
    until(&mut o, &["Jörg", "editor", "viewer"]).await;
    let member = format!("/api/orgs/{}/members/{}", t.org, t.id(&viewer).await);
    let (status, body) = t.send(Method::DELETE, &member, None, Some(&t.owner)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    assert_eq!(next_of(&mut a, "close").await, json!({ "close": 4003, "reason": "live.forbidden" }));
    until(&mut o, &["Jörg", "editor"]).await;
    let (status, _) = t.send(Method::POST, "/api/auth/logout", None, Some(&editor)).await;
    assert!(status.is_success(), "{status}");
    assert_eq!(next_of(&mut b, "close").await, json!({ "close": 4001, "reason": "live.unauthenticated" }));
    until(&mut o, &["Jörg"]).await;
    t.finish().await;
}

/// A window that only shows presence keeps its connection, and counts among a person's.
#[tokio::test]
async fn presence_counts_as_a_subscription() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    *t.state.live.limits.write().unwrap() = Limits {
        idle: Duration::from_millis(300),
        subscriptions_per_connection: 1,
        connections_per_user: 1,
        recheck: Duration::from_secs(3600),
        ..quick()
    };
    let mut ws = t.joined(&t.owner, &dashboard, "watching").await;
    say(&mut ws, json!({ "type": "join", "id": "e", "dashboardId": dashboard, "state": "watching" })).await;
    assert_eq!(next_of(&mut ws, "error").await["error"]["reason"], "live.too_many_subscriptions");
    say(&mut ws, join(&dashboard, "watching")).await;
    assert_eq!(next_of(&mut ws, "error").await["error"]["reason"], "live.duplicate_id");
    let mut other = t.connect(&t.owner).await;
    assert_eq!(next_of(&mut other, "close").await["close"], 4029);
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert_eq!(t.state.live.connections(), 1, "not closed as unused");
    say(&mut ws, json!({ "type": "unsubscribe", "id": "d" })).await;
    assert_eq!(next_of(&mut ws, "close").await["close"], 4008);
    t.finish().await;
}

/// A live connection hears that a thread changed, never what it says, and no more once the right
/// to read is gone.
#[tokio::test]
async fn comments_are_announced_without_their_text() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let viewer = t.session(Some("viewer")).await;
    let mut ws = t.connect(&viewer).await;
    let wanted = json!({ "type": "comments", "id": "c", "dashboardId": dashboard });
    say(&mut ws, wanted.clone()).await;
    assert_eq!(next_of(&mut ws, "error").await["error"]["reason"], "comments.off");
    t.setting("/admin/settings/collaboration.comments_enabled", json!(true), 0).await;
    say(&mut ws, wanted).await;
    assert_eq!(next_of(&mut ws, "comments").await, json!({ "type": "comments", "id": "c" }));
    let path = format!("/dashboards/{dashboard}/comments");
    let made = t.post(&path, json!({ "text": "Geheimes" })).await;
    let heard = next(&mut ws).await;
    assert_eq!(heard, json!({ "type": "comments", "id": "c", "threadId": made["thread"]["id"] }));
    let member = format!("/api/orgs/{}/members/{}", t.org, t.id(&viewer).await);
    assert_eq!(t.send(Method::DELETE, &member, None, Some(&t.owner)).await.0, StatusCode::NO_CONTENT);
    assert_eq!(next_of(&mut ws, "close").await["close"], 4003);
    t.finish().await;
}
