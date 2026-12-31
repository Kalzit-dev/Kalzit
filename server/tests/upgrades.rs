//! Upgrades of real old databases: the state each release left behind (`upgrades/states`, made by
//! the released programs themselves, see `upgrades/README.md`) goes through this version's
//! migrations, on SQLite and (`KALZIT_TEST_POSTGRES_URL`) on PostgreSQL. Afterwards every old row
//! still has every old value, the values the migrations derive are right, every stored secret
//! opens with the key, and the server answers every person as the old release did.

use std::collections::{BTreeMap, BTreeSet};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{Method, Request, StatusCode, header};
use http_body_util::BodyExt;
use kalzit::app::{AppState, router};
use kalzit::auth::totp;
use kalzit::clock::ManualClock;
use kalzit::config::{Config, sqlite_url};
use kalzit::secrets::{Blob, Keyring, SecretKey};
use serde_json::{Value, json};
use sqlx::Connection;
use tower::ServiceExt;

mod common;
#[path = "support/db_rows.rs"]
mod db_rows;
#[path = "support/old_state.rs"]
mod old_state;

use db_rows::{Cell, Db, Row, Tables, differences, ident, primary_keys};
use old_state::{KEY, MIGRATIONS, State, data_dir, load, stored, text};

const HOUR_MS: i64 = 3_600_000;

/// Releases whose state must be there.
const STATES: &[&str] = &["0.6.0", "0.7.1", "0.7.2", "0.7.5", "0.8.1", "0.8.5", "0.8.8", "0.8.9", "0.9.0", "0.9.1"];

/// Migrations newer than the newest state that were agreed on, each named in the release notes. With
/// one of them the release before no longer opens the database, so an update only goes back by
/// restoring its backup.
const WITHOUT_A_WAY_BACK: &[i64] = &[];

/// The tables with a sort key: the name it is made from, and the key.
const SORTED: &[(&str, &str, &str)] = &[
    ("dashboards", "title", "sort_title"),
    ("analyses", "title", "sort_title"),
    ("library_panels", "name", "sort_name"),
    ("playlists", "name", "sort_name"),
    ("service_accounts", "name", "sort_name"),
];

/// Columns the start of a new version writes itself; `check_derived` holds them to their meaning.
const WRITTEN_AT_START: &[&str] = &[
    // The sort order's own version and keys (`collation::refresh`).
    "sort_key_state.version",
    "dashboards.sort_title",
    "analyses.sort_title",
    "library_panels.sort_name",
    "playlists.sort_name",
    "service_accounts.sort_name",
    // `backfill_import_file_uids`.
    "dashboard_import_reports.file_uid",
    "dashboard_import_reports.file_uid_known",
];

/// Fields of answers that move with every sign-in, visit or query (`latency`: the measured times
/// of the last 24 hours), the same in `upgrades/make.mjs`.
const MOVES: &[&str] = &[
    "lastSignInAt",
    "lastSeenAt",
    "lastUsedAt",
    "lastUsedAddress",
    "lastActiveAt",
    "lastViewedAt",
    "views",
    "now",
    "latency",
];

