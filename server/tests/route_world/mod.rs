//! Two organizations with one of everything in them, for the tests that ask every API route
//! (`access_matrix`): `World::new` makes the server, the people who ask and, with the same
//! code in both organizations, whatever a route's path or body can name. What a request changed is
//! put back from a copy of the database, so every request finds the same world.

#![allow(dead_code)]

use std::collections::BTreeMap;
use std::io::{Cursor, Write};
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use axum::Router;
use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use base64::Engine;
use ed25519_dalek::{Signer as _, SigningKey};
use http_body_util::BodyExt;
use kalzit::app::{AppState, router};
use kalzit::auth::totp;
use kalzit::authz::{BuiltinRole, Permission};
use kalzit::clock::{Clock, ManualClock};
use kalzit::config::Config;
use kalzit::dashboards::model::SCHEMA_VERSION;
use kalzit::graph_hold::{Held, HoldLimits, Origin, Owner};
use kalzit::shapes::GraphSet;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::Connection;
use sqlx::sqlite::{SqliteConnectOptions, SqliteConnection};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tower::ServiceExt;

use crate::common;
use crate::matrix::{Caller, Row};

const SETUP_CODE: &str = "test-setup-code-0123456789";
/// Everyone's.
const PASSWORD: &str = "Grün und sicher 2026";
const T0: i64 = 1_800_000_000_000;
const MINUTE: i64 = 60_000;
const DAY: i64 = 86_400_000;
const APP: &str = "dev.example.board";
const PAGE: &str = "window.parent.postMessage({ kalzit: \"app\", api: 1, type: \"ready\" }, \"*\");\n";

/// An id nothing has.
pub const UNKNOWN: &str = "01900000-0000-7000-8000-000000000000";

/// Words that stand in what only some may see. Each is part of the names, hosts or texts of the
/// world, so an answer that holds one shows what it gave away.
pub mod word {
    /// In every name of the other organization.
    pub const FOREIGN: &str = "Fremdkram";
    /// In every name inside the folder only owners and admins reach.
    pub const RESTRICTED: &str = "Verschlusssache";
    /// In the settings of the data sources: a path or host.
    pub const HOST: &str = "quellpfad";
    /// In the names of the data sources.
    pub const SOURCE: &str = "quellname";
    /// In the result of a query typed by the caller (`/query` in the matrix).
    pub const FREE: &str = "freieabfrage";
    /// In the stored queries.
    pub const QUERY: &str = "abfragetext";
    /// In every secret given to the server.
    pub const SECRET: &str = "klargeheim";
    /// In a label an alert instance has from the data.
    pub const LABEL: &str = "etikettwert";
    /// In the stored error text of the alert rule.
    pub const ERROR: &str = "fehlertext";
    /// In the address of the contact point.
    pub const CONTACT: &str = "kontaktziel";
    /// In the email address of a member who asks nothing.
    pub const EMAIL: &str = "mia.privat";
    /// In what belongs to the owner alone: a chat and the explore history.
    pub const PRIVATE: &str = "nurmeins";

    pub const ALL: &[&str] =
        &[FOREIGN, RESTRICTED, HOST, SOURCE, FREE, QUERY, SECRET, LABEL, ERROR, CONTACT, EMAIL, PRIVATE];
}

pub struct Reply {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub text: String,
    pub body: Value,
}

/// What a request stands in for a name of the matrix: the text in a path or a JSON string, or the
/// JSON itself.
type Names = BTreeMap<String, String>;

pub struct World {
    app: Router,
    pub state: AppState,
    pub clock: Arc<ManualClock>,
    dir: Arc<tempfile::TempDir>,
    sources: tempfile::TempDir,
    /// A connection of its own to the database, with the copy attached as `kept`.
    keep: SqliteConnection,
    /// The tables put back after a request.
    tables: Vec<String>,
    /// What every name stands for in the organization the routes are asked about.
    pub names: Names,
    /// The same names in the other organization.
    pub foreign: Names,
    /// Some of them inside the restricted folder.
    pub restricted: Names,
    /// The credential of each caller: a `Cookie` or an `Authorization` header.
    credentials: BTreeMap<String, (header::HeaderName, String)>,
    ids: BTreeMap<String, String>,
    peers: AtomicU32,
    /// Where the mail server of the tests listens, and whether the settings name it now.
    mail_port: u16,
    mails: bool,
}

/// Every permission a role can hold.
pub fn permissions() -> Vec<&'static str> {
    Permission::ALL.iter().map(|p| p.as_str()).collect()
}

/// Whether `caller` holds `permission` when asking `row`.
pub fn holds(row: &Row, caller: Caller, permission: &str) -> bool {
    let builtin = |role: BuiltinRole| role.permissions().iter().any(|p| p.as_str() == permission);
    match caller {
        Caller::Viewer => builtin(BuiltinRole::Viewer),
        Caller::Editor => builtin(BuiltinRole::Editor),
        Caller::Admin | Caller::Token => builtin(BuiltinRole::Admin),
        Caller::Owner | Caller::ServerAdmin => builtin(BuiltinRole::Owner),
        Caller::Only => only(row).contains(&permission),
        Caller::Without(i) => !row.needs()[i].any.contains(&permission),
        Caller::Anonymous | Caller::Visitor | Caller::Suspended | Caller::Stranger => false,
    }
}

/// What the custom role of `Caller::Only` holds.
fn only(row: &Row) -> Vec<&'static str> {
    let mut held: Vec<&'static str> = Vec::new();
    for need in row.needs() {
        if !need.any.iter().any(|p| held.contains(p)) {
            held.push(need.any[0]);
        }
    }
    held
}

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_else(|| panic!("no {key} in {v}")).to_string()
}

