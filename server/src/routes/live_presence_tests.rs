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

/// Joins `dashboard` as `id` and answers the reason of the refusal, or "".
async fn try_join(ws: &mut Ws, id: &str, dashboard: &str) -> (String, Value) {
    say(ws, json!({ "type": "join", "id": id, "dashboardId": dashboard, "state": "watching" })).await;
    loop {
        let msg = next(ws).await;
        if msg["id"] == id && msg["type"] == "joined" {
            return (String::new(), Value::Null);
        }
        if msg["id"] == id && msg["type"] == "error" {
            return (msg["error"]["reason"].as_str().unwrap_or("").to_string(), msg["error"]["params"].clone());
        }
        assert!(msg.get("close").is_none(), "{msg}");
    }
}

#[tokio::test]
async fn a_connection_joins_a_dashboard_once_few_at_a_time_and_not_too_often() {
    let t = T::with_presence().await;
    let mut dashboards = Vec::new();
    for _ in 0..5 {
        dashboards.push(t.dashboard().await);
    }
    let mut ws = t.connect(&t.owner).await;
    assert_eq!(try_join(&mut ws, "0", &dashboards[0]).await.0, "");
    assert_eq!(try_join(&mut ws, "x", &dashboards[0]).await.0, "live.already_joined");
    for (id, dashboard) in [("1", &dashboards[1]), ("2", &dashboards[2]), ("3", &dashboards[3])] {
        assert_eq!(try_join(&mut ws, id, dashboard).await.0, "");
    }
    let refused = try_join(&mut ws, "4", &dashboards[4]).await;
    assert_eq!(refused, ("live.too_many_joined".into(), json!({ "max": "4" })));
    // Leaving makes room, but joining again and again is stopped.
    let mut joins = 4;
    let started = Instant::now();
    let refused = loop {
        say(&mut ws, json!({ "type": "unsubscribe", "id": "3" })).await;
        let answer = try_join(&mut ws, "3", &dashboards[3]).await;
        if !answer.0.is_empty() {
            break answer;
        }
        joins += 1;
        assert!(joins <= 5 + started.elapsed().as_secs() + 1, "{joins} joins");
    };
    assert_eq!(refused, ("live.joins_too_fast".into(), json!({ "seconds": "1" })));
    tokio::time::sleep(Duration::from_millis(1_100)).await;
    assert_eq!(try_join(&mut ws, "3", &dashboards[3]).await.0, "", "after the wait");
    t.finish().await;
}

#[tokio::test]
async fn others_hear_from_a_window_at_most_once_a_second() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let editor = t.session(Some("editor")).await;
    let mut a = t.joined(&t.owner, &dashboard, "watching").await;
    let mut b = t.joined(&editor, &dashboard, "watching").await;
    until(&mut a, &["Jörg", "editor"]).await;
    // Twenty changes within a second.
    for i in 0..20 {
        say(&mut b, json!({ "type": "doing", "id": "d", "state": "watching", "idle": i % 2 == 0 })).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let mut heard = 0;
    while let Ok(Some(Ok(msg))) = tokio::time::timeout(Duration::from_millis(300), a.next()).await {
        heard += usize::from(msg.is_text());
    }
    assert!((1..=2).contains(&heard), "{heard} messages");
    // Leaving and joining again is no way around it.
    let started = Instant::now();
    say(&mut b, json!({ "type": "unsubscribe", "id": "d" })).await;
    say(&mut b, join(&dashboard, "watching")).await;
    say(&mut b, json!({ "type": "doing", "id": "d", "state": "editing" })).await;
    while next_of(&mut a, "presence").await["people"][1]["state"] != "editing" {}
    assert!(started.elapsed() >= Duration::from_secs(1), "{:?}", started.elapsed());
    t.finish().await;
}