/// The new values the migrations work out from old ones.
fn check_derived(state: &State, now: &Tables) {
    let schema = state.schema();
    let version = &state.version;
    if schema < 47 && state.count("alert_rules") > 0 {
        // 0047: a rule with contact points of its own keeps sending to exactly those.
        let own: BTreeSet<&str> = now["alert_rule_contact_points"].iter().map(|r| text(&r["rule_id"])).collect();
        assert!(!own.is_empty() && own.len() < now["alert_rules"].len(), "{version}: both kinds of rules");
        for rule in &now["alert_rules"] {
            let expected = if own.contains(text(&rule["id"])) { "direct" } else { "policies" };
            assert_eq!(text(&rule["routing"]), expected, "{version}: rule {:?}", rule["name"]);
        }
    }
    if schema < 47 {
        // Every organization has its first policy.
        let orgs: BTreeSet<&str> = now["orgs"].iter().map(|r| text(&r["id"])).collect();
        let roots: BTreeSet<&str> = now["alert_policies"].iter().map(|r| text(&r["org_id"])).collect();
        assert_eq!((roots, now["alert_policies"].len()), (orgs.clone(), orgs.len()), "{version}");
    }
    if schema < 52 && state.count("alert_history") > 0 {
        // 0052: history and deliveries know the source of their rule, while the rule exists.
        let source: BTreeMap<&str, &Cell> =
            now["alert_rules"].iter().map(|r| (text(&r["id"]), &r["datasource_id"])).collect();
        let mut of_a_rule = 0;
        for row in now["alert_history"].iter().chain(&now["alert_deliveries"]) {
            let expected = match &row["rule_id"] {
                Cell::Text(rule) => source.get(rule.as_str()).copied().unwrap_or(&Cell::Null),
                _ => &Cell::Null,
            };
            of_a_rule += usize::from(*expected != Cell::Null);
            assert_eq!(&row["datasource_id"], expected, "{version}: {:?}", row["id"]);
        }
        assert!(of_a_rule > 0, "{version}: no history of a rule that exists");
    }
    if schema < 66 {
        // 0066: who came into a team through a group of the identity provider is not "by hand".
        let through_group: BTreeSet<(&str, &str)> = ["sso_managed", "scim_managed"]
            .iter()
            .flat_map(|t| &now[*t])
            .filter(|r| r["team_id"] != Cell::Null)
            .map(|r| (text(&r["team_id"]), text(&r["user_id"])))
            .collect();
        assert!(!through_group.is_empty(), "{version}: nobody came through a group");
        for member in &now["team_members"] {
            let group = through_group.contains(&(text(&member["team_id"]), text(&member["user_id"])));
            assert_eq!(text(&member["added_via"]), if group { "group" } else { "hand" }, "{version}: {member:?}");
        }
    }
    if schema < 71 {
        let ids: BTreeSet<&str> = now["network_profiles"].iter().map(|r| text(&r["id"])).collect();
        assert_eq!(ids, BTreeSet::from(["direct", "standard"]), "{version}");
    }
    // 0060: the uid of the Grafana file is the one an import kept. The imports of 0.7.5 and before
    // kept none anywhere, so theirs is marked as not known.
    for old in state.rows.get("dashboard_import_reports").into_iter().flatten() {
        let kept = old.get("file_uid").or(old.get("source_uid")).unwrap_or(&Cell::Null);
        assert_eq!(schema >= 57, *kept == Cell::Text("lager-uid-1".into()), "{version}: {old:?}");
        let import = now["dashboard_import_reports"].iter().find(|r| r["dashboard_id"] == old["dashboard_id"]).unwrap();
        let known = Cell::Int(i64::from(*kept != Cell::Null));
        assert_eq!((&import["file_uid"], &import["file_uid_known"]), (kept, &known), "{version}: {old:?}");
    }
    // Every sort key is the one this version makes from the title or name.
    for (table, name, key) in SORTED {
        assert!(!now[*table].is_empty(), "{version}: no {table}");
        for row in &now[*table] {
            let expected = Cell::Bytes(kalzit::collation::key(text(&row[*name])));
            assert_eq!(row[*key], expected, "{version}: {table} {:?}", row["id"]);
        }
    }
    let order: Vec<&str> = now["sort_key_state"].iter().map(|r| text(&r["version"])).collect();
    assert_eq!(order, [kalzit::collation::VERSION], "{version}");
}

/// Every secret of the state still opens and holds what was entered.
async fn check_secrets(state: &State, db: &mut Db) {
    let ring = Keyring::from_key(SecretKey::from_bytes(&KEY).unwrap());
    let secrets = state.facts["secrets"].as_array().unwrap();
    let kinds: BTreeSet<&str> = secrets.iter().map(|s| s["table"].as_str().unwrap()).collect();
    assert!(kinds.len() >= 6, "{}: only secrets of {kinds:?}", state.version);
    for secret in secrets {
        let get = |name: &str| secret[name].as_str().unwrap();
        let (table, field) = (get("table"), get("field"));
        let (key_id, nonce, ciphertext) = match table {
            "invitations" => ("token_key_id", "token_nonce", "token_ciphertext"),
            _ => ("key_id", "nonce", "ciphertext"),
        };
        let row = db
            .rows(table)
            .await
            .into_iter()
            .find(|r| text(&r[get("idColumn")]) == get("id") && r.get("field").is_none_or(|f| text(f) == field))
            .unwrap_or_else(|| panic!("{}: {table}.{field} is gone", state.version));
        let blob = Blob {
            key_id: text(&row[key_id]).to_string(),
            nonce: text(&row[nonce]).to_string(),
            ciphertext: text(&row[ciphertext]).to_string(),
        };
        let plain = ring.decrypt(get("owner"), field, &blob).unwrap_or_else(|e| panic!("{table}.{field}: {e:#}"));
        assert_eq!(plain.as_str(), get("plain"), "{}: {table}.{field}", state.version);
    }
}