fn app_package(key: &SigningKey) -> Vec<u8> {
    let manifest = format!(
        "manifest = 1\nid = \"{APP}\"\nname = \"Tafel\"\nversion = \"1.0.0\"\nkind = \"app\"\nmin_kalzit = \"0.1.0\"\n\
         shapes = [\"frame\"]\npublisher = \"Example GmbH\"\n\n\
         [app]\napi = 1\ncapabilities = [\"dashboards:read\", \"storage\"]\n\n\
         [[app.pages]]\nid = \"board\"\ntitle = {{ en = \"Board\", de = \"Tafel\" }}\npath = \"dist/board.js\"\n\n\
         [files]\n\"dist/board.js\" = \"{}\"\n",
        hex::encode(Sha256::digest(PAGE.as_bytes()))
    );
    let message = kalzit_plugin_api::signing::manifest_message(manifest.as_bytes());
    let signature = kalzit_release::DetachedSignature {
        key_id: kalzit_plugin_api::signing::key_id(&key.verifying_key()),
        signature: base64::engine::general_purpose::STANDARD.encode(key.sign(&message).to_bytes()),
    };
    let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in [
        ("kalzit-plugin.toml", manifest.into_bytes()),
        ("kalzit-plugin.sig", serde_json::to_vec(&signature).unwrap()),
        ("dist/board.js", PAGE.as_bytes().to_vec()),
    ] {
        zip.start_file(name, stored).unwrap();
        zip.write_all(&bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

impl World {
    pub async fn new() -> World {
        let dir = common::private_tempdir();
        let sources = common::private_tempdir();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().to_path_buf();
        // The clock moves with every request put back; nobody is signed out for that.
        config.sessions.idle_timeout_hours = 0;
        config.server.public_url = Some("http://kalzit.test".into());
        let pool = kalzit::db::connect(&config.database_url(), 4).await.unwrap();
        let clock = Arc::new(ManualClock::new(T0));
        let state = AppState::new(config, pool, clock.clone(), Some(SETUP_CODE.into())).await.unwrap();
        let file = SqliteConnectOptions::new()
            .filename(dir.path().join("kalzit.db"))
            .foreign_keys(false)
            .busy_timeout(common::HANG_GUARD);
        let keep = SqliteConnection::connect_with(&file).await.unwrap();
        let mut w = World {
            app: router(state.clone()),
            state,
            clock,
            dir: Arc::new(dir),
            sources,
            keep,
            tables: Vec::new(),
            names: Names::new(),
            foreign: Names::new(),
            restricted: Names::new(),
            credentials: BTreeMap::new(),
            ids: BTreeMap::new(),
            peers: AtomicU32::new(0),
            mail_port: mail_server().await,
            mails: false,
        };
        w.server().await;
        w.names = w.fill("Hausintern", "", "owner").await;
        w.foreign = w.fill(word::FOREIGN, "fremd-", "stranger").await;
        w.restricted = w.restricted_folder().await;
        w.askers().await;
        w.keep_copy().await;
        w
    }

    pub async fn finish(self) {
        self.keep.close().await.unwrap();
        let finish = common::Finish::new(self.state.clone(), self.dir.clone());
        drop((self.app, self.state, self.dir));
        finish.finish().await;
        common::remove_dir(self.sources);
    }

    // --- Requests ---

    /// Sends a request from a client address of its own, so no limit per address is ever met.
    pub async fn raw(
        &self,
        method: Method,
        path: &str,
        body: Option<(&str, Vec<u8>)>,
        credential: Option<&(header::HeaderName, String)>,
    ) -> Reply {
        let n = self.peers.fetch_add(1, Ordering::SeqCst);
        let peer = SocketAddr::from(([10, (n >> 16) as u8, (n >> 8) as u8, n as u8], 50_000));
        let mut req = Request::builder().method(method).uri(path).header(header::HOST, "kalzit.test");
        if let Some((name, value)) = credential {
            req = req.header(name, value);
        }
        let mut req = match body {
            Some((kind, bytes)) => req.header(header::CONTENT_TYPE, kind).body(Body::from(bytes)),
            None => req.body(Body::empty()),
        }
        .unwrap_or_else(|e| panic!("{path}: {e}"));
        req.extensions_mut().insert(ConnectInfo(peer));
        let res = self.app.clone().oneshot(req).await.unwrap();
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = match res.into_body().collect().await {
            Ok(all) => all.to_bytes().to_vec(),
            Err(e) => panic!("{path}: the answer broke off: {e}"),
        };
        let text = String::from_utf8_lossy(&bytes).into_owned();
        let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Reply { status, headers, text, body }
    }

    /// A request that has to work, by one of the people the world was made with; `~` stands for
    /// the organization `org`.
    async fn made(&self, who: &str, method: Method, path: &str, body: Value) -> Value {
        let bytes = (!body.is_null()).then(|| ("application/json", body.to_string().into_bytes()));
        let r = self.raw(method.clone(), &format!("/api{path}"), bytes, self.credentials.get(who)).await;
        assert!(r.status.is_success(), "making the world: {method} {path}: {} {}", r.status, r.text);
        r.body
    }

    /// `row` with every name replaced by what it stands for: method, path and body. `replaced`
    /// goes before the world's own names.
    pub fn request(&self, row: &Row, replaced: &Names) -> (Method, String, Option<String>) {
        let (method, path) = row.route.split_once(' ').unwrap();
        let find = |name: &str| -> String {
            match name {
                "now" => self.clock.now_ms().to_string(),
                "tomorrow" => (self.clock.now_ms() + DAY).to_string(),
                "inTenDays" => (self.clock.now_ms() + 10 * DAY).to_string(),
                "unknown" => UNKNOWN.to_string(),
                "password" => PASSWORD.to_string(),
                // Another one each time: an address has a budget of failed sign-ins.
                "nobody" => format!("niemand{}", self.peers.load(Ordering::SeqCst)),
                _ => replaced
                    .get(name)
                    .or_else(|| self.names.get(name))
                    .unwrap_or_else(|| panic!("{}: nothing is called {name}", row.route))
                    .clone(),
            }
        };
        let mut url = String::from("/api");
        for part in path.split('/').skip(1) {
            url.push('/');
            match part.strip_prefix('{').and_then(|p| p.strip_suffix('}')) {
                Some(param) => {
                    let name = row.at.iter().find(|(p, _)| *p == param).map_or(param, |(_, name)| *name);
                    url.push_str(&find(name));
                }
                None => url.push_str(part),
            }
        }
        if !row.query.is_empty() {
            url.push('?');
            url.push_str(&fill_in(row.query, find));
        }
        let body = (!row.body.is_empty()).then(|| fill_in(row.body, find));
        (method.parse().unwrap(), url, body)
    }

    /// `caller` asks `row`.
    pub async fn ask(&mut self, row: &Row, caller: Caller, replaced: &Names) -> Reply {
        let mut replaced = replaced.clone();
        if row.route.contains("{resultId}") && !replaced.contains_key("resultId") {
            replaced.insert("resultId".into(), self.hold("orgId", "owner"));
        }
        let credential = self.credential(row, caller).await;
        let (method, url, body) = self.request(row, &replaced);
        let body = body.map(|b| ("application/json", b.into_bytes()));
        self.mail_server(row.mail).await;
        let reply = self.raw(method, &url, body, credential.as_ref()).await;
        self.mail_server(false).await;
        reply
    }

    /// Sets the server's mail settings to the mail server of the tests, or takes them away again.
    async fn mail_server(&mut self, on: bool) {
        if !on && !self.mails {
            return;
        }
        self.mails = on;
        self.run("DELETE FROM main.server_settings WHERE key = 'mail.smtp';").await;
        if on {
            let port = self.mail_port;
            let value =
                json!({ "host": "127.0.0.1", "port": port, "security": "none", "fromAddress": "kalzit@example.de" });
            let row = json!({ "key": "mail.smtp", "value": value.to_string(), "version": 1, "updated_at": 0 });
            self.insert("server_settings", row).await;
        }
        kalzit::settings::cache(&self.state).invalidate_all_here();
    }

    /// What `caller` signs a request to `row` with; gives a custom role its permissions.
    pub async fn credential(&mut self, row: &Row, caller: Caller) -> Option<(header::HeaderName, String)> {
        if matches!(caller, Caller::Only | Caller::Without(_)) {
            let held: Vec<&str> = permissions().into_iter().filter(|p| holds(row, caller, p)).collect();
            self.custom_role(&held).await;
            return self.credentials.get("Only").cloned();
        }
        self.credentials.get(&format!("{caller:?}")).cloned()
    }

    // --- The server and its people ---

    async fn session(&self, user: &str) -> (header::HeaderName, String) {
        let config = &self.state.config.sessions;
        let token = kalzit::auth::session::create(&self.state.db, config, self.clock.now_ms(), user).await.unwrap();
        (header::COOKIE, format!("kalzit_session={token}"))
    }

    /// An account; signed in under its key.
    async fn person(&mut self, key: &str, name: &str, email: &str) -> String {
        let id = uuid::Uuid::now_v7().to_string();
        self.insert("users", json!({ "id": id, "email": email, "name": name, "created_at": 0 })).await;
        sqlx::query(
            "UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE email = 'sami@example.de') \
             WHERE id = $1",
        )
        .bind(&id)
        .execute(&mut self.keep)
        .await
        .unwrap();
        let session = self.session(&id).await;
        self.credentials.insert(key.to_string(), session);
        self.ids.insert(key.to_string(), id.clone());
        id
    }

    async fn server_setting(&self, key: &str, value: Value) {
        self.setting("/admin/settings", "ServerAdmin", key, value).await;
    }

    async fn setting(&self, list: &str, who: &str, key: &str, value: Value) {
        let current = self.made(who, Method::GET, list, Value::Null).await;
        let version = current["items"].as_array().unwrap().iter().find(|s| s["key"] == key).unwrap()["version"].clone();
        self.made(who, Method::PATCH, &format!("{list}/{key}"), json!({ "value": value, "version": version })).await;
    }

    /// The server admin, who is a member of neither organization, the server's settings and what
    /// belongs to the server.
    async fn server(&mut self) {
        let body = json!({ "token": SETUP_CODE, "orgName": "Betrieb", "name": "Sami Server",
                           "email": "sami@example.de", "password": PASSWORD });
        let me = self.made("", Method::POST, "/setup", body).await;
        let id = text(&me, "id");
        let session = self.session(&id).await;
        self.credentials.insert("ServerAdmin".into(), session);
        self.confirm_factors().await;
        let setup = self.made("ServerAdmin", Method::POST, "/me/security/totp/setup", json!({})).await;
        let secret = totp::decode_secret(&text(&setup, "secret").replace(' ', "")).unwrap();
        let code = totp::code_at(&secret, totp::step_at(self.clock.now_ms()));
        self.made("ServerAdmin", Method::POST, "/me/security/totp", json!({ "code": code })).await;
        self.confirm_factors().await;
        let allowed = json!([self.sources.path().to_string_lossy()]);
        self.server_setting("datasources.sqlite_dirs", allowed).await;
        self.server_setting("sharing.public_enabled", json!(true)).await;
        self.server_setting("collaboration.pictures_enabled", json!(true)).await;
        self.server_setting("collaboration.comments_enabled", json!(true)).await;
        self.server_setting("registration.allowed_domains", json!(["example.de"])).await;

        let key = SigningKey::from_bytes(&[9; 32]);
        let public = base64::engine::general_purpose::STANDARD.encode(key.verifying_key().as_bytes());
        let admin = "ServerAdmin";
        self.made(admin, Method::POST, "/admin/plugin-keys", json!({ "name": "Example", "publicKey": public })).await;
        let zip = Some(("application/zip", app_package(&key)));
        let r = self.raw(Method::POST, "/api/admin/plugins", zip, self.credentials.get(admin)).await;
        assert!(r.status.is_success(), "installing the app: {} {}", r.status, r.text);
        self.made(admin, Method::POST, &format!("/admin/plugins/{APP}/approve"), json!({ "version": "1.0.0" })).await;
        self.made(admin, Method::POST, &format!("/admin/plugins/{APP}/enable"), Value::Null).await;

        let config = json!({ "issuer": "https://127.0.0.1:9", "clientId": "kalzit" });
        self.insert(
            "sso_providers",
            json!({ "id": "sso-1", "slug": "anmeldung", "kind": "oidc", "name": "Anmeldung", "position": 1,
                    "enabled": 1, "config": config.to_string(), "created_at": 0, "updated_at": 0 }),
        )
        .await;
        self.insert(
            "network_profiles",
            json!({ "id": "net-1", "name": "Zentrale", "mode": "direct", "created_at": 0, "updated_at": 0 }),
        )
        .await;
        // The one thing the server would ask the internet for goes to a closed port.
        self.insert(
            "network_profiles",
            json!({ "id": "net-closed", "name": "Nirgendwo", "mode": "manual", "proxy_url": "http://127.0.0.1:9",
                    "created_at": 0, "updated_at": 0 }),
        )
        .await;
        self.insert("network_routes", json!({ "route": "updates", "profile_id": "net-closed", "updated_at": 0 })).await;
        self.insert(
            "ai_providers",
            json!({ "id": "ai-server", "name": "Server-KI", "kind": "openai", "base_url": "http://127.0.0.1:9/v1",
                    "model": "test", "is_default": 0, "created_at": 0, "updated_at": 0 }),
        )
        .await;
        self.insert(
            "registrations",
            json!({ "id": "reg-1", "email": "neuling@example.de", "email_key": "neuling@example.de", "name": "Neuling",
                    "password_hash": "x", "token_hash": "reg-1", "status": "pending", "client_address": "10.0.0.1",
                    "created_at": T0, "expires_at": T0 + 30 * DAY, "confirmed_at": T0 }),
        )
        .await;
        self.person("owner", "Olga Eigner", "olga@example.de").await;
        self.person("stranger", "Frieda Fremd", "frieda@example.de").await;
        let body = json!({ "name": "Aufgelöst GmbH", "ownerUserId": self.ids["stranger"] });
        let org = text(&self.made(admin, Method::POST, "/admin/orgs", body).await, "id");
        let path = format!("/admin/orgs/{org}");
        self.made(admin, Method::DELETE, &path, json!({ "name": "Aufgelöst GmbH" })).await;
        self.ids.insert("trashedOrg".into(), org);
        self.credentials.insert("Owner".into(), self.credentials["owner"].clone());
        self.credentials.insert("Stranger".into(), self.credentials["stranger"].clone());
    }

    /// Proves the second factor and the password of every session anew, as each caller would have
    /// to after a while.
    pub async fn confirm_factors(&mut self) {
        let now = self.clock.now_ms();
        sqlx::query("UPDATE sessions SET second_factor_at = $1, password_confirmed_at = $1")
            .bind(now)
            .execute(&mut self.keep)
            .await
            .unwrap();
    }

    async fn insert(&mut self, table: &str, row: Value) {
        let row = row.as_object().unwrap();
        let columns: Vec<&str> = row.keys().map(String::as_str).collect();
        let marks: Vec<String> = (1..=columns.len()).map(|i| format!("${i}")).collect();
        let sql = format!("INSERT INTO {table} ({}) VALUES ({})", columns.join(", "), marks.join(", "));
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
        for value in row.values() {
            query = match value {
                Value::Number(n) => query.bind(n.as_i64().unwrap()),
                Value::String(s) => query.bind(s.clone()),
                other => panic!("{table}: {other}"),
            };
        }
        query.execute(&mut self.keep).await.unwrap_or_else(|e| panic!("{table}: {e}"));
    }

    async fn join(&mut self, org: &str, user: &str, role: &str) {
        self.insert("org_members", json!({ "org_id": org, "user_id": user, "role": role, "created_at": 0 })).await;
    }

    /// Those who ask, besides the owners and the server admin.
    async fn askers(&mut self) {
        let org = self.names["orgId"].clone();
        for (key, name, role) in [
            ("Viewer", "Vera Viewer", "viewer"),
            ("Editor", "Edgar Editor", "editor"),
            ("Admin", "Ada Admin", "admin"),
            ("Suspended", "Sven Gesperrt", "admin"),
        ] {
            let id = self.person(key, name, &format!("{}@example.de", key.to_lowercase())).await;
            self.join(&org, &id, role).await;
        }
        let suspended = self.ids["Suspended"].clone();
        sqlx::query("UPDATE users SET disabled = 1 WHERE id = $1")
            .bind(suspended)
            .execute(&mut self.keep)
            .await
            .unwrap();
        self.insert(
            "roles",
            json!({ "id": "role-only", "org_id": org, "name": "Genau das", "name_key": "genau das",
                    "description": "", "created_at": 0 }),
        )
        .await;
        let id = self.person("Only", "Otto Genau", "otto@example.de").await;
        self.join(&org, &id, "role-only").await;

        let base = format!("/orgs/{org}/service-accounts");
        let account = self.made("owner", Method::POST, &base, json!({ "name": "fragt", "role": "admin" })).await;
        let tokens = format!("{base}/{}/tokens", text(&account, "id"));
        let token = self.made("owner", Method::POST, &tokens, json!({ "name": "fragt" })).await;
        self.credentials.insert("Token".into(), (header::AUTHORIZATION, format!("Bearer {}", text(&token, "token"))));
        let link = self.names["linkToken"].clone();
        self.credentials.insert("Visitor".into(), (header::COOKIE, format!("kalzit_session={link}")));
    }

    /// Gives the custom role of `Caller::Only` exactly `held`.
    async fn custom_role(&mut self, held: &[&str]) {
        let rows: Vec<String> = held.iter().map(|p| format!("('role-only', '{p}')")).collect();
        let mut sql = String::from("BEGIN IMMEDIATE; DELETE FROM role_permissions WHERE role_id = 'role-only';");
        if !rows.is_empty() {
            sql.push_str(&format!("INSERT INTO role_permissions (role_id, permission) VALUES {};", rows.join(", ")));
        }
        sql.push_str("COMMIT;");
        self.run(&sql).await;
    }

    /// A graph result `who` holds, in the organization called `org`: more nodes than one page of
    /// its tables holds.
    pub fn hold(&self, org: &str, who: &str) -> String {
        let mut nodes = vec![json!({ "id": "Kunde:1", "labels": ["Kunde"], "properties": { "name": word::PRIVATE } })];
        nodes.extend((2..=250).map(|n| json!({ "id": format!("Kunde:{n}"), "labels": ["Kunde"], "properties": {} })));
        let graph: GraphSet = serde_json::from_value(json!({
            "nodes": nodes,
            "edges": [{ "id": "e1", "type": "KENNT", "from": "Kunde:1", "to": "Kunde:2", "properties": {} }],
            "schema": { "labels": ["Kunde"], "edgeTypes": ["KENNT"], "propertyKeys": { "Kunde": ["name"] } }
        }))
        .unwrap();
        let id = self.state.graph_results.new_id();
        let owner = Owner::Person { org_id: self.names[org].clone(), user_id: self.ids[who].clone() };
        let origin = Origin::Free { sources: vec![self.names["graphSource"].clone()] };
        let now = self.clock.monotonic_ms();
        let held = Held::new(id.clone(), "A".into(), owner, origin, graph, true, 5);
        self.state.graph_results.insert(held, &HoldLimits::default(), now, self.clock.now_ms()).unwrap();
        id
    }

    // --- One of everything ---

    /// A SQLite file with `orders`, its name telling where it is.
    async fn orders(&self, tag: &str) -> String {
        let path = self.sources.path().join(format!("{tag}{}.db", word::HOST));
        let pool = sqlx::SqlitePool::connect(&kalzit::config::sqlite_url(&path)).await.unwrap();
        sqlx::raw_sql(
            "CREATE TABLE orders (region TEXT, amount INTEGER); INSERT INTO orders VALUES ('Nord', 120), ('Ost', 80);",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool.close().await;
        path.to_string_lossy().into_owned()
    }

    /// An organization of `who` with one of everything, every name starting with `name`; the
    /// ids stand under the names the matrix uses.
    async fn fill(&mut self, name: &str, tag: &str, who: &str) -> Names {
        let mut n = Names::new();
        let mut set = |key: &str, value: String| {
            n.insert(key.to_string(), value);
        };
        let (post, put, delete) = (Method::POST, Method::PUT, Method::DELETE);
        let admin = "ServerAdmin";
        let owner = self.ids[who].clone();
        let org = self
            .made(admin, post.clone(), "/admin/orgs", json!({ "name": format!("{name} GmbH"), "ownerUserId": owner }))
            .await;
        let org = text(&org, "id");
        let at = |rest: &str| format!("/orgs/{org}{rest}");
        set("orgId", org.clone());
        set("orgName", format!("{name} GmbH"));

        // People.
        let mail = |who: &str| format!("{tag}{who}@example.de");
        let member = self.person(&format!("{tag}mia"), &format!("{name} Mia"), &mail(word::EMAIL)).await;
        self.join(&org, &member, "viewer").await;
        let in_team = self.person(&format!("{tag}tim"), &format!("{name} Tim"), &mail("tim")).await;
        self.join(&org, &in_team, "viewer").await;
        let removed = self.person(&format!("{tag}rudi"), &format!("{name} Rudi"), &mail("rudi")).await;
        self.join(&org, &removed, "viewer").await;
        self.made(who, delete.clone(), &at(&format!("/members/{removed}")), Value::Null).await;
        self.person(&format!("{tag}franz"), &format!("{name} Franz"), &mail("franz")).await;
        let (session,): (String,) = sqlx::query_as("SELECT id FROM sessions WHERE user_id = $1")
            .bind(&member)
            .fetch_one(&mut self.keep)
            .await
            .unwrap();
        set("memberSession", session);
        set("userId", member.clone());
        set("memberId", member.clone());
        self.insert(
            "profile_pictures",
            json!({ "user_id": member, "origin": "own", "sha256": "0".repeat(64), "source_sha256": "0".repeat(64),
                    "small": "/9j/", "medium": "/9j/", "large": "/9j/", "updated_at": T0 }),
        )
        .await;
        set("memberEmail", mail(word::EMAIL));
        set("teamMember", in_team.clone());
        // As if a group of a provider had led them in: only then does a removal by hand hold.
        self.insert(
            "membership_holds",
            json!({ "user_id": removed, "org_id": org, "team_id": "", "kind": "removed", "group_key": "gruppe",
                    "group_role": "viewer", "by_user_id": owner, "created_at": T0 }),
        )
        .await;
        set("removedMember", removed);
        set("freeEmail", mail("franz"));
        let team = self.made(who, post.clone(), &at("/teams"), json!({ "name": format!("{name} Team") })).await;
        let team = text(&team, "id");
        self.made(who, put.clone(), &at(&format!("/teams/{team}/members/{in_team}")), json!({})).await;
        // The team gives a role, so who changes its members or its roles needs to hold that.
        let body = json!({ "name": format!("{name} Teamrolle"), "permissions": ["annotations:write"] });
        let role = text(&self.made(who, post.clone(), &at("/roles"), body).await, "id");
        self.made(who, put.clone(), &at(&format!("/teams/{team}/roles")), json!({ "roles": [role] })).await;
        set("teamId", team);
        let body = json!({ "name": format!("{name} Rolle"), "permissions": ["dashboards:read"] });
        set("roleId", text(&self.made(who, post.clone(), &at("/roles"), body).await, "id"));
        let body = json!({ "emails": [mail("gast")], "role": "viewer" });
        let invited = self.made(who, post.clone(), &at("/invitations"), body).await;
        set("invitationId", text(&invited["items"][0]["invitation"], "id"));
        let body = json!({ "name": format!("{}-dienst", name.to_lowercase()), "role": "viewer" });
        let account = text(&self.made(who, post.clone(), &at("/service-accounts"), body).await, "id");
        let tokens = at(&format!("/service-accounts/{account}/tokens"));
        let token = self.made(who, post.clone(), &tokens, json!({ "name": "nachts" })).await;
        set("tokenId", text(&token, "id"));
        set("accountId", account);

        // Data sources: one that answers rows, a graph, one nothing uses and one in the trash.
        let path = self.orders(tag).await;
        let source = |label: &str, path: &str| json!({ "name": format!("{name} {label} {}", word::SOURCE), "kind": "sqlite", "settings": { "path": path } });
        let sql = text(&self.made(who, post.clone(), &at("/datasources"), source("Bestellungen", &path)).await, "id");
        let neo = json!({ "name": format!("{name} Graph {}", word::SOURCE), "kind": "neo4j",
                          "settings": { "host": "127.0.0.1", "port": 1 }, "secrets": { "password": word::SECRET } });
        let graph = text(&self.made(who, post.clone(), &at("/datasources"), neo).await, "id");
        let tiger = json!({ "name": format!("{name} Tiger {}", word::SOURCE), "kind": "tigergraph",
                            "settings": { "url": "http://127.0.0.1:1", "graph": "kunden", "user": "leser" },
                            "secrets": { "password": word::SECRET } });
        set("tigerSource", text(&self.made(who, post.clone(), &at("/datasources"), tiger).await, "id"));
        let quiet = text(&self.made(who, post.clone(), &at("/datasources"), source("Ruhig", &path)).await, "id");
        let gone = text(&self.made(who, post.clone(), &at("/datasources"), source("Alt", &path)).await, "id");
        self.made(who, delete.clone(), &at(&format!("/datasources/{gone}")), Value::Null).await;
        self.made(who, put.clone(), &at(&format!("/datasources/{sql}/alerting")), json!({ "enabled": true })).await;
        set("datasourceId", sql.clone());
        set("graphSource", graph.clone());
        set("quietSource", quiet);
        set("trashedSource", gone);

        // Folders, dashboards and what hangs on them.
        let folder = |label: &str| json!({ "name": format!("{name} {label}") });
        set("folderId", text(&self.made(who, post.clone(), &at("/folders"), folder("Ordner")).await, "id"));
        set("emptyFolder", text(&self.made(who, post.clone(), &at("/folders"), folder("Leer")).await, "id"));
        let trashed = text(&self.made(who, post.clone(), &at("/folders"), folder("Papierkorb")).await, "id");
        self.made(who, delete.clone(), &at(&format!("/folders/{trashed}")), Value::Null).await;
        set("trashedFolder", trashed);
        let model = dashboard(name, &sql, &graph);
        let new = json!({ "folderId": null, "model": model });
        let dash = text(&self.made(who, post.clone(), &at("/dashboards"), new.clone()).await, "id");
        set("plainDashboard", text(&self.made(who, post.clone(), &at("/dashboards"), new.clone()).await, "id"));
        let file = json!({ "dashboard": { "title": format!("{name} Aus einer Datei"), "schemaVersion": 39, "panels": [] },
                           "dryRun": false });
        let imported = self.made(who, post.clone(), &at("/dashboards/import/grafana"), file).await;
        set("importedDashboard", text(&imported["dashboard"], "id"));
        let trashed = text(&self.made(who, post.clone(), &at("/dashboards"), new).await, "id");
        self.made(who, delete.clone(), &at(&format!("/dashboards/{trashed}")), Value::Null).await;
        set("dashboardId", dash.clone());
        set("trashedDashboard", trashed);
        set("dashboardModel", model.to_string());
        set("panelModel", model["panels"][0].to_string());
        for (key, value) in
            [("panelId", "p1"), ("graphPanel", "p2"), ("queryId", "wartung"), ("variableName", "region")]
        {
            set(key, value.into());
        }
        for (key, value) in [("version", "1"), ("seq", "2"), ("index", "0"), ("z", "1"), ("x", "0"), ("y", "0")] {
            set(key, value.into());
        }
        let note = json!({ "time": T0 - DAY, "text": format!("{name} Umbau") });
        let annotations = at(&format!("/dashboards/{dash}/annotations"));
        set("annotationId", text(&self.made(who, post.clone(), &annotations, note).await, "id"));
        let comments = at(&format!("/dashboards/{dash}/comments"));
        let comment = self.made(who, post.clone(), &comments, json!({ "text": "Notiz" })).await;
        set("commentId", text(&comment["thread"], "id"));
        let grant = json!({ "subjectType": "user", "subjectId": in_team, "resourceType": "dashboard",
                            "resourceId": dash, "level": "view" });
        set("grantId", text(&self.made(who, post.clone(), &at("/grants"), grant).await, "id"));
        let library = json!({ "schemaVersion": SCHEMA_VERSION, "type": "table", "title": format!("{name} Bibliothek"),
                              "targets": [target(&sql)] });
        let body = json!({ "name": format!("{name} Bibliothek"), "model": library });
        set("libraryModel", library.to_string());
        set("libraryPanelId", text(&self.made(who, post.clone(), &at("/library-panels"), body).await, "id"));
        let body = json!({ "name": format!("{name} Rundlauf"), "intervalSeconds": 30, "items": [] });
        set("playlistId", text(&self.made(who, post.clone(), &at("/playlists"), body).await, "id"));

        // Analyses and explorations.
        let analysis = json!({ "schemaVersion": 1, "title": format!("{name} Analyse"), "targets": [target(&sql)],
                               "visualization": { "type": "table", "options": {} } });
        let new = |model: &Value| json!({ "model": model });
        set("analysisId", text(&self.made(who, post.clone(), &at("/analyses"), new(&analysis)).await, "id"));
        let trashed = text(&self.made(who, post.clone(), &at("/analyses"), new(&analysis)).await, "id");
        self.made(who, delete.clone(), &at(&format!("/analyses/{trashed}")), Value::Null).await;
        set("trashedAnalysis", trashed);
        set("analysisModel", analysis.to_string());
        let mut template = analysis.clone();
        template["title"] = json!(format!("{name} Vorlage $land"));
        template["parameters"] = json!([{ "name": "land", "type": "string", "choices": { "label": "Land", "property": "code", "refId": "A" } }]);
        set("templateId", text(&self.made(who, post.clone(), &at("/analyses"), new(&template)).await, "id"));
        set("parameterName", "land".into());
        let explored = exploration(name, &graph);
        let exploration = text(&self.made(who, post.clone(), &at("/analyses"), new(&explored)).await, "id");
        set("otherExploration", text(&self.made(who, post.clone(), &at("/analyses"), new(&explored)).await, "id"));
        let body = json!({ "node": { "label": "Kunde", "key": "kundennr", "value": "K-1003", "caption": "Anna" },
                           "text": format!("{name} Notiz") });
        let notes = at(&format!("/analyses/{exploration}/notes"));
        set("noteId", text(&self.made(who, post.clone(), &notes, body).await, "id"));

        // Links and snapshots. The graph source answers nothing, so the exploration's snapshot is
        // stored as one is kept.
        let share = "sharing.org_public_enabled";
        let settings = self.made(who, Method::GET, &at("/settings"), Value::Null).await;
        if settings["items"].as_array().unwrap().iter().any(|s| s["key"] == share && s["value"] == false) {
            self.setting(&at("/settings"), who, share, json!(true)).await;
        }
        let link = self.made(who, post.clone(), &at(&format!("/dashboards/{dash}/public-links")), json!({})).await;
        set("linkToken", text(&link, "token"));
        let links = self.made(who, Method::GET, &at("/public-links"), Value::Null).await;
        set("linkId", text(&links["items"][0], "id"));
        let body = json!({ "timeRange": { "from": T0 - DAY, "to": T0 }, "public": true });
        let shot = self.made(who, post.clone(), &at(&format!("/dashboards/{dash}/snapshots")), body).await;
        set("snapshotToken", text(&shot, "token"));
        let shots = self.made(who, Method::GET, &at("/snapshots"), Value::Null).await;
        set("snapshotId", text(&shots["items"][0], "id"));
        let link = self.made(who, post.clone(), &at(&format!("/analyses/{exploration}/public-links")), json!({})).await;
        set("explorationToken", text(&link, "token"));
        let links = self.made(who, Method::GET, &at("/exploration-links"), Value::Null).await;
        set("explorationLink", text(&links["items"][0], "id"));
        let (token, hash) = kalzit::sharing::new_token();
        let shot = uuid::Uuid::now_v7().to_string();
        self.insert(
            "exploration_snapshots",
            json!({ "id": shot, "org_id": org, "analysis_id": exploration, "title": format!("{name} Stand"),
                    "created_by": owner, "created_at": T0, "expires_at": T0 + 30 * DAY,
                    "graph": r#"{"nodes":[],"edges":[],"schema":{"labels":[],"edgeTypes":[],"propertyKeys":{}}}"#,
                    "view": "{}", "panel": json!({ "panel": {}, "refId": "A" }).to_string(), "size_bytes": 10, "public": 1, "token_hash": hash,
                    "datasource_ids": json!([graph]).to_string() }),
        )
        .await;
        set("explorationSnapshot", shot);
        set("explorationSnapshotToken", token);
        set("explorationId", exploration);

        // Alerting.
        let contact = json!({ "name": format!("{name} Kontakt"), "kind": "webhook", "language": "de",
                              "url": format!("http://127.0.0.1:9/{}", word::CONTACT) });
        let mut free = contact.clone();
        free["name"] = json!(format!("{name} Ersatz"));
        set("freeContact", text(&self.made(who, post.clone(), &at("/alerting/contact-points"), free).await, "id"));
        let contact = text(&self.made(who, post.clone(), &at("/alerting/contact-points"), contact).await, "id");
        let policies = self.made(who, Method::GET, &at("/alerting/policies"), Value::Null).await;
        let root = policies["items"].as_array().unwrap().iter().find(|p| p["isRoot"] == true).unwrap();
        let root = text(root, "id");
        let policy = json!({ "parentId": root, "name": format!("{name} Regelweg"),
                             "matchers": [{ "label": "team", "op": "=", "value": "betrieb" }],
                             "contactPointIds": [contact] });
        set("policyId", text(&self.made(who, post.clone(), &at("/alerting/policies"), policy).await, "id"));
        set("rootPolicy", root);
        set("contactPointId", contact);
        let mut rule = json!({
            "name": format!("{name} Regel"), "datasourceId": sql, "query": { "query": { "sql": sql_text() } },
            "reduce": { "shape": "frame", "function": "last" }, "condition": { "op": "gt", "value": 1.5 },
            "intervalSecs": 60, "forSecs": 300, "labels": { "team": "betrieb" }
        });
        set("alertRule", rule.to_string());
        let mut preview = rule.clone();
        for key in ["name", "labels", "intervalSecs", "forSecs"] {
            preview.as_object_mut().unwrap().remove(key);
        }
        set("alertPreview", preview.to_string());
        let id = text(&self.made(who, post.clone(), &at("/alerting/rules"), rule.clone()).await, "id");
        rule["version"] = json!(1);
        set("alertChange", rule.to_string());
        sqlx::query("UPDATE alert_rules SET last_error = $1 WHERE id = $2")
            .bind(word::ERROR)
            .bind(&id)
            .execute(&mut self.keep)
            .await
            .unwrap();
        let labels = json!({ "team": "betrieb", "kunde": word::LABEL }).to_string();
        self.insert(
            "alert_instances",
            json!({ "rule_id": id, "fingerprint": format!("{tag}f1"), "org_id": org, "labels": labels,
                    "state": "error", "state_since": T0, "last_error": word::ERROR }),
        )
        .await;
        self.insert(
            "alert_history",
            json!({ "id": format!("{tag}history"), "org_id": org, "rule_id": id, "rule_name": format!("{name} Regel"),
                    "fingerprint": format!("{tag}f1"), "labels": labels, "kind": "state", "from_state": "ok",
                    "to_state": "error", "error": word::ERROR, "at": T0, "datasource_id": sql }),
        )
        .await;
        set("ruleId", id);
        let silence = json!({ "matchers": [{ "label": "team", "op": "=", "value": "betrieb" }],
                              "startsAt": T0, "endsAt": T0 + 20 * DAY, "comment": format!("{name} Ruhe") });
        set("silenceId", text(&self.made(who, post.clone(), &at("/alerting/silences"), silence).await, "id"));

        // A report.
        let mut report = json!({ "name": format!("{name} Bericht"), "dashboardId": dash,
                                 "schedule": { "kind": "daily", "time": "10:00" }, "timeZone": "Europe/Berlin",
                                 "formats": ["csv"], "language": "de",
                                 "recipients": [{ "userId": in_team }] });
        set("reportInput", report.to_string());
        report["version"] = json!(1);
        set("reportChange", report.to_string());
        let id = uuid::Uuid::now_v7().to_string();
        self.insert(
            "reports",
            json!({ "id": id, "org_id": org, "name": format!("{name} Bericht"), "description": "",
                    "dashboard_id": dash, "variables": "{}", "schedule": r#"{"kind":"daily","time":"10:00"}"#,
                    "time_zone": "Europe/Berlin", "formats": r#"["csv"]"#, "language": "de",
                    "recipients": json!([{ "userId": in_team }]).to_string(), "owner_id": owner,
                    "unsubscribe_key": word::SECRET, "version": 1, "created_by": owner, "created_at": T0,
                    "updated_at": T0 }),
        )
        .await;
        set("reportId", id);

        // AI, the explore history and an app's storage.
        let id = format!("{tag}ai");
        self.insert(
            "ai_providers",
            json!({ "id": id, "org_id": org, "name": format!("{name} KI"), "kind": "openai",
                    "base_url": "http://127.0.0.1:9/v1", "model": "test", "is_default": 0, "created_at": 0,
                    "updated_at": 0 }),
        )
        .await;
        set("providerId", id);
        let chat = format!("{tag}chat");
        let title = format!("{name} {}", word::PRIVATE);
        self.insert(
            "ai_chats",
            json!({ "id": chat, "org_id": org, "user_id": owner, "title": title, "search_title": title.to_lowercase(),
                    "datasource_ids": "[]", "created_at": T0, "updated_at": T0 }),
        )
        .await;
        for (seq, role) in [(1, "user"), (2, "assistant")] {
            let content = json!({ "text": title }).to_string();
            self.insert(
                "ai_chat_messages",
                json!({ "chat_id": chat, "seq": seq, "role": role, "content": content, "created_at": T0 }),
            )
            .await;
        }
        set("chatId", chat);
        let entry = format!("{tag}entry");
        let query = json!({ "sql": format!("SELECT 1 AS {}", word::PRIVATE) }).to_string();
        self.insert(
            "explore_history",
            json!({ "id": entry, "user_id": owner, "org_id": org, "datasource_id": sql, "query": query,
                    "search_text": query, "shape": "frame", "created_at": T0 }),
        )
        .await;
        set("entryId", entry);
        // Two views of the start page, so that one may go.
        for (key, title) in [("viewId", title), ("otherView", format!("{name} Zweite"))] {
            let note = json!({ "id": "n", "type": "note", "grid": { "x": 0, "y": 0, "w": 8, "h": 3 },
                               "settings": { "text": title } });
            let body = json!({ "name": title, "from": "empty", "doc": { "schema": 1, "blocks": [note] } });
            set(key, text(&self.made(who, post.clone(), &at("/start/views"), body).await, "id"));
        }
        self.insert(
            "app_storage",
            json!({ "org_id": org, "plugin_id": APP, "key": "note:1", "value": json!({ "text": name }).to_string(),
                    "size_bytes": 20, "updated_at": T0 }),
        )
        .await;
        let id = format!("{tag}mapping");
        self.insert(
            "sso_group_mappings",
            json!({ "id": id, "provider_id": "sso-1", "group_name": format!("{name} Gruppe"), "org_id": org,
                    "role": "viewer", "created_at": 0, "updated_at": 0 }),
        )
        .await;
        set("mappingId", id);

        // A role managed by files.
        let uid = format!("{tag}verwaltet");
        let file = format!("kind: Role\nuid: {uid}\nspec:\n  name: {name} Prüfer\n  permissions: [dashboards:read]\n");
        let files = json!({ "set": "rollen", "files": [{ "path": "roles/pruefer.yaml", "content": file }] });
        self.made(who, post.clone(), &at("/provisioning/apply"), files).await;
        set("provisionedRole", uid);

        set("trashedOrg", self.ids["trashedOrg"].clone());
        // What belongs to the server, or is only a word.
        for (key, value) in [
            ("pluginId", APP),
            ("pageId", "board"),
            ("storageKey", "note:1"),
            ("settingKey", "appearance.week_start"),
            ("signInProvider", "sso-1"),
            ("networkProfile", "net-1"),
            ("networkRoute", "alerting"),
            ("serverProvider", "ai-server"),
            ("registrationId", "reg-1"),
            ("provisionedKind", "role"),
            ("passkeyId", UNKNOWN),
            ("testId", UNKNOWN),
            ("runId", UNKNOWN),
        ] {
            set(key, value.into());
        }
        n
    }

    /// A folder only its maker, admins and owners reach, with a dashboard and two analyses.
    async fn restricted_folder(&self) -> Names {
        let (org, sql, graph) = (&self.names["orgId"], &self.names["datasourceId"], &self.names["graphSource"]);
        let at = |rest: &str| format!("/orgs/{org}{rest}");
        let name = word::RESTRICTED;
        let post = Method::POST;
        let body = json!({ "name": name, "restricted": true });
        let folder = text(&self.made("owner", post.clone(), &at("/folders"), body).await, "id");
        let new = |model: Value| json!({ "folderId": folder, "model": model });
        let dash =
            text(&self.made("owner", post.clone(), &at("/dashboards"), new(dashboard(name, sql, graph))).await, "id");
        let analysis = json!({ "schemaVersion": 1, "title": name, "targets": [target(sql)],
                               "visualization": { "type": "table", "options": {} } });
        let analysis = text(&self.made("owner", post.clone(), &at("/analyses"), new(analysis)).await, "id");
        let explored =
            text(&self.made("owner", post.clone(), &at("/analyses"), new(exploration(name, graph))).await, "id");
        let library = json!({ "folderId": folder, "name": name,
                              "model": { "schemaVersion": SCHEMA_VERSION, "type": "table", "title": name,
                                         "targets": [target(sql)] } });
        let library = text(&self.made("owner", post, &at("/library-panels"), library).await, "id");
        [
            ("folderId", folder),
            ("dashboardId", dash),
            ("analysisId", analysis),
            ("explorationId", explored),
            ("libraryPanelId", library),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v))
        .collect()
    }

    // --- Putting the world back ---

    async fn keep_copy(&mut self) {
        // Nothing the world's making started may still write.
        self.settle().await;
        let copy = self.dir.path().join("kept.db");
        let copy = copy.to_string_lossy().replace('\'', "''");
        self.run(&format!("VACUUM INTO '{copy}'")).await;
        self.run(&format!("ATTACH DATABASE '{copy}' AS kept")).await;
        let tables: Vec<(String,)> = sqlx::query_as(
            "SELECT name FROM kept.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' \
             AND name NOT LIKE '\\_sqlx%' ESCAPE '\\' AND name <> '_kalzit_additions' \
             AND name NOT LIKE 'cluster%' ORDER BY name",
        )
        .fetch_all(&mut self.keep)
        .await
        .unwrap();
        self.tables = tables.into_iter().map(|(name,)| name).collect();
    }

    /// Waits for the server's own small writes (a session's last use).
    async fn settle(&self) {
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }

    async fn run(&mut self, sql: &str) {
        sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_string()))
            .execute(&mut self.keep)
            .await
            .unwrap_or_else(|e| panic!("{sql}: {e}"));
    }

    /// The tables a request changed, without those that note who asked (audit, sessions, usage).
    pub async fn changed(&mut self) -> Vec<String> {
        const NOTES: &[&str] = &[
            "audit_events",
            "second_factor_lockouts",
            "sessions",
            "api_tokens",
            "explore_history",
            "server_admin_visits",
        ];
        let mut changed = Vec::new();
        for table in self.tables.clone() {
            if NOTES.contains(&table.as_str()) || table.starts_with("usage_") {
                continue;
            }
            // The role of the callers `Only` and `Without` changes from request to request.
            let rows = if table == "role_permissions" { " WHERE role_id <> 'role-only'" } else { "" };
            let sql = format!(
                "SELECT EXISTS (SELECT * FROM main.{table}{rows} EXCEPT SELECT * FROM kept.{table}{rows}) \
                 OR (SELECT COUNT(*) FROM main.{table}{rows}) <> (SELECT COUNT(*) FROM kept.{table}{rows})"
            );
            let (differs,): (bool,) = sqlx::query_as(sqlx::AssertSqlSafe(sql)).fetch_one(&mut self.keep).await.unwrap();
            if differs {
                changed.push(table);
            }
        }
        changed
    }

    /// Puts every row back as it was, and lets the clock pass the windows of the rate limits.
    pub async fn restore(&mut self) {
        // Views of shared pages are counted in memory; written later they would look like a change.
        kalzit::sharing::flush_views(&self.state).await.unwrap();
        let mut sql = String::from("BEGIN IMMEDIATE;");
        for table in &self.tables {
            sql.push_str(&format!("DELETE FROM main.{table}; INSERT INTO main.{table} SELECT * FROM kept.{table};"));
        }
        sql.push_str("COMMIT;");
        self.run(&sql).await;
        self.clock.advance_ms(MINUTE);
        self.confirm_factors().await;
        kalzit::settings::cache(&self.state).invalidate_all_here();
    }
}

/// A mail server that takes every mail; answers its port. It ends with the test.
async fn mail_server() -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut io = BufReader::new(socket);
                io.write_all(b"220 mail.test ESMTP\r\n").await?;
                let mut in_data = false;
                loop {
                    let mut line = String::new();
                    if io.read_line(&mut line).await? == 0 {
                        return Ok::<(), std::io::Error>(());
                    }
                    let answer = match line.trim_end() {
                        "." if in_data => {
                            in_data = false;
                            "250 taken"
                        }
                        _ if in_data => continue,
                        "DATA" => {
                            in_data = true;
                            "354 go on"
                        }
                        "QUIT" => "221 bye",
                        _ => "250 ok",
                    };
                    io.write_all(format!("{answer}\r\n").as_bytes()).await?;
                }
            });
        }
    });
    port
}

