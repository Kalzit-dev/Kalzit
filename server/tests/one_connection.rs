//! Requests use one database connection at a time: on a pool of a single connection every one of
//! them still gets its answer, also when the settings kept in memory run out in the middle of it
//! (`Hurried`). Many suites run on such a pool (`common::one_connection`: sign-in, SCIM,
//! provisioning, sharing, alert deliveries and more); this one asks the other requests that read
//! settings or rights next to a transaction.
//!
//! SQLite in the data directory, or PostgreSQL where `KALZIT_TEST_POSTGRES_URL` is set.

use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};

use axum::Router;
use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{Method, Request, StatusCode, header};
use http_body_util::BodyExt;
use kalzit::app::{AppState, router};
use kalzit::clock::Clock;
use kalzit::config::Config;
use kalzit::dashboards::model::SCHEMA_VERSION;
use serde_json::{Value, json};
use tower::ServiceExt;

mod common;

const SETUP_CODE: &str = "test-setup-code-0123456789";
const PASSWORD: &str = "Grün und sicher 2026";

/// A clock that moves on by a minute whenever it is read, so settings read a moment ago are too old
/// (they are kept for half a minute) and every use of them asks the database.
struct Hurried(AtomicI64);

impl Clock for Hurried {
    fn now_ms(&self) -> i64 {
        self.0.fetch_add(60_000, Ordering::SeqCst)
    }

    fn monotonic_ms(&self) -> i64 {
        self.now_ms()
    }
}

struct TestApp {
    app: Router,
    state: AppState,
    dir: Arc<tempfile::TempDir>,
    schema: Option<common::PgSchema>,
    /// The first account: owner of the organization and server admin.
    cookie: String,
    org: String,
    /// Requests that got no proper answer.
    failed: Vec<String>,
}

impl TestApp {
    /// An app on a pool of `connections`, with its first account and organization.
    async fn new(connections: u32) -> TestApp {
        let dir = common::private_tempdir();
        let mut config = Config::default();
        config.sessions.idle_timeout_hours = 0;
        config.server.public_url = Some("http://kalzit.test".into());
        config.paths.data_dir = dir.path().to_path_buf();
        let schema = common::database().await;
        config.database.url = schema.as_ref().map(|s| s.url.clone());
        let pool = kalzit::db::connect(&config.database_url(), connections).await.unwrap();
        let clock = Arc::new(Hurried(AtomicI64::new(1_800_000_000_000)));
        let state = AppState::new(config, pool, clock, Some(SETUP_CODE.into())).await.unwrap();
        let peer: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let app = router(state.clone()).layer(MockConnectInfo(peer));
        let mut t = TestApp {
            app,
            state,
            dir: Arc::new(dir),
            schema,
            cookie: String::new(),
            org: String::new(),
            failed: Vec::new(),
        };
        let body = json!({ "token": SETUP_CODE, "orgName": "Müller & Söhne", "name": "Jörg Müller",
                           "email": "joerg@example.de", "password": PASSWORD });
        let (_, cookie, r) = t.send(Method::POST, "/api/setup", Some(body)).await;
        t.cookie = cookie;
        t.org = r["orgs"][0]["id"].as_str().unwrap().into();
        t
    }

    async fn send(&self, method: Method, path: &str, body: Option<Value>) -> (StatusCode, String, Value) {
        let req = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "kalzit.test")
            .header(header::COOKIE, &self.cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.map_or_else(Body::empty, |b| Body::from(b.to_string())))
            .unwrap();
        let res = self.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let cookie = res.headers().get(header::SET_COOKIE).and_then(|c| c.to_str().ok()?.split(';').next());
        let cookie = cookie.unwrap_or_default().to_string();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, cookie, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    /// Asks and answers the body; anything but a success is noted and the test goes on, so one run
    /// names every request that fails. `~` stands for the organization.
    async fn ask(&mut self, method: Method, path: &str, body: Value) -> Value {
        let url = format!("/api{}", path.replace('~', &format!("/orgs/{}", self.org)));
        let (status, _, answer) = self.send(method.clone(), &url, (!body.is_null()).then_some(body)).await;
        if !status.is_success() {
            self.failed.push(format!("{method} {path}: {status} {answer}"));
        }
        answer
    }

    /// `ask` for something new; answers its id.
    async fn add(&mut self, path: &str, body: Value) -> String {
        self.ask(Method::POST, path, body).await["id"].as_str().unwrap_or("missing").to_string()
    }