/// The server of this version on the upgraded database.
struct Server {
    app: Router,
    state: AppState,
}

impl Server {
    async fn send(&self, method: Method, path: &str, who: &Who, body: Option<Value>) -> (StatusCode, Value, Who) {
        let mut request = Request::builder().method(method).uri(path).header(header::HOST, "kalzit.test");
        if let Who::Cookie(cookie) = who {
            request = request.header(header::COOKIE, cookie);
        }
        if let Who::Token(token) = who {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let request = match body {
            Some(body) => request.header(header::CONTENT_TYPE, "application/json").body(Body::from(body.to_string())),
            None => request.body(Body::empty()),
        };
        let answer = self.app.clone().oneshot(request.unwrap()).await.unwrap();
        let status = answer.status();
        let cookie = answer.headers().get_all(header::SET_COOKIE).iter().find_map(|c| {
            // The session, or before the second factor the pending sign-in; an ended one is empty.
            let (name, value) = c.to_str().unwrap().split(';').next().unwrap().split_once('=')?;
            let known = ["kalzit_session", "kalzit_pending"].contains(&name) && !value.is_empty();
            known.then(|| Who::Cookie(format!("{name}={value}")))
        });
        let bytes = answer.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null), cookie.unwrap_or(Who::Nobody))
    }

    /// Signs in with the old password, and with the authenticator app where the person has one.
    async fn sign_in(&self, state: &State, person: &str) -> Who {
        let email = state.facts["ids"]["people"][person].as_str().unwrap();
        let login = json!({ "email": email, "password": state.facts["password"] });
        let (status, body, who) = self.send(Method::POST, "/api/auth/login", &Who::Nobody, Some(login)).await;
        assert!(status.is_success(), "{}: {person} cannot sign in: {status} {body}", state.version);
        if person != "factor" {
            return who;
        }
        let secret = totp::decode_secret(state.id("totp")).unwrap();
        let code = totp::code_at(&secret, totp::step_at(clock_ms(state)));
        let code = json!({ "method": "totp", "code": code });
        let (status, body, signed_in) = self.send(Method::POST, "/api/auth/second-factor", &who, Some(code)).await;
        assert!(status.is_success(), "{}: the second factor fails: {status} {body}", state.version);
        signed_in
    }
}

enum Who {
    Nobody,
    Cookie(String),
    Token(String),
}

/// An hour after the release was stopped: its data is not old enough for any clean-up.
fn clock_ms(state: &State) -> i64 {
    state.facts["madeAt"].as_i64().unwrap() + HOUR_MS
}

/// Every person signs in as before and sees and may do what they did.
async fn check_answers(state: &State, server: &Server) -> Vec<String> {
    let mut people = BTreeMap::from([("visitor", Who::Nobody), ("service", Who::Token(state.id("token").into()))]);
    for person in state.facts["ids"]["people"].as_object().unwrap().keys().filter(|p| *p != "disabled") {
        people.insert(person, server.sign_in(state, person).await);
    }
    let disabled = json!({ "email": state.facts["ids"]["people"]["disabled"], "password": state.facts["password"] });
    let (status, ..) = server.send(Method::POST, "/api/auth/login", &Who::Nobody, Some(disabled)).await;
    assert!(status.is_client_error(), "{}: a disabled account signed in", state.version);

    let known = known_permissions(state);
    let mut found = Vec::new();
    for old in state.facts["answers"].as_array().unwrap() {
        let (person, path) = (old["as"].as_str().unwrap(), old["path"].as_str().unwrap());
        let (status, body, _) = server.send(Method::GET, path, &people[person], None).await;
        let name = format!("{path} as {person}");
        if old["status"] != status.as_u16() {
            found.push(format!("{name}: HTTP {}, now {status} {body}", old["status"]));
            continue;
        }
        if status.is_success() {
            not_contained(&name, &old["body"], &body, &known, &mut found);
        }
    }
    found
}