/// The regular check runs once an hour here.
#[tokio::test]
async fn switching_presence_off_ends_it_at_once() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let mut ws = t.connect(&t.owner).await;
    let org = format!("/orgs/{}/settings/collaboration.org_presence_enabled", t.org);
    for (i, path) in [org.as_str(), "/admin/settings/collaboration.presence_enabled"].into_iter().enumerate() {
        assert_eq!(try_join(&mut ws, "d", &dashboard).await.0, "", "{path}");
        t.setting(path, json!(false), i as i64).await;
        assert_eq!(next_of(&mut ws, "error").await["error"]["reason"], "live.presence_off", "{path}");
        t.setting(path, json!(true), i as i64 + 1).await;
    }
    // Several settings saved together.
    assert_eq!(try_join(&mut ws, "d", &dashboard).await.0, "");
    let changes = json!({ "changes": [
        { "key": "collaboration.presence_enabled", "value": false, "version": 3 },
        { "key": "collaboration.presence_idle_minutes", "value": 9, "version": 0 }
    ] });
    let (status, body) = t.send(Method::POST, "/api/admin/settings/batch", Some(changes), Some(&t.owner)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(next_of(&mut ws, "error").await["error"]["reason"], "live.presence_off");
    t.finish().await;
}

/// The regular check runs once an hour here, so only the end of the session itself is noticed.
#[tokio::test]
async fn a_new_password_and_an_admin_close_the_other_windows_at_once() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let elsewhere = t.session(None).await;
    let mut other = t.joined(&elsewhere, &dashboard, "watching").await;
    let mut own = t.joined(&t.owner, &dashboard, "watching").await;
    let body = json!({ "current": PASSWORD, "new": "Ein neues langes Passwort" });
    let (status, body) = t.send(Method::POST, "/api/me/password", Some(body), Some(&t.owner)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let ended = json!({ "close": 4001, "reason": "live.unauthenticated" });
    assert_eq!(next_of(&mut other, "close").await, ended);
    assert_eq!(try_join(&mut own, "x", &dashboard).await.0, "live.already_joined", "the own window stays");
    let viewer = t.session(Some("viewer")).await;
    let mut ws = t.joined(&viewer, &dashboard, "watching").await;
    let sessions = format!("/api/admin/users/{}/sessions", t.id(&viewer).await);
    let (status, body) = t.send(Method::DELETE, &sessions, None, Some(&t.owner)).await;
    assert!(status.is_success(), "{status} {body}");
    assert_eq!(next_of(&mut ws, "close").await, ended);
    t.finish().await;
}

/// Many changes at once ask for many checks: while the database does not answer they may not use
/// up the failures that only the regular check counts.
#[tokio::test]
async fn failed_checks_out_of_turn_end_nothing() {
    let t = T::with_presence().await;
    let dashboard = t.dashboard().await;
    let mut ws = t.joined(&t.owner, &dashboard, "watching").await;
    next_of(&mut ws, "presence").await;
    for table in ["profile_details", "org_members"] {
        let rename = async |from: &str, to: &str| {
            let sql = format!("ALTER TABLE {from} RENAME TO {to}");
            sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&t.state.db).await.unwrap();
        };
        rename(table, "beiseite").await;
        for _ in 0..5 {
            t.state.live.wake_org(None);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        rename("beiseite", table).await;
        assert_eq!(try_join(&mut ws, "x", &dashboard).await.0, "live.already_joined", "{table}: still there");
    }
    t.finish().await;
}

#[tokio::test]
async fn the_server_holds_as_many_connections_as_its_setting_says() {
    let t = T::with_presence().await;
    t.setting("/admin/settings/collaboration.live_connections", json!(10), 0).await;
    let viewer = t.session(Some("viewer")).await;
    let mut open = Vec::new();
    for i in 0..10 {
        open.push(t.connect(if i < 8 { &t.owner } else { &viewer }).await);
    }
    let live = t.state.live.clone();
    wait_until("all are admitted", || live.connections() == 10).await;
    // The person's own limit first, then the server's.
    for (cookie, reason, max) in [(&t.owner, "live.too_many", "8"), (&viewer, "live.server_busy", "10")] {
        let mut ws = t.connect(cookie).await;
        let error = next_of(&mut ws, "closing").await["error"].clone();
        assert_eq!((&error["reason"], &error["params"]["max"]), (&json!(reason), &json!(max)));
        assert_eq!(next_of(&mut ws, "close").await["close"], 4029);
    }
    drop(open);
    t.finish().await;
}