    /// Stores a row as the server would, where making one takes a mail or a sign-in provider.
    async fn insert(&self, table: &str, row: Value) {
        let row = row.as_object().unwrap();
        let columns: Vec<&str> = row.keys().map(String::as_str).collect();
        let marks: Vec<String> = (1..=columns.len()).map(|i| format!("${i}")).collect();
        let sql = format!("INSERT INTO {table} ({}) VALUES ({})", columns.join(", "), marks.join(", "));
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
        for value in row.values() {
            query = match value.as_i64() {
                Some(number) => query.bind(number),
                None => query.bind(value.as_str().unwrap().to_string()),
            };
        }
        query.execute(&self.state.db).await.unwrap();
    }

    async fn finish(mut self) {
        let failed = std::mem::take(&mut self.failed);
        let finish = common::Finish::new(self.state.clone(), self.dir.clone()).with_schema(self.schema.take());
        drop(self);
        finish.finish().await;
        assert!(failed.is_empty(), "{} requests failed:\n{}", failed.len(), failed.join("\n"));
    }
}

fn dashboard(title: &str, folder: Value) -> Value {
    json!({ "folderId": folder, "model": { "schemaVersion": SCHEMA_VERSION, "title": title,
            "timeRange": { "from": "now-6h", "to": "now" }, "panels": [] } })
}

#[tokio::test]
async fn content_gets_by_with_one_connection() {
    let mut t = TestApp::new(1).await;
    let id = t.add("~/dashboards", dashboard("Umsatz", Value::Null)).await;
    t.ask(Method::DELETE, &format!("~/dashboards/{id}"), Value::Null).await;
    t.ask(Method::POST, &format!("~/dashboards/{id}/restore"), Value::Null).await;

    let folder = t.add("~/folders", json!({ "name": "Vertrieb" })).await;
    t.add("~/dashboards", dashboard("Kunden", json!(folder))).await;
    t.ask(Method::DELETE, &format!("~/folders/{folder}"), Value::Null).await;
    t.ask(Method::POST, &format!("~/folders/{folder}/restore"), Value::Null).await;

    let source = json!({ "name": "Zeitreihen", "kind": "prometheus", "settings": { "url": "http://127.0.0.1:9" } });
    let source = t.add("~/datasources", source).await;
    let sample = t.ask(Method::POST, "~/datasources/sample", json!({ "name": "Beispieldaten" })).await;
    let sample = sample["id"].as_str().unwrap_or("missing").to_string();
    t.ask(Method::DELETE, &format!("~/datasources/{source}"), Value::Null).await;
    t.ask(Method::POST, &format!("~/datasources/{source}/restore"), Value::Null).await;
    for action in ["delete", "restore"] {
        t.ask(Method::POST, "~/datasources/bulk", json!({ "action": action, "ids": [source, sample] })).await;
    }
    let graph = json!({ "name": "Kunden", "kind": "neo4j", "settings": { "host": "127.0.0.1", "port": 9 },
                        "secrets": { "password": "geheim" } });
    let graph = t.add("~/datasources", graph).await;
    let exploration = json!({ "folderId": null, "model": {
        "schemaVersion": 1, "title": "Kunden",
        "targets": [{ "refId": "A", "datasourceId": graph, "query": { "cypher": "MATCH (k) RETURN k" } }],
        "visualization": { "type": "network", "options": {} },
        "exploration": { "datasourceId": graph, "keys": { "Kunde": null }, "steps": [],
                         "view": { "positions": [], "pinned": [] },
                         "nodes": [{ "id": "4:a:1", "label": "Kunde", "caption": "Anna Weber" }] }
    } });
    let id = t.add("~/analyses", exploration).await;
    t.ask(Method::DELETE, &format!("~/analyses/{id}"), Value::Null).await;
    t.ask(Method::POST, &format!("~/analyses/{id}/restore"), Value::Null).await;

    t.ask(Method::DELETE, "/admin/query-cache", Value::Null).await;
    let direct = json!({ "name": "Standard", "mode": "direct" });
    t.ask(Method::PUT, "/admin/network/profiles/standard", direct).await;
    t.finish().await;
}

#[tokio::test]
async fn people_and_limits_get_by_with_one_connection() {
    let mut t = TestApp::new(1).await;
    let admin_quotas = format!("/admin/orgs/{}/quotas", t.org);
    for (path, max) in [(admin_quotas.as_str(), 20), ("~/quotas", 10)] {
        t.ask(Method::GET, path, Value::Null).await;
        t.ask(Method::PUT, path, json!({ "quotas": [{ "kind": "members", "max": max }] })).await;
    }
    let person = json!({ "name": "Ada", "email": "ada@example.de", "password": PASSWORD });
    let person = t.add("/admin/users", person).await;
    t.ask(Method::POST, "~/members", json!({ "email": "ada@example.de", "role": "editor" })).await;
    t.ask(Method::PATCH, &format!("~/members/{person}"), json!({ "role": "viewer" })).await;
    t.ask(Method::GET, &format!("/admin/users/{person}/deletion"), Value::Null).await;
    t.ask(Method::PATCH, &format!("/admin/users/{person}"), json!({ "disabled": true })).await;

    let account = t.add("~/service-accounts", json!({ "name": "bot", "role": "viewer" })).await;
    t.ask(Method::POST, &format!("~/service-accounts/{account}/tokens"), json!({ "name": "ci" })).await;

    let unmapped = json!({ "rule": "default", "defaultOrgId": t.org, "defaultRole": "viewer" });
    t.ask(Method::PUT, "/admin/sign-in/unmapped", unmapped).await;
    let local = json!({ "localPassword": "on", "passwordForm": "collapsed" });
    t.ask(Method::PUT, "/admin/sign-in/local", local).await;
    t.finish().await;
}