/// Every permission the built-in roles of the old release had.
fn known_permissions(state: &State) -> BTreeSet<String> {
    let answers = state.facts["answers"].as_array().unwrap();
    let roles = answers.iter().find(|a| a["path"].as_str().unwrap().ends_with("/roles")).unwrap();
    let known: BTreeSet<String> = roles["body"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|role| BUILTIN_ROLES.contains(&role["id"].as_str().unwrap()))
        .flat_map(|role| role["permissions"].as_array().unwrap())
        .map(|permission| permission.as_str().unwrap().to_string())
        .collect();
    assert!(known.len() > 20, "{}: only {known:?}", state.version);
    known
}

const BUILTIN_ROLES: &[&str] = &["owner", "admin", "editor", "viewer"];

/// Where `new` does not hold what `old` said: every old field with its value, and lists with the
/// same entries. New fields are no difference, and neither is a permission a built-in role gets
/// that the old release did not `know`: what somebody could do before stays exactly the same.
fn not_contained(at: &str, old: &Value, new: &Value, known: &BTreeSet<String>, found: &mut Vec<String>) {
    match (old, new) {
        (Value::Object(old), Value::Object(new)) => {
            for (name, value) in old.iter().filter(|(name, _)| !MOVES.contains(&name.as_str())) {
                match new.get(name) {
                    Some(now) => not_contained(&format!("{at}.{name}"), value, now, known, found),
                    // An empty field may be left out.
                    None if value.is_null() => {}
                    None => found.push(format!("{at}.{name}: gone, was {value}")),
                }
            }
        }
        (Value::Array(old), Value::Array(new)) => {
            if at.ends_with(".permissions") && BUILTIN_ROLES.iter().any(|r| at.contains(&format!("[\"{r}\"]"))) {
                let gained = |v: &&Value| !old.contains(v) && known.contains(v.as_str().unwrap_or_default());
                found.extend(new.iter().filter(gained).map(|v| format!("{at}: gained {v}")));
                found.extend(old.iter().filter(|v| !new.contains(v)).map(|v| format!("{at}: lost {v}")));
                return;
            }
            let grows = at.starts_with("/api/admin/audit") || at.starts_with("/api/admin/settings ");
            let more = if at.contains("/settings ") { new.len().saturating_sub(old.len()) } else { 0 };
            if !grows && old.len() + more != new.len() {
                found.push(format!("{at}: {} entries, now {}", old.len(), new.len()));
                return;
            }
            let id = |v: &Value| ["id", "key", "userId"].iter().find_map(|k| v.get(k).cloned());
            for (i, value) in old.iter().enumerate() {
                let same = match id(value) {
                    Some(wanted) => new.iter().find(|v| id(v).as_ref() == Some(&wanted)),
                    None if value.is_string() => new.iter().find(|v| *v == value),
                    None => new.get(i),
                };
                let name = id(value).map_or(i.to_string(), |id| id.to_string());
                match same {
                    Some(now) => not_contained(&format!("{at}[{name}]"), value, now, known, found),
                    None => found.push(format!("{at}[{name}]: gone, was {value}")),
                }
            }
        }
        _ if old == new => {}
        // `make.mjs` writes 105.0 as 105. Whole numbers were compared exactly above.
        (Value::Number(old), Value::Number(new)) if old.is_f64() != new.is_f64() && old.as_f64() == new.as_f64() => {}
        _ => found.push(format!("{at}: {old}, now {new}")),
    }
}