/// A single server shares its presence with nobody, so it may keep nothing to share.
#[tokio::test]
async fn a_single_server_keeps_no_changes_for_others() {
    let t = T::with_presence().await;
    crate::cluster::start(&t.state).await.unwrap();
    let entry = crate::presence::Entry {
        user_id: "u".into(),
        name: "U".into(),
        hidden: false,
        state: crate::shapes::PresenceState::Watching,
        since: 1,
        arrived: 1,
        idle_since: None,
        panel_id: None,
        phone: false,
    };
    for i in 0..500 {
        drop(t.state.presence.join(&format!("d{i}"), &crate::presence::Admission::for_tests(), entry.clone()));
    }
    assert_eq!(t.state.presence.pending(), 0);
    t.finish().await;
}

/// Asks for the comments of `dashboard` as `id` and answers the reason of the refusal, or "".
async fn try_comments(ws: &mut Ws, id: &str, dashboard: &str) -> String {
    say(ws, json!({ "type": "comments", "id": id, "dashboardId": dashboard })).await;
    loop {
        let msg = next(ws).await;
        if msg["id"] == id && msg["type"] == "comments" {
            return String::new();
        }
        if msg["id"] == id && msg["type"] == "error" {
            return msg["error"]["reason"].as_str().unwrap_or("").to_string();
        }
        assert!(msg.get("close").is_none(), "{msg}");
    }
}

/// The limits of joining hold for comments too, counted on their own; the regular check runs once
/// an hour here.
#[tokio::test]
async fn comments_are_followed_within_limits_and_end_with_the_switch() {
    let t = T::with_presence().await;
    t.setting("/admin/settings/collaboration.comments_enabled", json!(true), 0).await;
    let mut dashboards = Vec::new();
    for _ in 0..5 {
        dashboards.push(t.dashboard().await);
    }
    let mut ws = t.joined(&t.owner, &dashboards[0], "watching").await;
    assert_eq!(try_comments(&mut ws, "0", &dashboards[0]).await, "");
    assert_eq!(try_comments(&mut ws, "x", &dashboards[0]).await, "live.already_joined");
    for (id, dashboard) in [("1", &dashboards[1]), ("2", &dashboards[2]), ("3", &dashboards[3])] {
        assert_eq!(try_comments(&mut ws, id, dashboard).await, "");
    }
    assert_eq!(try_comments(&mut ws, "4", &dashboards[4]).await, "live.too_many_joined");
    let mut refused = String::new();
    for _ in 0..50 {
        say(&mut ws, json!({ "type": "unsubscribe", "id": "3" })).await;
        refused = try_comments(&mut ws, "3", &dashboards[3]).await;
        if !refused.is_empty() {
            break;
        }
    }
    assert_eq!(refused, "live.joins_too_fast");
    // Checks out of turn that fail end nothing.
    let rename = async |from: &str, to: &str| {
        let sql = format!("ALTER TABLE {from} RENAME TO {to}");
        sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&t.state.db).await.unwrap();
    };
    rename("dashboards", "beiseite").await;
    for _ in 0..5 {
        t.state.live.wake_org(None);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    rename("beiseite", "dashboards").await;
    assert_eq!(try_comments(&mut ws, "x", &dashboards[0]).await, "live.already_joined", "still there");
    t.setting("/admin/settings/collaboration.comments_enabled", json!(false), 1).await;
    let mut ended = std::collections::BTreeSet::new();
    while ended.len() < 3 {
        let e = next_of(&mut ws, "error").await;
        assert_eq!(e["error"]["reason"], "comments.off", "{e}");
        ended.insert(e["id"].as_str().unwrap().to_string());
    }
    assert_eq!(ended, ["0", "1", "2"].map(String::from).into());
    t.finish().await;
}