#[tokio::test]
async fn joining_gets_by_with_one_connection() {
    let mut t = TestApp::new(1).await;
    let password = "Lang und sicher 2026";
    // By invitation, with the link an admin copies.
    let invited = json!({ "emails": ["nora@example.de"], "role": "viewer" });
    let invited = t.ask(Method::POST, "~/invitations", invited).await;
    let id = invited["items"][0]["invitation"]["id"].as_str().unwrap_or("missing").to_string();
    let link = t.ask(Method::GET, &format!("~/invitations/{id}/link"), Value::Null).await;
    let text = link.to_string();
    let token = text.split('#').nth(1).and_then(|rest| rest.get(..43));
    let token = token.unwrap_or_else(|| panic!("no token in the link: {link}"));
    let owner = std::mem::take(&mut t.cookie);
    let accept = json!({ "token": token, "name": "Nora", "password": password });
    t.ask(Method::POST, "/auth/invitation/accept", accept).await;

    // By registering, with and without an admin's approval.
    for (key, value) in [
        ("registration.enabled", json!(true)),
        ("registration.allowed_domains", json!(["example.de"])),
        ("registration.default_org", json!(t.org)),
        ("registration.require_approval", json!(false)),
        (
            "mail.smtp",
            json!({ "host": "127.0.0.1", "port": 9, "security": "none", "fromAddress": "kalzit@example.de" }),
        ),
    ] {
        let row = json!({ "key": key, "value": value.to_string(), "version": 1, "updated_at": 0 });
        t.insert("server_settings", row).await;
    }
    let token = kalzit::mail::links::new_token();
    for (id, status, hash) in [
        ("reg-1", "unconfirmed", kalzit::mail::links::hash(&token)),
        ("reg-2", "pending", kalzit::mail::links::hash("another")),
    ] {
        let email = format!("{id}@example.de");
        let row = json!({ "id": id, "email": email, "email_key": email, "name": "Neu", "password_hash": "x",
                          "token_hash": hash, "status": status, "client_address": "10.0.0.1", "created_at": 0,
                          "expires_at": i64::MAX });
        t.insert("registrations", row).await;
    }
    let confirm = json!({ "token": token, "name": "Neu", "password": password });
    t.ask(Method::POST, "/auth/registration/confirm", confirm).await;
    t.cookie = owner;
    t.ask(Method::POST, "/admin/registrations/reg-2/approve", json!({})).await;

    // Back in after an admin's removal, which holds against the groups of a provider.
    let person = json!({ "name": "Ada", "email": "ada@example.de", "password": PASSWORD });
    let person = t.add("/admin/users", person).await;
    let hold = json!({ "user_id": person, "org_id": t.org, "team_id": "", "kind": "removed", "group_key": "gruppe",
                       "group_role": "viewer", "created_at": 0 });
    t.insert("membership_holds", hold).await;
    t.ask(Method::POST, &format!("~/members-removed/{person}"), json!({})).await;
    t.finish().await;
}

/// The place left under a quota goes to one of two requests at the same time: the count is taken
/// inside the transaction, only the limits are read before it.
#[tokio::test]
async fn requests_at_the_same_time_do_not_pass_a_quota_together() {
    let mut t = TestApp::new(4).await;
    t.ask(Method::PUT, "~/quotas", json!({ "quotas": [{ "kind": "dashboards", "max": 1 }] })).await;
    let path = format!("/api/orgs/{}/dashboards", t.org);
    let mut asked = Vec::new();
    for title in ["Eins", "Zwei", "Drei", "Vier"] {
        asked.push(t.send(Method::POST, &path, Some(dashboard(title, Value::Null))));
    }
    let answers = futures_util::future::join_all(asked).await;
    let made = answers.iter().filter(|(status, _, _)| *status == StatusCode::CREATED).count();
    let full = answers.iter().filter(|(_, _, body)| body["error"]["reason"] == "orgs.quota_full").count();
    assert_eq!((made, full), (1, 3), "{answers:?}");
    t.finish().await;
}