/// The server's correction of Grafana units at its start (`stored_units`): it adds a version to
/// the dashboards that still have Grafana's names and leaves every stored version as it is.
async fn check_units(state: &State, app: &AppState, url: &str) {
    let versions = &state.rows["dashboard_versions"];
    let newest = |rows: &[Row]| {
        let mut newest: BTreeMap<String, (i64, String)> = BTreeMap::new();
        for row in rows {
            let Cell::Int(number) = row["version"] else { panic!("{row:?}") };
            let entry = newest.entry(text(&row["dashboard_id"]).to_string()).or_default();
            if number > entry.0 {
                *entry = (number, text(&row["model"]).to_string());
            }
        }
        newest
    };
    let old = newest(versions).into_values().filter(|(_, model)| model.contains("currencyEUR")).count();
    let done = kalzit::provisioning::grafana::stored_units::run(app).await.unwrap();
    assert_eq!((done.dashboards, done.left), (old as u64, 0), "{}", state.version);

    let mut db = Db::open(url).await;
    let now = db.rows("dashboard_versions").await;
    db.close().await;
    assert_eq!(now.len(), versions.len() + old, "{}", state.version);
    for row in versions {
        assert!(now.contains(row), "{}: a stored version changed: {row:?}", state.version);
    }
    assert!(newest(&now).values().all(|(_, model)| !model.contains("currencyEUR")), "{}", state.version);
}

/// Upgrades the state of `version` at `url` and checks everything; `dir` is the data directory.
/// Answers what the server says differently.
async fn upgrade(version: &str, dir: &Path, url: &str) -> Vec<String> {
    let started = std::time::Instant::now();
    let mut state = load(version);
    state.write(url).await;
    if stored().last().is_some_and(|newest| newest != version) {
        // The releases so far all sorted in the order of this version, so the start would leave the
        // keys alone. The older states get another order, as after a change of the sort library.
        let mut db = Db::open(url).await;
        db.execute("UPDATE sort_key_state SET version = 'another order'").await;
        for (table, _, key) in SORTED {
            db.execute(&format!("UPDATE {table} SET {key} = ''")).await;
        }
        db.close().await;
    }

    // What the server does at its start with the new version.
    let mut config = Config::default();
    config.paths.data_dir = dir.to_path_buf();
    config.database.url = Some(url.to_string());
    config.server.public_url = Some("http://kalzit.example.test".into());
    let pool = kalzit::db::connect(url, 4).await.unwrap_or_else(|e| panic!("upgrading {version}: {e:#}"));

    let mut db = Db::open(url).await;
    let now = db.tables().await;
    // The primary keys are the same on both databases; SQLite answers them easily.
    let fresh = dir.join("fresh.db");
    kalzit::db::connect(&sqlite_url(&fresh), 1).await.unwrap().close().await;
    let mut conn = sqlx::SqliteConnection::connect(&sqlite_url(&fresh)).await.unwrap();
    let keys = primary_keys(&mut conn).await;
    conn.close().await.unwrap();
    let lost = differences(&state.rows, &now, &keys, &WRITTEN_AT_START.iter().copied().collect());
    assert!(lost.is_empty(), "{version}: the upgrade lost or changed data:\n{}", lost.join("\n"));
    check_derived(&state, &now);
    check_secrets(&state, &mut db).await;
    if let Db::Sqlite(conn) = &mut db {
        let sound: String = sqlx::query_scalar("PRAGMA integrity_check").fetch_one(&mut *conn).await.unwrap();
        assert_eq!(sound, "ok", "{version}");
        let broken = sqlx::query("PRAGMA foreign_key_check").fetch_all(&mut *conn).await.unwrap();
        assert!(broken.is_empty(), "{version}: {} references lead nowhere", broken.len());
    }
    db.close().await;

    let clock = Arc::new(ManualClock::new(clock_ms(&state)));
    let app_state = AppState::new(config, pool, clock, None).await.unwrap();
    let peer: SocketAddr = "192.0.2.1:9".parse().unwrap();
    let server = Server { app: router(app_state.clone()).layer(MockConnectInfo(peer)), state: app_state };
    let changed = check_answers(&state, &server).await;
    check_units(&state, &server.state, url).await;
    let db = server.state.db.clone();
    drop(server);
    db.close().await;
    let rows: usize = state.rows.values().map(Vec::len).sum();
    println!("{version}: {rows} rows in {} tables, {:?}", state.rows.len(), started.elapsed());
    changed.into_iter().map(|change| format!("{version}: {change}")).collect()
}

#[tokio::test]
async fn every_release_upgrades_on_sqlite() {
    let mut changed = Vec::new();
    for version in stored() {
        let dir = data_dir();
        let url = sqlite_url(&dir.path().join("kalzit.db"));
        changed.extend(upgrade(&version, dir.path(), &url).await);
        common::remove_dir(dir);
    }
    assert!(changed.is_empty(), "{} answers changed:\n{}", changed.len(), changed.join("\n"));
}