/// `text` with every `<name>` replaced.
fn fill_in(text: &str, find: impl Fn(&str) -> String) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('<') {
        let (name, after) = after.split_once('>').expect("a name ends with >");
        out.push_str(before);
        out.push_str(&find(name));
        rest = after;
    }
    out.push_str(rest);
    out
}

fn sql_text() -> String {
    format!("SELECT region, amount FROM orders WHERE '{0}' = '{0}'", word::QUERY)
}

fn target(source: &str) -> Value {
    json!({ "refId": "A", "datasourceId": source, "query": { "sql": sql_text() } })
}

/// A dashboard with rows (`p1`), a graph (`p2`), a variable from a query and an annotation query.
fn dashboard(title: &str, sql: &str, graph: &str) -> Value {
    let cypher = format!("MATCH (k:Kunde) WHERE '{0}' = '{0}' RETURN k", word::QUERY);
    json!({
        "schemaVersion": SCHEMA_VERSION, "title": format!("{title} Umsatz"),
        "timeRange": { "from": "now-6h", "to": "now" },
        "variables": [
            { "name": "region", "type": "query", "datasourceId": sql, "query": { "sql": "SELECT region FROM orders" } }
        ],
        "annotations": [ { "id": "wartung", "name": "Wartung", "datasourceId": sql, "query": { "sql": sql_text() } } ],
        "panels": [
            { "id": "p1", "type": "table", "title": "Bestellungen", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
              "targets": [target(sql)] },
            { "id": "p2", "type": "network", "title": "Kunden", "grid": { "x": 12, "y": 0, "w": 12, "h": 8 },
              "targets": [ { "refId": "A", "datasourceId": graph, "query": { "cypher": cypher } } ] }
        ]
    })
}

fn exploration(title: &str, source: &str) -> Value {
    let cypher = format!("MATCH (k:Kunde) WHERE '{0}' = '{0}' RETURN k", word::QUERY);
    json!({
        "schemaVersion": 1, "title": format!("{title} Erkundung"),
        "targets": [ { "refId": "A", "datasourceId": source, "query": { "cypher": cypher } } ],
        "visualization": { "type": "network", "options": {} },
        "exploration": {
            "datasourceId": source, "keys": { "Kunde": "kundennr" },
            "nodes": [ { "id": "4:a:1", "label": "Kunde", "value": "K-1003", "caption": "Anna Weber" } ],
            "steps": [ { "node": "4:a:1", "limit": 25, "types": ["KAUFT"], "direction": "out" } ],
            "view": { "positions": [], "pinned": [] }
        }
    })
}