#[tokio::test]
async fn every_release_upgrades_on_postgres() {
    let Some(base) = common::postgres_url("the upgrades on PostgreSQL") else { return };
    let mut changed = Vec::new();
    for version in stored() {
        let dir = data_dir();
        let schema = common::postgres_schema(&base).await;
        changed.extend(upgrade(&version, dir.path(), &schema.url).await);
        schema.drop_now().await;
        common::remove_dir(dir);
    }
    assert!(changed.is_empty(), "{} answers changed:\n{}", changed.len(), changed.join("\n"));
}

/// Jira sources as earlier releases left them (`datasources::stored_cache`): name, kind,
/// settings before and after the correction, and for how many seconds the source then keeps answers.
const JIRA_CACHES: &[(&str, &str, &str, &str, Option<i64>)] = &[
    (
        "off, as the form stored it",
        "jira",
        r#"{"cacheEnabled":false,"cacheTtlSecs":60,"url":"https://a.example.test"}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":60,"url":"https://a.example.test"}"#,
        Some(60),
    ),
    ("off without a time", "jira", r#"{"cacheEnabled":false}"#, r#"{"cacheEnabled":true}"#, Some(60)),
    (
        "off with the longest time",
        "jira",
        r#"{"cacheEnabled":false,"cacheTtlSecs":86400,"maxIssues":86400}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":60,"maxIssues":86400}"#,
        Some(60),
    ),
    (
        "off, with the keys inside a value",
        "jira",
        r#"{"cacheEnabled":false,"cacheTtlSecs":7,"url":"\"cacheEnabled\":false,\"cacheTtlSecs\":7"}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":60,"url":"\"cacheEnabled\":false,\"cacheTtlSecs\":7"}"#,
        Some(60),
    ),
    ("not set", "jira", r#"{"maxIssues":500}"#, r#"{"maxIssues":500}"#, Some(60)),
    (
        "30 seconds",
        "jira",
        r#"{"cacheEnabled":true,"cacheTtlSecs":30}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":30}"#,
        Some(30),
    ),
    (
        "5 minutes",
        "jira",
        r#"{"cacheEnabled":true,"cacheTtlSecs":300}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":300}"#,
        Some(300),
    ),
    (
        "saved",
        "jira",
        r#"{"cacheEnabled":false,"cacheTtlSecs":60}"#,
        r#"{"cacheEnabled":true,"cacheTtlSecs":5}"#,
        Some(5),
    ),
    ("trash", "jira", r#"{"cacheEnabled":false}"#, r#"{"cacheEnabled":true}"#, Some(60)),
    (
        "files",
        "jira",
        r#"{"cacheEnabled":false,"cacheTtlSecs":10}"#,
        r#"{"cacheEnabled":false,"cacheTtlSecs":10}"#,
        None,
    ),
    (
        "another kind",
        "zabbix",
        r#"{"cacheEnabled":false,"cacheTtlSecs":10}"#,
        r#"{"cacheEnabled":false,"cacheTtlSecs":10}"#,
        None,
    ),
];

async fn jira_sources_keep_answers(url: &str) {
    let mut state = load("0.8.9");
    let source = state.rows["datasources"][0].clone();
    let record = state.rows["provisioned_resources"].iter().find(|r| text(&r["kind"]) == "datasource").unwrap().clone();
    for (name, kind, before, _, _) in JIRA_CACHES {
        let mut row = source.clone();
        for (column, value) in [("id", *name), ("name", *name), ("kind", *kind), ("settings", *before)] {
            row.insert(column.into(), Cell::Text(value.into()));
        }
        row.insert("is_default".into(), Cell::Int(0));
        if *name == "trash" {
            row.insert("deleted_at".into(), Cell::Int(1_798_000_000_000));
        }
        state.rows.get_mut("datasources").unwrap().push(row);
        if *name == "files" {
            let mut managed = record.clone();
            for column in ["uid", "resource_id"] {
                managed.insert(column.into(), Cell::Text((*name).into()));
            }
            state.rows.get_mut("provisioned_resources").unwrap().push(managed);
        }
    }
    state.write(url).await;
    let pool = kalzit::db::connect(url, 4).await.unwrap_or_else(|e| panic!("upgrading: {e:#}"));

    // Someone is saving a source on another server while this one starts: what is saved counts.
    let mut saving = Db::open(url).await;
    saving.execute("BEGIN").await;
    saving
        .execute(r#"UPDATE datasources SET settings = '{"cacheEnabled":true,"cacheTtlSecs":5}' WHERE id = 'saved'"#)
        .await;
    // Several servers start together, and one of them does the work.
    let runs: Vec<_> = (0..3)
        .map(|_| {
            let pool = pool.clone();
            tokio::spawn(async move { kalzit::datasources::stored_cache::run(&pool, 7).await.unwrap() })
        })
        .collect();
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    saving.execute("COMMIT").await;
    saving.close().await;
    let mut switched_on = Vec::new();
    for run in runs {
        switched_on.push(run.await.unwrap());
    }
    switched_on.sort_unstable();
    let expected = JIRA_CACHES.iter().filter(|(_, _, before, after, _)| before != after).count() as u64;
    // "saved" is the one that somebody else changed.
    assert_eq!(switched_on, [0, 0, expected - 1]);

    let mut db = Db::open(url).await;
    let now = db.rows("datasources").await;
    db.close().await;
    for (name, kind, _, after, keeps) in JIRA_CACHES {
        let before = state.rows["datasources"].iter().find(|r| text(&r["id"]) == *name).unwrap();
        let row = now.iter().find(|r| text(&r["id"]) == *name).unwrap();
        assert_eq!(text(&row["settings"]), *after, "{name}");
        let settings: Value = serde_json::from_str(text(&row["settings"])).unwrap();
        let ttl = kalzit::datasources::cache::source_ttl_ms(kind, &settings);
        assert_eq!(ttl, keeps.map(|secs| secs * 1000), "{name}");
        // Nothing else of the source changes, the time of its last edit included.
        let mut expected = before.clone();
        expected.insert("settings".into(), Cell::Text((*after).into()));
        assert!(*row == expected, "{name}: {row:?}");
    }

    // Once: a source somebody switches off afterwards stays off at the next start.
    let mut db = Db::open(url).await;
    db.execute(r#"UPDATE datasources SET settings = '{"cacheEnabled":false}' WHERE id = 'not set'"#).await;
    db.close().await;
    assert_eq!(kalzit::datasources::stored_cache::run(&pool, 8).await.unwrap(), 0);
    pool.close().await;
    let mut db = Db::open(url).await;
    let row = db.rows("datasources").await.into_iter().find(|r| text(&r["id"]) == "not set").unwrap();
    assert_eq!(text(&row["settings"]), r#"{"cacheEnabled":false}"#);
    db.close().await;
}

#[tokio::test]
async fn jira_sources_keep_answers_after_the_upgrade_on_sqlite() {
    let dir = data_dir();
    jira_sources_keep_answers(&sqlite_url(&dir.path().join("kalzit.db"))).await;
    common::remove_dir(dir);
}

/// The server itself does it at its start.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_start_switches_the_cache_of_jira_sources_on() {
    let dir = data_dir();
    let url = sqlite_url(&dir.path().join("kalzit.db"));
    load("0.8.9").write(&url).await;
    let mut db = Db::open(&url).await;
    db.execute(
        r#"UPDATE datasources SET kind = 'jira', settings = '{"cacheEnabled":false}' WHERE id IN (SELECT id FROM
           datasources WHERE id NOT IN (SELECT resource_id FROM provisioned_resources) ORDER BY id LIMIT 1)"#,
    )
    .await;
    db.close().await;

    let mut config = Config::default();
    config.paths.data_dir = dir.path().to_path_buf();
    config.database.url = Some(url.clone());
    config.server.http_addr = "127.0.0.1:0".into();
    let server = kalzit::server::start(config, None).await.unwrap();
    server.shutdown();
    server.wait().await.unwrap();

    let mut db = Db::open(&url).await;
    let sources = db.rows("datasources").await;
    db.close().await;
    let on = sources.iter().filter(|r| text(&r["settings"]) == r#"{"cacheEnabled":true}"#).count();
    assert_eq!(on, 1);
    common::remove_dir(dir);
}

#[tokio::test]
async fn jira_sources_keep_answers_after_the_upgrade_on_postgres() {
    let Some(base) = common::postgres_url("the Jira cache on PostgreSQL") else { return };
    let schema = common::postgres_schema(&base).await;
    jira_sources_keep_answers(&schema.url).await;
    schema.drop_now().await;
}

/// A state that is stored stays. That each new release adds one is a unit test of the library
/// (`db::tests::every_published_release_has_its_upgrade_state`), which every pull request runs.
#[test]
fn no_state_is_gone() {
    let stored = stored();
    let missing: Vec<&&str> = STATES.iter().filter(|v| !stored.iter().any(|s| s == **v)).collect();
    assert!(missing.is_empty(), "states are gone: {missing:?}");
}

/// The newest release opens a database this version has used: it knows every migration in it.
#[test]
fn an_update_can_go_back_to_the_release_before() {
    let newest = load(stored().last().unwrap());
    let new: Vec<i64> = MIGRATIONS
        .iter()
        .map(|m| m.version)
        .filter(|v| *v > newest.schema() && !WITHOUT_A_WAY_BACK.contains(v))
        .collect();
    assert!(
        new.is_empty(),
        "{} cannot open a database with the new migrations {new:?}, so an update could not go back to it. \
         Agree on that first and name it in the release notes (tests/upgrades/README.md)",
        newest.version
    );
}

/// Every table of a release has at least one row in its state, so a migration that loses it fails.
#[test]
fn states_fill_every_table() {
    // Tables that may hold nothing when a server stops (`MAY_BE_EMPTY` in upgrades/rows.mjs).
    let may_be_empty = BTreeSet::from(["cluster_events", "acme_challenges"]);
    for version in stored() {
        let state = load(&version);
        let schema = state.schema();
        let mut tables: BTreeSet<String> = BTreeSet::new();
        let last = state.additions.last().map_or(0, |(version, _)| *version);
        let additions = kalzit::db::additions().iter().filter(|a| a.version <= last);
        for migration in MIGRATIONS.iter().filter(|m| m.version <= schema).chain(additions) {
            for part in migration.sql.as_str().split("CREATE TABLE ").skip(1) {
                let part = part.strip_prefix("IF NOT EXISTS ").unwrap_or(part);
                let name = part.split([' ', '(', '\n']).next().unwrap();
                tables.insert(name.trim_matches('"').to_string());
            }
        }
        let empty: Vec<&String> =
            tables.iter().filter(|t| state.count(t) == 0 && !may_be_empty.contains(t.as_str())).collect();
        assert!(empty.is_empty(), "{version}: no rows in {empty:?}");
    }
}

/// The comparison itself: a lost row, a changed value and a lost column are all found.
#[test]
fn differences_are_found() {
    let row = |id: i64, name: Cell| Row::from([("id".to_string(), Cell::Int(id)), ("name".to_string(), name)]);
    let tables = |rows: Vec<Row>| Tables::from([("t".to_string(), rows)]);
    let keys = BTreeMap::from([("t".to_string(), vec!["id".to_string()])]);
    let none = BTreeSet::new();
    let old = tables(vec![row(1, Cell::Text("ä".into())), row(2, Cell::Null)]);
    assert!(differences(&old, &old, &keys, &none).is_empty());
    assert_eq!(differences(&old, &tables(vec![row(1, Cell::Text("ä".into()))]), &keys, &none).len(), 2);
    let changed = tables(vec![row(1, Cell::Text("a".into())), row(2, Cell::Text(String::new()))]);
    assert_eq!(differences(&old, &changed, &keys, &none).len(), 2);
    assert_eq!(differences(&old, &changed, &keys, &BTreeSet::from(["t.name"])).len(), 0);
    let gone = tables(vec![Row::from([("id".into(), Cell::Int(1))]), Row::from([("id".into(), Cell::Int(2))])]);
    assert_eq!(differences(&old, &gone, &keys, &none).len(), 2);
    assert_ne!(Cell::Int(i64::MAX), Cell::Real(i64::MAX as f64 - 2048.0));
    assert_eq!(ident("a\"b"), "\"a\"\"b\"");
}
