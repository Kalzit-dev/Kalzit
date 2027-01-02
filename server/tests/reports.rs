//! Reports through the real router, a real SQLite source and the worker with a manual clock (on
//! PostgreSQL too when `KALZIT_TEST_POSTGRES_URL` is set). A fake mailer keeps the mails; it fails
//! on demand where the retry and the failure mail are checked.

use std::collections::BTreeSet;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use futures_util::future::BoxFuture;
use http_body_util::BodyExt;
use kalzit::app::{AppState, router};
use kalzit::clock::ManualClock;
use kalzit::config::Config;
use kalzit::mail::message::{Attachment, Content};
use kalzit::reports::run::{MailFailure, Mailer};
use kalzit::reports::worker;
use serde_json::{Value, json};
use tower::ServiceExt;

mod common;
#[path = "common/zabbix.rs"]
mod zabbix;

const SETUP_CODE: &str = "test-setup-code-0123456789";
const PASSWORD: &str = "Grün und sicher 2026";
const MINUTE: i64 = 60_000;
const HOUR: i64 = 60 * MINUTE;
/// 2027-01-15 08:00 UTC, 09:00 in Berlin.
const START: i64 = 1_800_000_000_000;

struct TestApp {
    app: Router,
    clock: Arc<ManualClock>,
    state: AppState,
    dir: Arc<tempfile::TempDir>,
    sources: tempfile::TempDir,
    org: String,
    owner: String,
    owner_id: String,
    schema: Option<common::PgSchema>,
}

struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    body: Value,
    bytes: Vec<u8>,
}

#[derive(Clone)]
enum Who {
    Owner,
    Cookie(String),
    Token(String),
}

/// A mail the fake kept.
#[derive(Clone, Debug)]
struct Sent {
    to: String,
    subject: String,
    text: String,
    html: String,
    files: Vec<(String, Vec<u8>)>,
    unsubscribe: Option<String>,
}

#[derive(Default)]
struct Fake {
    sent: Mutex<Vec<Sent>>,
    /// Every send fails as if the mail server could not be reached, except to these addresses.
    down: AtomicBool,
    reachable: Mutex<Vec<String>>,
    /// The mail server refuses these addresses (and only them).
    refused: Mutex<Vec<String>>,
    /// Sending to these addresses panics.
    panics: Mutex<Vec<String>>,
}

impl Mailer for Fake {
    fn send<'a>(
        &'a self,
        to: &'a str,
        content: &'a Content,
        attachments: &'a [Attachment],
        unsubscribe: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), MailFailure>> {
        Box::pin(async move {
            if self.down.load(Ordering::SeqCst) && !self.reachable.lock().unwrap().iter().any(|r| r == to) {
                return Err(MailFailure { reason: "mail.connection_lost".into(), connection: true });
            }
            let panics = self.panics.lock().unwrap().iter().any(|r| r == to);
            assert!(!panics, "innere Einzelheit");
            if self.refused.lock().unwrap().iter().any(|r| r == to) {
                return Err(MailFailure { reason: "mail.recipient_refused".into(), connection: false });
            }
            self.sent.lock().unwrap().push(Sent {
                to: to.to_string(),
                subject: content.subject.clone(),
                // As one line: the text part is wrapped at 72 characters.
                text: content.text.split_whitespace().collect::<Vec<_>>().join(" "),
                html: content.html.clone(),
                files: attachments.iter().map(|a| (a.name.clone(), a.data.clone())).collect(),
                unsubscribe: unsubscribe.map(str::to_string),
            });
            Ok(())
        })
    }
}

/// Every `https://` address in `part`, up to the next quote, space or tag.
fn addresses(part: &str) -> Vec<&str> {
    part.match_indices("https://")
        .map(|(at, _)| part[at..].split(|c: char| c.is_whitespace() || c == '"' || c == '<').next().unwrap())
        .collect()
}

impl Fake {
    fn take(&self) -> Vec<Sent> {
        self.sent.lock().unwrap().drain(..).collect()
    }
}

/// A mail server that keeps what it is sent, for the mails that go out straight through SMTP
/// (the takeover notice), not through the fake mailer of the runs.
struct FakeSmtp {
    port: u16,
    to: Arc<Mutex<Vec<String>>>,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for FakeSmtp {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl FakeSmtp {
    async fn start() -> Self {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let to = Arc::new(Mutex::new(Vec::new()));
        let log = to.clone();
        let task = tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                let log = log.clone();
                tokio::spawn(async move {
                    let mut io = BufReader::new(socket);
                    let mut rcpt = String::new();
                    io.write_all(b"220 fake ESMTP\r\n").await?;
                    loop {
                        let mut line = String::new();
                        if io.read_line(&mut line).await? == 0 {
                            return Ok::<(), std::io::Error>(());
                        }
                        let upper = line.trim_end().to_ascii_uppercase();
                        if upper.starts_with("EHLO") {
                            io.write_all(b"250-fake\r\n250 SMTPUTF8\r\n").await?;
                        } else if upper.starts_with("RCPT TO:") {
                            rcpt = line.trim_end()[8..].trim_matches(['<', '>']).to_string();
                            io.write_all(b"250 ok\r\n").await?;
                        } else if upper == "DATA" {
                            io.write_all(b"354 go\r\n").await?;
                            loop {
                                let mut l = String::new();
                                if io.read_line(&mut l).await? == 0 || l == ".\r\n" {
                                    break;
                                }
                            }
                            log.lock().unwrap().push(std::mem::take(&mut rcpt));
                            io.write_all(b"250 queued\r\n").await?;
                        } else if upper == "QUIT" {
                            io.write_all(b"221 bye\r\n").await?;
                            return Ok(());
                        } else {
                            io.write_all(b"250 ok\r\n").await?;
                        }
                    }
                });
            }
        });
        Self { port, to, task }
    }

    /// The mails sent to `address` so far.
    fn count(&self, address: &str) -> usize {
        self.to.lock().unwrap().iter().filter(|to| to.eq_ignore_ascii_case(address)).count()
    }
}

impl TestApp {
    async fn new() -> TestApp {
        Self::with_smtp_port(9).await
    }

    async fn with_smtp_port(port: u16) -> TestApp {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().to_path_buf();
        // A mail server is set up; the fake mailer stands in for it.
        config.smtp.host = "127.0.0.1".into();
        config.smtp.port = port;
        config.smtp.security = "none".into();
        config.smtp.from_name = "Kalzit".into();
        config.smtp.from_address = "kalzit@example.com".into();
        config.server.public_url = Some("https://kalzit.test".into());
        let schema = common::database().await;
        config.database.url = schema.as_ref().map(|s| s.url.clone());
        let pool = kalzit::db::connect(&config.database_url(), 4).await.unwrap();
        let clock = Arc::new(ManualClock::new(START));
        let state = AppState::new(config, pool, clock.clone(), Some(SETUP_CODE.into())).await.unwrap();
        let peer: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let app = router(state.clone()).layer(MockConnectInfo(peer));
        let mut t = TestApp {
            app,
            clock,
            state,
            dir: Arc::new(dir),
            sources: common::private_tempdir(),
            org: String::new(),
            owner: String::new(),
            owner_id: String::new(),
            schema,
        };
        let r = t
            .raw(
                Method::POST,
                "/api/setup",
                Some(json!({ "token": SETUP_CODE, "orgName": "MouseWerk", "name": "Lea Hoffmann",
                             "email": "lea@example.de", "password": PASSWORD })),
                None,
            )
            .await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        t.org = r.body["orgs"][0]["id"].as_str().unwrap().to_string();
        t.owner_id = r.body["user"]["id"].as_str().or_else(|| r.body["id"].as_str()).unwrap_or_default().to_string();
        if t.owner_id.is_empty() {
            let (id,): (String,) = sqlx::query_as("SELECT id FROM users WHERE email = 'lea@example.de'")
                .fetch_one(&t.state.db)
                .await
                .unwrap();
            t.owner_id = id;
        }
        t
    }

    async fn finish(mut self) {
        let finish = common::Finish::new(self.state.clone(), self.dir.clone()).with_schema(self.schema.take());
        let sources = std::mem::replace(&mut self.sources, tempfile::tempdir().unwrap());
        drop(self);
        finish.finish().await;
        common::remove_dir(sources);
    }

    async fn raw(&mut self, method: Method, path: &str, body: Option<Value>, who: Option<&Who>) -> Reply {
        let mut req = Request::builder().method(method).uri(path).header(header::HOST, "kalzit.test");
        match who {
            Some(Who::Owner) => req = req.header(header::COOKIE, self.owner.clone()),
            Some(Who::Cookie(c)) => req = req.header(header::COOKIE, c.clone()),
            Some(Who::Token(t)) => req = req.header(header::AUTHORIZATION, format!("Bearer {t}")),
            None => {}
        }
        let req = match body {
            Some(b) => req.header(header::CONTENT_TYPE, "application/json").body(Body::from(b.to_string())),
            None => req.body(Body::empty()),
        }
        .unwrap();
        let res = self.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        if let Some(set) = headers.get(header::SET_COOKIE) {
            let set = set.to_str().unwrap();
            if set.starts_with("kalzit_session=") && self.owner.is_empty() {
                self.owner = set.split(';').next().unwrap().to_string();
            }
        }
        let bytes = res.into_body().collect().await.unwrap().to_bytes().to_vec();
        let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Reply { status, headers, body, bytes }
    }

    async fn call(&mut self, who: &Who, method: Method, rest: &str, body: Option<Value>) -> Reply {
        let path = format!("/api/orgs/{}{rest}", self.org);
        self.raw(method, &path, body, Some(who)).await
    }

    /// A person with `role` in the organization, signed in; answers their id and session.
    async fn person(&mut self, name: &str, email: &str, role: &str) -> (String, Who) {
        let r = self
            .raw(
                Method::POST,
                "/api/admin/users",
                Some(json!({ "name": name, "email": email, "password": PASSWORD })),
                Some(&Who::Owner),
            )
            .await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        let id = r.body["id"].as_str().unwrap().to_string();
        let r = self.call(&Who::Owner, Method::POST, "/members", Some(json!({ "email": email, "role": role }))).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        let r = self
            .raw(Method::POST, "/api/auth/login", Some(json!({ "email": email, "password": PASSWORD })), None)
            .await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        let cookie =
            r.headers.get(header::SET_COOKIE).unwrap().to_str().unwrap().split(';').next().unwrap().to_string();
        (id, Who::Cookie(cookie))
    }

    /// Someone who writes reports without seeing the members' addresses.
    async fn report_writer(&mut self) -> Who {
        let body = json!({ "name": "Berichte", "permissions": ["dashboards:read", "reports:read", "reports:write"] });
        let r = self.call(&Who::Owner, Method::POST, "/roles", Some(body)).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        let role = r.body["id"].as_str().unwrap().to_string();
        self.person("Rita Bericht", "rita@example.de", &role).await.1
    }

    async fn set_role(&mut self, user_id: &str, role: &str) {
        let r =
            self.call(&Who::Owner, Method::PATCH, &format!("/members/{user_id}"), Some(json!({ "role": role }))).await;
        assert!(r.status.is_success(), "{}", r.body);
    }

    async fn as_role(&mut self, role: &str) -> Who {
        let body = json!({ "name": format!("{role}-1"), "role": role });
        let r = self.call(&Who::Owner, Method::POST, "/service-accounts", Some(body)).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        let id = r.body["id"].as_str().unwrap().to_string();
        let r = self
            .call(&Who::Owner, Method::POST, &format!("/service-accounts/{id}/tokens"), Some(json!({ "name": "t" })))
            .await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        Who::Token(r.body["token"].as_str().unwrap().to_string())
    }

    async fn server_setting(&mut self, key: &str, value: Value) {
        let path = format!("/api/admin/settings/{key}");
        let mut r =
            self.raw(Method::PATCH, &path, Some(json!({ "value": value, "version": 0 })), Some(&Who::Owner)).await;
        if r.status == StatusCode::CONFLICT {
            let version = r.body["current"]["version"].clone();
            r = self
                .raw(Method::PATCH, &path, Some(json!({ "value": value, "version": version })), Some(&Who::Owner))
                .await;
        }
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    }

    async fn org_setting(&mut self, key: &str, value: Value) {
        let path = format!("/settings/{key}");
        let mut r = self.call(&Who::Owner, Method::PATCH, &path, Some(json!({ "value": value, "version": 0 }))).await;
        if r.status == StatusCode::CONFLICT {
            let version = r.body["current"]["version"].clone();
            r = self.call(&Who::Owner, Method::PATCH, &path, Some(json!({ "value": value, "version": version }))).await;
        }
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    }

    /// A SQLite source with `umsatz (region TEXT, betrag REAL)` and a dashboard with a table, a
    /// stat and a text panel; answers the dashboard's id.
    async fn dashboard(&mut self, folder: Option<&str>) -> String {
        let dir = self.sources.path().to_string_lossy().to_string();
        self.server_setting("datasources.sqlite_dirs", json!([dir])).await;
        let path = self.sources.path().join("lager.db");
        let pool = sqlx::SqlitePool::connect(&kalzit::config::sqlite_url(&path)).await.unwrap();
        sqlx::raw_sql(
            "CREATE TABLE IF NOT EXISTS umsatz (region TEXT, betrag REAL); DELETE FROM umsatz; \
                       INSERT INTO umsatz VALUES ('Nord', 1234.5), ('Süd', 99.0);",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool.close().await;
        let body = json!({ "name": format!("Lager {}", uuid::Uuid::now_v7()), "kind": "sqlite",
                           "settings": { "path": path.to_string_lossy() } });
        let r = self.call(&Who::Owner, Method::POST, "/datasources", Some(body)).await;
        assert!(r.status.is_success(), "{}", r.body);
        let ds = r.body["id"].as_str().unwrap().to_string();
        let target = json!([{ "refId": "A", "datasourceId": ds, "query": { "sql": "SELECT region, betrag FROM umsatz ORDER BY region" } }]);
        let model = json!({ "schemaVersion": 2, "title": "Lagerbericht", "timeRange": { "from": "now-6h", "to": "now" },
            "panels": [
                { "id": "p1", "type": "table", "title": "Umsatz je Region", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 }, "targets": target },
                { "id": "p2", "type": "stat", "title": "Summe", "grid": { "x": 12, "y": 0, "w": 12, "h": 8 }, "targets": target },
                { "id": "p3", "type": "text", "title": "Hinweis", "grid": { "x": 0, "y": 8, "w": 24, "h": 4 },
                  "options": { "mode": "markdown", "content": "Zahlen vorläufig" } }
            ] });
        let mut body = json!({ "model": model });
        if let Some(folder) = folder {
            body["folderId"] = json!(folder);
        }
        let r = self.call(&Who::Owner, Method::POST, "/dashboards", Some(body)).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        r.body["id"].as_str().unwrap().to_string()
    }

    fn report_body(&self, dashboard: &str, recipients: Value) -> Value {
        json!({
            "name": "Lager täglich",
            "dashboardId": dashboard,
            "schedule": { "kind": "daily", "time": "10:00" },
            "timeZone": "Europe/Berlin",
            "formats": ["pdf", "csv"],
            "language": "de",
            "recipients": recipients,
        })
    }

    async fn create(&mut self, who: &Who, body: Value) -> Reply {
        self.call(who, Method::POST, "/reports", Some(body)).await
    }

    async fn run(&self, fake: &Fake) -> usize {
        worker::run_due(&self.state, fake).await.unwrap()
    }

    fn advance(&self, ms: i64) {
        self.clock.advance_ms(ms);
    }

    async fn runs(&mut self, report: &str) -> Vec<Value> {
        let r = self.call(&Who::Owner, Method::GET, &format!("/reports/{report}/runs"), None).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body["items"].as_array().unwrap().clone()
    }
}

fn reason(r: &Reply) -> &str {
    r.body["error"]["reason"].as_str().or_else(|| r.body["error"]["reason"]["code"].as_str()).unwrap_or_default()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scheduled_report_arrives_as_pdf_and_csv_at_its_time() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // 09:00 in Berlin now: the first run is today at 10:00.
    assert_eq!(r.body["nextRunAt"], json!(START + HOUR));
    assert_eq!(r.body["ownerId"], json!(owner_id));
    let fake = Fake::default();
    assert_eq!(t.run(&fake).await, 0, "not before its time");
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let mails = fake.take();
    assert_eq!(mails.len(), 1);
    let mail = &mails[0];
    assert_eq!(mail.to, "lea@example.de");
    assert_eq!(mail.subject, "Bericht: Lager täglich");
    assert!(mail.unsubscribe.is_none(), "members get no unsubscribe address");
    let links = addresses(&mail.html).into_iter().chain(addresses(&mail.text)).collect::<BTreeSet<_>>();
    let dashboard_page = format!("https://kalzit.test/dashboards/{dashboard}");
    assert_eq!(links, BTreeSet::from([dashboard_page.as_str()]), "members get the way to the dashboard alone");
    let names: Vec<&str> = mail.files.iter().map(|f| f.0.as_str()).collect();
    assert_eq!(names, ["Lager-t-glich.pdf", "Lager-t-glich.zip"]);
    assert!(mail.files[0].1.starts_with(b"%PDF-"));
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(mail.files[1].1.clone())).unwrap();
    assert_eq!(zip.len(), 2, "the table and the stat panel");
    let mut csv = String::new();
    std::io::Read::read_to_string(&mut zip.by_name("Umsatz-je-Region.csv").unwrap(), &mut csv).unwrap();
    assert_eq!(csv, "\u{feff}region;betrag\r\nNord;1234,5\r\nSüd;99\r\n");
    let runs = t.runs(&id).await;
    assert_eq!(runs[0]["status"], "ok", "{runs:?}");
    assert_eq!((runs[0]["sent"].as_i64(), runs[0]["scheduledFor"].as_i64()), (Some(1), Some(START + HOUR)));
    assert!(runs[0]["pages"].as_i64().unwrap() >= 1);
    // The next run is tomorrow at 10:00.
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["nextRunAt"], json!(START + HOUR + 24 * HOUR));
    assert_eq!(t.run(&fake).await, 0);
    // A whole day without a server: the missed time is recorded, never made up.
    t.advance(25 * HOUR + 30 * MINUTE);
    assert_eq!(t.run(&fake).await, 0);
    assert!(fake.take().is_empty());
    assert_eq!(t.runs(&id).await[0]["status"], "skipped");
    assert_eq!(t.runs(&id).await[0]["error"]["code"], "reports.missed");
    t.finish().await;
}

/// The PDF says under the panel, and the mail about the CSV file, that the values are hourly
/// averages; the file's columns stay as they are.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_report_says_which_values_are_not_raw() {
    let mut t = TestApp::new().await;
    let (url, _) = zabbix::serve().await;
    let source = json!({ "name": "Zabbix", "kind": "zabbix", "settings": { "url": url },
        "secrets": { "apiToken": "token-0123456789" } });
    let r = t.call(&Who::Owner, Method::POST, "/datasources", Some(source)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let ds = r.body["id"].as_str().unwrap().to_string();
    let target = json!([{ "refId": "A", "datasourceId": ds, "query": { "key": "load", "values": "trends" } }]);
    let model = json!({ "schemaVersion": 2, "title": "Server", "timeRange": { "from": "now-60d", "to": "now" },
        "panels": [{ "id": "p1", "type": "timeseries", "title": "Last",
            "grid": { "x": 0, "y": 0, "w": 12, "h": 8 }, "targets": target }] });
    let r = t.call(&Who::Owner, Method::POST, "/dashboards", Some(json!({ "model": model }))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let dashboard = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    let several = "Zu den Werten in den CSV-Dateien (Last): Mittelwerte je Stunde, keine Rohwerte.";
    let one = "Zu den Werten in der CSV-Datei (Last): Mittelwerte je Stunde, keine Rohwerte.";
    let one_en = "About the values in the CSV file (Last): Hourly averages, not raw values.";
    for (formats, one_file, language, line, wait) in [
        (json!(["pdf", "csv"]), false, "de", Some(several), HOUR),
        (json!(["pdf"]), false, "de", None, 24 * HOUR),
        (json!(["pdf", "csv"]), true, "de", Some(one), 24 * HOUR),
        (json!(["pdf", "csv"]), true, "en", Some(one_en), 24 * HOUR),
    ] {
        let mut body = t.report_body(&dashboard, json!([{ "userId": t.owner_id }]));
        body["formats"] = formats;
        body["csvOneFile"] = json!(one_file);
        body["language"] = json!(language);
        let r = t.create(&Who::Owner, body).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        t.advance(wait);
        assert_eq!(t.run(&fake).await, 1);
        let mails = fake.take();
        match line {
            Some(line) => assert!(mails[0].text.contains(line), "{}", mails[0].text),
            None => assert!(!mails[0].text.contains("CSV"), "{}", mails[0].text),
        }
        let pdf = lopdf::Document::load_mem(&mails[0].files[0].1).unwrap();
        let pages: Vec<u32> = pdf.get_pages().keys().copied().collect();
        let text: String = pdf.extract_text(&pages).unwrap().chars().filter(|c| !c.is_whitespace()).collect();
        let note = if language == "de" { "MittelwertejeStunde,keineRohwerte." } else { "Hourlyaverages,notrawvalues." };
        assert!(text.contains(note), "{text}");
        if line.is_some() {
            let csv = String::from_utf8(mails[0].files[1].1.clone()).unwrap();
            assert!(
                !csv.contains("Mittelwerte") && !csv.contains("averages"),
                "{}",
                csv.lines().next().unwrap_or_default()
            );
        }
        let id = r.body["id"].as_str().unwrap();
        let r = t.call(&Who::Owner, Method::DELETE, &format!("/reports/{id}"), None).await;
        assert!(r.status.is_success(), "{}", r.body);
    }
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_creators_rights_are_checked_at_every_run() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (editor_id, editor) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&editor, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // The owner changes the report; it keeps running with the creator's rights.
    let mut body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    body["version"] = json!(1);
    body["name"] = json!("Lager jeden Tag");
    let r = t.call(&Who::Owner, Method::PUT, &format!("/reports/{id}"), Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["ownerId"], json!(editor_id));
    let r = t.call(&Who::Owner, Method::PUT, &format!("/reports/{id}"), Some(body)).await;
    assert_eq!(r.status, StatusCode::CONFLICT, "an old version: {}", r.body);
    // The creator becomes a viewer: the report is suspended, nothing is sent.
    t.set_role(&editor_id, "viewer").await;
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    assert!(fake.take().is_empty());
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("suspended"), Some("reports.creator_no_permission"))
    );
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["suspended"]["code"], "reports.creator_no_permission", "{}", r.body);
    // The right comes back: the next time runs and the suspension ends.
    t.set_role(&editor_id, "editor").await;
    t.advance(24 * HOUR);
    assert_eq!(t.run(&fake).await, 1);
    assert_eq!(fake.take().len(), 1);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["suspended"], Value::Null);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn only_the_creator_or_an_admin_changes_sends_or_deletes_a_report() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let (_, ben) = t.person("Ben Kraus", "ben@example.de", "editor").await;
    let (_, ada) = t.person("Ada Admin", "ada@example.de", "admin").await;
    let r = t.create(&nora, t.report_body(&dashboard, json!([{ "userId": nora_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // Another editor sees the report but cannot change, send or delete it: it would keep
    // running and mailing with its creator's rights.
    let mut body = t.report_body(&dashboard, json!([{ "email": "ben@example.de" }]));
    body["version"] = json!(1);
    let r = t.call(&ben, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    for (method, path, payload) in [
        (Method::PUT, format!("/reports/{id}"), Some(body.clone())),
        (Method::POST, format!("/reports/{id}/send"), None),
        (Method::DELETE, format!("/reports/{id}"), None),
    ] {
        let r = t.call(&ben, method, &path, payload).await;
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{path}: {}", r.body);
        assert_eq!(reason(&r), "reports.not_owner", "{path}: {}", r.body);
    }
    // Stopping it is open to everyone who writes reports; starting it again is not.
    let r = t.call(&ben, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": 1 }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let paused = r.body["version"].as_i64().unwrap();
    let r = t.call(&ben, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": paused }))).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    assert_eq!(reason(&r), "reports.not_owner", "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(
        (r.body["name"].as_str(), r.body["version"].as_i64()),
        (Some("Lager täglich"), Some(paused)),
        "nothing else changed: {}",
        r.body
    );
    // The creator resumes it; an organization admin may change it, and it stays the creator's.
    let r = t.call(&nora, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": paused }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let mut body = t.report_body(&dashboard, json!([{ "userId": nora_id }]));
    body["version"] = r.body["version"].clone();
    body["name"] = json!("Lager jeden Tag");
    let r = t.call(&ada, Method::PUT, &format!("/reports/{id}"), Some(body)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["ownerId"], json!(nora_id));
    // The creator deletes it.
    let r = t.call(&nora, Method::DELETE, &format!("/reports/{id}"), None).await;
    assert_eq!(r.status, StatusCode::NO_CONTENT, "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn recipients_must_read_the_dashboard() {
    let mut t = TestApp::new().await;
    let r = t.call(&Who::Owner, Method::POST, "/folders", Some(json!({ "name": "Geheim", "restricted": true }))).await;
    assert!(r.status.is_success(), "{}", r.body);
    let folder = r.body["id"].as_str().unwrap().to_string();
    let secret = t.dashboard(Some(&folder)).await;
    let open = t.dashboard(None).await;
    let (viewer_id, _) = t.person("Ole Viewer", "ole@example.de", "viewer").await;
    let r = t.create(&Who::Owner, t.report_body(&secret, json!([{ "userId": viewer_id }]))).await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", r.body);
    assert_eq!(
        (r.body["error"]["field"].as_str(), reason(&r)),
        (Some("recipients"), "reports.recipient_no_access"),
        "{}",
        r.body
    );
    // Viewers receive reports of dashboards they can read.
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&open, json!([{ "userId": viewer_id }, { "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // A recipient who left is left out of the run and counted.
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{viewer_id}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    assert_eq!(mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(), ["lea@example.de"]);
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["skippedRecipients"].as_i64()), (Some("partial"), Some(1)), "{run}");
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pausing_always_works_and_resuming_checks_the_report() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let mut body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    body["panelIds"] = json!(["p1"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let version = r.body["version"].as_i64().unwrap();
    // The panel leaves the dashboard: the report could no longer be saved as it is.
    let d = t.call(&Who::Owner, Method::GET, &format!("/dashboards/{dashboard}"), None).await;
    let mut model = d.body["model"].clone();
    model["panels"].as_array_mut().unwrap().remove(0);
    let r = t
        .call(
            &Who::Owner,
            Method::PUT,
            &format!("/dashboards/{dashboard}"),
            Some(json!({ "model": model, "version": d.body["version"] })),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.body);
    // Viewers cannot pause, and a stale version answers with the current report.
    let viewer = t.as_role("viewer").await;
    let r = t.call(&viewer, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": version }))).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    let r = t
        .call(&Who::Owner, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": version + 7 })))
        .await;
    assert_eq!(r.status, StatusCode::CONFLICT, "{}", r.body);
    assert_eq!(r.body["error"]["code"], "version_conflict");
    assert_eq!(r.body["current"]["version"], version);
    // Pausing works all the same and rests the schedule.
    let r =
        t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": version }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!((r.body["paused"].as_bool(), r.body["nextRunAt"].is_null()), (Some(true), true), "{}", r.body);
    let paused = r.body["version"].as_i64().unwrap();
    assert_eq!(paused, version + 1);
    let fake = Fake::default();
    t.advance(2 * HOUR);
    assert_eq!(t.run(&fake).await, 0);
    // Resuming checks the report as a save would, and refuses it while the panel is gone.
    let r =
        t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": paused }))).await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", r.body);
    assert_eq!(reason(&r), "reports.panel_unknown", "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!((r.body["paused"].as_bool(), r.body["version"].as_i64()), (Some(true), Some(paused)), "{}", r.body);
    // With the whole dashboard it resumes and has a next run again.
    let mut whole = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    whole["formats"] = json!(["pdf"]);
    whole["paused"] = json!(true);
    whole["version"] = json!(paused);
    let r = t.call(&Who::Owner, Method::PUT, &format!("/reports/{id}"), Some(whole)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let saved = r.body["version"].as_i64().unwrap();
    let r =
        t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": saved }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!((r.body["paused"].as_bool(), r.body["nextRunAt"].is_i64()), (Some(false), true), "{}", r.body);
    let running = r.body["version"].as_i64().unwrap();
    // Both are in the audit log as changes of the report.
    let changes = |t: &TestApp| {
        let db = t.state.db.clone();
        async move {
            let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM audit_events WHERE action = 'report.updated'")
                .fetch_one(&db)
                .await
                .unwrap();
            n
        }
    };
    assert_eq!(changes(&t).await, 3, "pause, the save and resume");
    // Resuming a running report and pausing a paused one change nothing: the same version, no
    // audit entry, whatever version the caller names.
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": 1 }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!((r.body["paused"].as_bool(), r.body["version"].as_i64()), (Some(false), Some(running)), "{}", r.body);
    let r =
        t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": running }))).await;
    assert_eq!(r.body["version"].as_i64(), Some(running + 1), "{}", r.body);
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": 1 }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!((r.body["paused"].as_bool(), r.body["version"].as_i64()), (Some(true), Some(running + 1)), "{}", r.body);
    assert_eq!(changes(&t).await, 4, "only the pause that changed something");
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn resuming_drops_members_who_left_the_organization() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (viewer_id, _) = t.person("Ole Viewer", "ole@example.de", "viewer").await;
    let mut body = t.report_body(&dashboard, json!([{ "userId": viewer_id }, { "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let version = r.body["version"].as_i64().unwrap();
    let r =
        t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/pause"), Some(json!({ "version": version }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{viewer_id}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    // The member who left is in no run anyway: resuming drops them instead of refusing.
    let r = t
        .call(&Who::Owner, Method::POST, &format!("/reports/{id}/resume"), Some(json!({ "version": version + 1 })))
        .await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["paused"], false, "{}", r.body);
    let recipients = r.body["recipients"].as_array().unwrap();
    assert_eq!(recipients.len(), 1, "{}", r.body);
    assert_eq!(recipients[0]["userId"].as_str(), Some(owner_id.as_str()), "{}", r.body);
    let (summary,): (String,) = sqlx::query_as(
        "SELECT summary FROM audit_events WHERE action = 'report.updated' ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .fetch_one(&t.state.db)
    .await
    .unwrap();
    let summary: Value = serde_json::from_str(&summary).unwrap();
    assert_eq!(
        (summary["paused"].as_bool(), summary["recipientsRemoved"].as_i64()),
        (Some(false), Some(1)),
        "{summary}"
    );
    assert!(!summary.to_string().contains("ole@example.de"), "no address in the audit log: {summary}");
    // With nobody left to send to, resuming is refused like a save.
    let (other_id, _) = t.person("Ida Editor", "ida@example.de", "viewer").await;
    let mut body = t.report_body(&dashboard, json!([{ "userId": other_id }]));
    body["formats"] = json!(["pdf"]);
    body["paused"] = json!(true);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let alone = r.body["id"].as_str().unwrap().to_string();
    let version = r.body["version"].as_i64().unwrap();
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{other_id}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    let r = t
        .call(&Who::Owner, Method::POST, &format!("/reports/{alone}/resume"), Some(json!({ "version": version })))
        .await;
    assert_eq!(reason(&r), "reports.recipients_required", "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pause_and_resume_stay_inside_the_organization_and_the_readable_dashboards() {
    let mut t = TestApp::new().await;
    let r = t.call(&Who::Owner, Method::POST, "/folders", Some(json!({ "name": "Geheim", "restricted": true }))).await;
    assert!(r.status.is_success(), "{}", r.body);
    let folder = r.body["id"].as_str().unwrap().to_string();
    let secret = t.dashboard(Some(&folder)).await;
    let owner_id = t.owner_id.clone();
    let mut body = t.report_body(&secret, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let version = r.body["version"].as_i64().unwrap();
    // An editor who cannot read the dashboard: the report does not exist for them.
    let editor = t.as_role("editor").await;
    for action in ["pause", "resume"] {
        let r = t
            .call(&editor, Method::POST, &format!("/reports/{id}/{action}"), Some(json!({ "version": version })))
            .await;
        assert_eq!(r.status, StatusCode::NOT_FOUND, "{action}: {}", r.body);
    }
    // Another organization: its owner finds no report under this id.
    let r = t
        .raw(
            Method::POST,
            "/api/admin/orgs",
            Some(json!({ "name": "Andere GmbH", "ownerUserId": owner_id })),
            Some(&Who::Owner),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.body);
    let other = r.body["id"].as_str().unwrap().to_string();
    for action in ["pause", "resume"] {
        let path = format!("/api/orgs/{other}/reports/{id}/{action}");
        let r = t.raw(Method::POST, &path, Some(json!({ "version": version })), Some(&Who::Owner)).await;
        assert_eq!(r.status, StatusCode::NOT_FOUND, "{action}: {}", r.body);
    }
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!((r.body["paused"].as_bool(), r.body["version"].as_i64()), (Some(false), Some(version)), "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn outside_addresses_need_the_setting_and_can_unsubscribe() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let recipients = json!([{ "userId": owner_id }, { "email": "Partner@Example.com" }]);
    let r = t.create(&Who::Owner, t.report_body(&dashboard, recipients.clone())).await;
    assert_eq!(reason(&r), "reports.external_not_allowed", "{}", r.body);
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    t.org_setting("reports.external_domains", json!(["partner.example"])).await;
    let r = t.create(&Who::Owner, t.report_body(&dashboard, recipients.clone())).await;
    assert_eq!(reason(&r), "reports.external_domain_not_allowed", "{}", r.body);
    t.org_setting("reports.external_domains", json!([])).await;
    let r = t.create(&Who::Owner, t.report_body(&dashboard, recipients)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    assert_eq!(r.body["recipients"][1]["email"], "partner@example.com");
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    let outside = mails.iter().find(|m| m.to == "partner@example.com").expect("the outside address got it");
    let link = outside.unsubscribe.clone().expect("a one-click unsubscribe");
    assert!(link.starts_with("https://kalzit.test/api/reports/unsubscribe/"), "{link}");
    assert!(!link.contains("partner"), "the address is not in the link");
    let links = addresses(&outside.html).into_iter().chain(addresses(&outside.text)).collect::<BTreeSet<_>>();
    assert_eq!(links, BTreeSet::from([link.as_str()]), "the way out and no link into Kalzit");
    let path = link.trim_start_matches("https://kalzit.test");
    let r = t.raw(Method::GET, path, None, None).await;
    assert_eq!(r.status, StatusCode::OK);
    assert!(String::from_utf8_lossy(&r.bytes).contains("<form method=\"post\""));
    let r = t.raw(Method::POST, path, None, None).await;
    assert_eq!(r.status, StatusCode::OK);
    let r = t.raw(Method::POST, &format!("{path}x"), None, None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "a token that does not hold");
    // From now on the address is left out.
    t.advance(24 * HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    assert_eq!(mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(), ["lea@example.de"]);
    assert_eq!(t.runs(&id).await[0]["skippedRecipients"], 1);
    // Turned off again: outside addresses are left out of the runs too.
    let summaries: Vec<(String,)> = sqlx::query_as("SELECT summary FROM audit_events WHERE action LIKE 'report.%'")
        .fetch_all(&t.state.db)
        .await
        .unwrap();
    assert!(!summaries.is_empty() && summaries.iter().all(|(s,)| !s.contains("partner@")), "{summaries:?}");
    t.finish().await;
}

/// Addresses need `users:read`, as in the lists of a team: without it members go by name and
/// outside addresses are shortened, and a report saved as it was read keeps every recipient.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn recipients_show_addresses_only_with_users_read_and_stay_through_a_save() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    let role = json!({ "name": "Berichte", "permissions": ["dashboards:read", "reports:read", "reports:write"] });
    let r = t.call(&Who::Owner, Method::POST, "/roles", Some(role)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let role = r.body["id"].as_str().unwrap().to_string();
    let (_, rita) = t.person("Rita Bericht", "rita@example.de", &role).await;

    // Two addresses that read the same once shortened.
    let mut body = t.report_body(
        &dashboard,
        json!([{ "userId": owner_id }, { "email": "partner@example.com" }, { "email": "paula@example.com" }]),
    );
    body["formats"] = json!(["pdf"]);
    let r = t.create(&rita, body.clone()).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let path = format!("/reports/{}", r.body["id"].as_str().unwrap());
    let shown = |report: &Value| {
        let list = report["recipients"].as_array().unwrap();
        assert_eq!(list.len(), 3, "{report}");
        assert_eq!((list[0]["name"].as_str(), list[0]["email"].as_str()), (Some("Lea Hoffmann"), Some("")), "{report}");
        for outside in &list[1..] {
            assert_eq!(outside["email"], "p…@example.com", "{report}");
        }
        assert_ne!(list[1]["key"], list[2]["key"], "{report}");
        for address in ["lea@", "partner", "paula"] {
            assert!(!report.to_string().contains(address), "{address}: {report}");
        }
    };
    shown(&r.body);
    let r = t.call(&rita, Method::GET, "/reports", None).await;
    shown(&r.body["items"][0]);
    let read = t.call(&rita, Method::GET, &path, None).await.body;
    shown(&read);

    // Saved as the form sends it: members by account, outside addresses by their key.
    let keys = [read["recipients"][1]["key"].clone(), read["recipients"][2]["key"].clone()];
    body["name"] = json!("Lager neu");
    body["recipients"] = json!([{ "userId": owner_id }, { "key": keys[0] }, { "key": keys[1] }]);
    body["version"] = read["version"].clone();
    let r = t.call(&rita, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    shown(&r.body);
    let r = t.call(&rita, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.body["error"]["code"], "version_conflict", "{}", r.body);
    shown(&r.body["current"]);
    for action in ["pause", "pause", "resume", "resume"] {
        let version = t.call(&rita, Method::GET, &path, None).await.body["version"].clone();
        let send = Some(json!({ "version": version }));
        let r = t.call(&rita, Method::POST, &format!("{path}/{action}"), send).await;
        assert_eq!(r.status, StatusCode::OK, "{action}: {}", r.body);
        shown(&r.body);
    }
    let whole = t.call(&Who::Owner, Method::GET, &path, None).await.body;
    let addresses: Vec<_> = whole["recipients"].as_array().unwrap().iter().map(|r| r["email"].clone()).collect();
    assert_eq!(addresses, ["lea@example.de", "partner@example.com", "paula@example.com"], "{whole}");
    assert!(whole["recipients"].as_array().unwrap().iter().all(|r| r.get("key").is_none()), "{whole}");

    // One taken off with its key; the other stays. A key counts only on its own report.
    body["recipients"] = json!([{ "userId": owner_id }, { "key": keys[1] }]);
    body["version"] = whole["version"].clone();
    let r = t.call(&rita, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let whole = t.call(&Who::Owner, Method::GET, &path, None).await.body;
    assert_eq!(whole["recipients"].as_array().unwrap().len(), 2, "{whole}");
    assert_eq!(whole["recipients"][1]["email"], "paula@example.com", "{whole}");
    // An older form that still names the removed one hears of the newer version.
    body["recipients"] = json!([{ "key": keys[0] }]);
    let r = t.call(&rita, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.body["error"]["code"], "version_conflict", "{}", r.body);
    body["version"] = whole["version"].clone();
    let r = t.call(&rita, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(reason(&r), "reports.recipient_unknown", "{}", r.body);
    body.as_object_mut().unwrap().remove("version");
    body["recipients"] = json!([{ "key": keys[1] }]);
    let r = t.create(&rita, body).await;
    assert_eq!(reason(&r), "reports.recipient_unknown", "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_failed_run_is_tried_once_more_then_the_creator_hears_of_it() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (other_id, _) = t.person("Ole Berg", "ole@example.de", "viewer").await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": other_id }]))).await;
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    fake.down.store(true, Ordering::SeqCst);
    fake.reachable.lock().unwrap().push("lea@example.de".into());
    t.advance(HOUR);
    t.run(&fake).await;
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["attempt"].as_i64()), (Some("queued"), Some(2)), "{run}");
    assert!(fake.take().is_empty());
    t.advance(4 * MINUTE);
    assert_eq!(t.run(&fake).await, 0, "not before five minutes");
    t.advance(MINUTE);
    assert_eq!(t.run(&fake).await, 1);
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["sent"].as_i64()), (Some("failed"), Some(0)), "{run}");
    // Only the creator hears of it, once a day.
    let mails = fake.take();
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].to, "lea@example.de");
    assert!(mails[0].subject.starts_with("Bericht nicht gesendet"), "{}", mails[0].subject);
    assert!(mails[0].files.is_empty());
    let _ = owner_id;
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    t.run(&fake).await;
    t.advance(5 * MINUTE);
    t.run(&fake).await;
    assert!(fake.take().is_empty(), "no second failure mail the same day");
    t.finish().await;
}

/// A run that ends unexpectedly is recorded as failed, once and for good, and the other reports
/// that are due still go out.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_run_that_ends_unexpectedly_fails_and_the_others_go_out() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (other_id, _) = t.person("Ole Berg", "ole@example.de", "viewer").await;
    let owner_id = t.owner_id.clone();
    let mut ids = Vec::new();
    for recipient in [&other_id, &owner_id] {
        let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": recipient }]))).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        ids.push(r.body["id"].as_str().unwrap().to_string());
    }
    let fake = Fake::default();
    fake.panics.lock().unwrap().push("ole@example.de".into());
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 2);
    let run = &t.runs(&ids[0]).await[0];
    assert_eq!(
        (run["status"].as_str(), run["attempt"].as_i64(), run["error"]["code"].as_str()),
        (Some("failed"), Some(1), Some("reports.internal")),
        "{run}"
    );
    assert!(!run.to_string().contains("innere Einzelheit"), "the cause stays in the server log: {run}");
    let run = &t.runs(&ids[1]).await[0];
    assert_eq!(run["status"], "ok", "{run}");
    // The other report, and the failure mail to the creator.
    let mails = fake.take();
    assert_eq!(mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(), ["lea@example.de"; 2], "{mails:?}");
    assert_eq!(mails.iter().filter(|m| m.subject.starts_with("Bericht nicht gesendet")).count(), 1, "{mails:?}");
    // Also a worker that starts later, past the lease, leaves it alone.
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 0);
    assert_eq!(t.runs(&ids[0]).await.len(), 1);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn permissions_caps_preview_and_audit() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let viewer = t.as_role("viewer").await;
    for (method, path) in [(Method::GET, "/reports"), (Method::GET, "/reports/status")] {
        let r = t.call(&viewer, method, path, None).await;
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{path}: {}", r.body);
    }
    let r = t.create(&viewer, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN);
    // Bad bodies.
    let mut bad = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    bad["schedule"] = json!({ "kind": "cron", "expression": "* * * * *" });
    assert_eq!(reason(&t.create(&Who::Owner, bad).await), "reports.schedule_too_frequent");
    let mut bad = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    bad["timeZone"] = json!("Mars/Olympus");
    assert_eq!(reason(&t.create(&Who::Owner, bad).await), "reports.time_zone_invalid");
    let mut bad = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    bad["panelIds"] = json!(["nope"]);
    assert_eq!(reason(&t.create(&Who::Owner, bad).await), "reports.panel_unknown");
    // Caps.
    t.server_setting("reports.max_recipients", json!(1)).await;
    let two = t.report_body(&dashboard, json!([{ "userId": owner_id }, { "email": "a@example.com" }]));
    assert_eq!(reason(&t.create(&Who::Owner, two).await), "reports.too_many_recipients");
    t.server_setting("reports.max_reports_per_org", json!(1)).await;
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(reason(&r), "reports.too_many", "{}", r.body);
    t.server_setting("reports.max_runs_per_org_hour", json!(1)).await;
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    assert_eq!(r.body["run"]["status"], "queued");
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!(r.status, StatusCode::TOO_MANY_REQUESTS, "{}", r.body);
    let fake = Fake::default();
    assert_eq!(t.run(&fake).await, 1);
    assert_eq!(fake.take().len(), 1);
    // Preview: a PDF file, nothing stored or sent.
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(t.report_body(&dashboard, json!([])))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", String::from_utf8_lossy(&r.bytes));
    assert_eq!(r.headers[header::CONTENT_TYPE], "application/pdf");
    assert!(r.bytes.starts_with(b"%PDF-"));
    // Off: no sending, no preview, the schedule rests.
    t.server_setting("reports.enabled", json!(false)).await;
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!(reason(&r), "reports.disabled");
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 0);
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/reports/{id}"), None).await;
    assert_eq!(r.status, StatusCode::NO_CONTENT);
    let actions: Vec<(String,)> =
        sqlx::query_as("SELECT action FROM audit_events WHERE action LIKE 'report.%' ORDER BY created_at, id")
            .fetch_all(&t.state.db)
            .await
            .unwrap();
    let actions: Vec<&str> = actions.iter().map(|a| a.0.as_str()).collect();
    assert_eq!(actions, ["report.created", "report.sent_now", "report.deleted"]);
    // The history goes after its retention.
    let (left,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM report_runs").fetch_one(&t.state.db).await.unwrap();
    assert_eq!(left, 0, "runs go with their report");
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn runs_past_the_retention_are_deleted() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    assert_eq!(t.runs(&id).await.len(), 1);
    t.server_setting("reports.history_retention_days", json!(1)).await;
    t.advance(2 * 24 * HOUR);
    worker::purge(&t.state).await.unwrap();
    let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM report_runs WHERE status <> 'skipped'")
        .fetch_one(&t.state.db)
        .await
        .unwrap();
    assert_eq!(n, 0);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn only_recipients_with_export_rights_get_the_csv_files() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (viewer_id, _) = t.person("Ole Viewer", "ole@example.de", "viewer").await;
    let owner_id = t.owner_id.clone();
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    // An address of an account goes by the account.
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "email": "OLE@example.de" }]))).await;
    assert_eq!(
        (r.body["error"]["field"].as_str(), reason(&r)),
        (Some("recipients"), "reports.recipient_is_account"),
        "{}",
        r.body
    );
    let recipients = json!([{ "userId": owner_id }, { "userId": viewer_id }, { "email": "partner@example.com" }]);
    let r = t.create(&Who::Owner, t.report_body(&dashboard, recipients)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    let files = |to: &str| -> Vec<String> {
        mails.iter().find(|m| m.to == to).unwrap().files.iter().map(|f| f.0.clone()).collect()
    };
    assert_eq!(files("lea@example.de"), ["Lager-t-glich.pdf", "Lager-t-glich.zip"]);
    assert_eq!(files("ole@example.de"), ["Lager-t-glich.pdf"], "a viewer has no data:export");
    assert_eq!(files("partner@example.com"), ["Lager-t-glich.pdf"], "outside addresses never get CSV files");
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["csvWithheld"].as_i64()), (Some("ok"), Some(2)), "{run}");
    // An outside address stays one when it gets an account elsewhere on the server.
    let r = t
        .raw(
            Method::POST,
            "/api/admin/users",
            Some(json!({ "name": "Partner", "email": "partner@example.com", "password": PASSWORD })),
            Some(&Who::Owner),
        )
        .await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    t.advance(24 * HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    let partner = mails.iter().find(|m| m.to == "partner@example.com").expect("the outside address got it");
    assert!(partner.unsubscribe.is_some() && partner.files.len() == 1, "the PDF, as before");
    assert_eq!(t.runs(&id).await[0]["skippedRecipients"], 0);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unsubscribe_links_hold_across_a_rotation_of_the_secrets_key() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    let r = t
        .create(
            &Who::Owner,
            t.report_body(&dashboard, json!([{ "userId": owner_id }, { "email": "partner@example.com" }])),
        )
        .await;
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    let link = fake.take().into_iter().find_map(|m| m.unsubscribe).unwrap();
    let path = link.trim_start_matches("https://kalzit.test").to_string();
    // The server stops, the key is rotated, a server starts with the new key.
    let config = (*t.state.config).clone();
    let TestApp { app, state, dir, sources, schema, clock, .. } = t;
    drop(app);
    state.close().await;
    drop(state);
    let rotation = kalzit::secrets::rotate(&config).await.unwrap();
    assert!(rotation.reencrypted > 0 || !rotation.key_id.is_empty());
    let pool = kalzit::db::connect(&config.database_url(), 4).await.unwrap();
    let restarted = AppState::new(config, pool, clock.clone(), None).await.unwrap();
    let peer: SocketAddr = "127.0.0.1:50000".parse().unwrap();
    let app = router(restarted.clone()).layer(MockConnectInfo(peer));
    let req = Request::builder()
        .method(Method::POST)
        .uri(&path)
        .header(header::HOST, "kalzit.test")
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM report_unsubscribes WHERE report_id = $1")
        .bind(&id)
        .fetch_one(&restarted.db)
        .await
        .unwrap();
    assert_eq!(n, 1, "the address is left out from now on");
    drop(app);
    common::Finish::new(restarted, dir).with_schema(schema).finish().await;
    common::remove_dir(sources);
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_organization_may_turn_reports_off() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    let id = r.body["id"].as_str().unwrap().to_string();
    t.org_setting("reports.org_enabled", json!(false)).await;
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!(reason(&r), "reports.disabled");
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(t.report_body(&dashboard, json!([])))).await;
    assert_eq!(reason(&r), "reports.disabled");
    let r = t.call(&Who::Owner, Method::GET, "/reports/status", None).await;
    assert_eq!(r.body["enabled"], false);
    assert_eq!(r.body["panelOutcome"], true);
    assert_eq!(r.body["testRun"], true);
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 0);
    assert!(fake.take().is_empty());
    t.finish().await;
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_run_refused_for_every_recipient_fails_and_tells_the_creator() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (other_id, _) = t.person("Ole Berg", "ole@example.de", "editor").await;
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": other_id }]))).await;
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    fake.refused.lock().unwrap().push("ole@example.de".into());
    t.advance(HOUR);
    t.run(&fake).await;
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("failed"), Some("reports.all_refused")),
        "{run}"
    );
    let mails = fake.take();
    assert_eq!(
        mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(),
        ["lea@example.de"],
        "only the creator hears of it"
    );
    t.finish().await;
}

/// A run that fails on a panel's query keeps the code and the id of the server log line in its
/// history, never the source's own error text: whoever reads the runs, the PDF or the failure
/// mail need not have rights on the source.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_failed_query_keeps_the_source_error_in_the_server_log() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let path = t.sources.path().join("lager.db");
    let pool = sqlx::SqlitePool::connect(&kalzit::config::sqlite_url(&path)).await.unwrap();
    sqlx::raw_sql("DROP TABLE umsatz").execute(&pool).await.unwrap();
    pool.close().await;
    let owner_id = t.owner_id.clone();
    let body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    // The preview still draws the draft, and its outcome says a run would make nothing (D5).
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview?outcome=true", Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["outcome"]["made"], json!(false), "{}", r.body);
    assert_eq!(r.body["outcome"]["panels"][0]["result"], "failed", "{}", r.body);
    assert!(r.body["pdf"].as_str().is_some_and(|pdf| !pdf.is_empty()), "{}", r.body);
    assert!(!r.body["outcome"].to_string().contains("no such table"), "{}", r.body);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    t.advance(5 * MINUTE);
    t.run(&fake).await;
    let run = &t.runs(&id).await[0];
    assert_eq!(run["status"].as_str(), Some("failed"), "{run}");
    assert_eq!(run["error"]["code"].as_str(), Some("datasource_error"), "{run}");
    let message = run["error"]["message"].as_str().unwrap_or_default();
    assert!(message.contains("the query failed; the server log names the cause under "), "{run}");
    // The outcome names the panels that stopped the run; nothing was made (Redesign089 D5).
    let outcome = &run["outcome"];
    assert_eq!(outcome["made"], json!(false), "{run}");
    let results: Vec<(&str, &str)> = outcome["panels"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p["panelId"].as_str().unwrap(), p["result"].as_str().unwrap()))
        .collect();
    assert_eq!(results, [("p1", "failed"), ("p2", "failed"), ("p3", "included")], "{run}");
    assert_eq!(outcome["panels"][0]["reason"]["code"], "datasource_error", "{run}");
    for leak in ["umsatz", "no such table"] {
        assert!(!run.to_string().contains(leak), "{leak} in {run}");
    }
    for mail in fake.take() {
        assert!(!mail.text.contains("no such table"), "{}", mail.text);
    }
    t.finish().await;
}

/// Redesign089 D5: the preview and every run say per panel whether the PDF draws it, which CSV
/// files hold its tables and why something is missing; the run keeps it, never a value.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn preview_and_runs_say_what_each_panel_came_to() {
    use base64::Engine;
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview?outcome=true", Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.headers[header::CONTENT_TYPE], "application/json");
    let pdf = base64::engine::general_purpose::STANDARD.decode(r.body["pdf"].as_str().unwrap()).unwrap();
    assert!(pdf.starts_with(b"%PDF-"));
    assert!(r.body["pages"].as_i64().unwrap() >= 1 && r.body["attachmentBytes"].as_i64().unwrap() > pdf.len() as i64);
    let outcome = &r.body["outcome"];
    assert_eq!(
        (outcome["made"].clone(), outcome["pdfFile"].clone(), outcome["csvFile"].clone()),
        (json!(true), json!("Lager-t-glich.pdf"), json!("Lager-t-glich.zip")),
        "{outcome}"
    );
    let expected = json!([
        { "panelId": "p1", "title": "Umsatz je Region", "result": "included", "pdf": true,
          "csv": ["Umsatz-je-Region.csv"], "reason": null },
        { "panelId": "p2", "title": "Summe", "result": "included", "pdf": true, "csv": ["Summe.csv"], "reason": null },
        { "panelId": "p3", "title": "Hinweis", "result": "included", "pdf": true, "csv": [], "reason": null },
    ]);
    assert_eq!(outcome["panels"], expected, "{outcome}");
    for leak in ["Nord", "1234", "vorläufig"] {
        assert!(!outcome.to_string().contains(leak), "{leak} in {outcome}");
    }
    // Without the parameter the preview stays the PDF file itself.
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(body.clone())).await;
    assert_eq!(r.headers[header::CONTENT_TYPE], "application/pdf");
    // Some panels and the PDF only: the outcome names just those, and no CSV file is planned.
    let mut only = body.clone();
    only["panelIds"] = json!(["p1"]);
    only["formats"] = json!(["pdf"]);
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview?outcome=true", Some(only)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["outcome"]["csvFile"], Value::Null);
    assert_eq!(r.body["outcome"]["panels"].as_array().unwrap().len(), 1);
    assert_eq!(r.body["outcome"]["panels"][0]["csv"], json!([]), "a PDF-only report plans no CSV");
    // Previews need reports:write, as before.
    let viewer = t.as_role("viewer").await;
    let r = t.call(&viewer, Method::POST, "/reports/preview?outcome=true", Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    // A run keeps the same outcome with its files.
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    assert_eq!(fake.take().len(), 1);
    let run = &t.runs(&id).await[0];
    assert_eq!(run["status"], "ok", "{run}");
    assert_eq!(run["outcome"]["made"], json!(true), "{run}");
    assert_eq!(run["outcome"]["csvFile"], "Lager-t-glich.zip", "{run}");
    assert_eq!(run["outcome"]["panels"], expected, "{run}");
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["lastRun"]["outcome"]["panels"], expected, "{}", r.body);
    t.finish().await;
}

/// `csvOneFile`: the queries of a panel, and of several panels, in one CSV file; preview and run name
/// that one file for every panel.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn all_queries_come_in_one_csv_file_when_the_report_says_so() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    // The first panel gets a second query with a column of its own and one named like the query's.
    let path = format!("/dashboards/{dashboard}");
    let d = t.call(&Who::Owner, Method::GET, &path, None).await;
    let mut model = d.body["model"].clone();
    let ds = model["panels"][0]["targets"][0]["datasourceId"].clone();
    let sql = "SELECT '=1+1' AS region, 'viel' AS betrag, 7 AS Abfrage UNION ALL SELECT 'Ost', NULL, 8 ORDER BY 3";
    let second = json!({ "refId": "Vorjahr", "datasourceId": ds, "query": { "sql": sql } });
    let empty = json!({ "refId": "C", "datasourceId": ds, "query": { "sql": "SELECT region AS leer FROM umsatz WHERE 1 = 0" } });
    model["panels"][0]["targets"].as_array_mut().unwrap().extend([second, empty]);
    let r =
        t.call(&Who::Owner, Method::PUT, &path, Some(json!({ "model": model, "version": d.body["version"] }))).await;
    assert!(r.status.is_success(), "{}", r.body);

    let mut body = t.report_body(&dashboard, json!([{ "userId": t.owner_id }]));
    body["panelIds"] = json!(["p1"]);
    body["csvOneFile"] = json!(true);
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview?outcome=true", Some(body.clone())).await;
    assert_eq!(r.body["outcome"]["csvFile"], "Lager-t-glich.csv", "{}", r.body["outcome"]);
    assert_eq!(r.body["outcome"]["panels"][0]["csv"], json!(["Lager-t-glich.csv"]), "{}", r.body["outcome"]);
    let r = t.create(&Who::Owner, body.clone()).await;
    assert_eq!((r.status, &r.body["csvOneFile"]), (StatusCode::CREATED, &json!(true)), "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let files = fake.take().remove(0).files;
    let names: Vec<&str> = files.iter().map(|f| f.0.as_str()).collect();
    assert_eq!(names, ["Lager-t-glich.pdf", "Lager-t-glich.csv"], "no zip");
    let csv = String::from_utf8(files[1].1.clone()).unwrap();
    let (header, rows) = csv.trim_start_matches('\u{feff}').split_once("\r\n").unwrap();
    assert_eq!(header, "Abfrage 2;region;betrag;Abfrage;leer");
    assert_eq!(rows, "A;Nord;1234,5;;\r\nA;Süd;99;;\r\nVorjahr;'=1+1;viel;7;\r\nVorjahr;Ost;;8;\r\n");
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["outcome"]["csvFile"].as_str()), (Some("ok"), Some("Lager-t-glich.csv")));

    // Every panel: each row names its panel too, and the text panel is in no file.
    let mut all = body.clone();
    all["panelIds"] = Value::Null;
    all["language"] = json!("en");
    all["version"] = json!(1);
    let report = format!("/reports/{id}");
    let r = t.call(&Who::Owner, Method::PUT, &report, Some(all.clone())).await;
    assert_eq!((r.status, &r.body["csvOneFile"]), (StatusCode::OK, &json!(true)), "{}", r.body);
    t.advance(24 * HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let files = fake.take().remove(0).files;
    let csv = String::from_utf8(files[1].1.clone()).unwrap();
    assert!(
        csv.starts_with("\u{feff}Panel,Query,region,betrag,Abfrage,leer\r\nUmsatz je Region,A,Nord,1234.5,,\r\n"),
        "{csv}"
    );
    assert!(csv.ends_with("Summe,A,Nord,1234.5,,\r\nSumme,A,Süd,99,,\r\n"), "{csv}");
    let csvs: Vec<Value> =
        t.runs(&id).await[0]["outcome"]["panels"].as_array().unwrap().iter().map(|p| p["csv"].clone()).collect();
    assert_eq!(csvs, [json!(["Lager-t-glich.csv"]), json!(["Lager-t-glich.csv"]), json!([])]);

    // Pausing and resuming keep the choice; a report without CSV files has none to keep.
    for action in ["pause", "resume"] {
        let version = t.call(&Who::Owner, Method::GET, &report, None).await.body["version"].clone();
        let r =
            t.call(&Who::Owner, Method::POST, &format!("{report}/{action}"), Some(json!({ "version": version }))).await;
        assert_eq!((r.status, &r.body["csvOneFile"]), (StatusCode::OK, &json!(true)), "{action}: {}", r.body);
    }
    all["formats"] = json!(["pdf"]);
    all["version"] = t.call(&Who::Owner, Method::GET, &report, None).await.body["version"].clone();
    let r = t.call(&Who::Owner, Method::PUT, &report, Some(all)).await;
    assert_eq!((r.status, &r.body["csvOneFile"]), (StatusCode::OK, &json!(false)), "{}", r.body);
    // The audit log names the choice only for a report that has CSV files.
    for (action, one) in [("report.created", Some(true)), ("report.updated", None)] {
        let sql = "SELECT summary FROM audit_events WHERE action = $1 ORDER BY created_at DESC, id DESC LIMIT 1";
        let text: String = sqlx::query_scalar(sql).bind(action).fetch_one(&t.state.db).await.unwrap();
        let summary: Value = serde_json::from_str(&text).unwrap();
        let formats = if one.is_some() { json!(["pdf", "csv"]) } else { json!(["pdf"]) };
        assert_eq!(summary["formats"], formats, "{action}: {text}");
        assert_eq!(summary.get("csvOneFile").and_then(Value::as_bool), one, "{action}: {text}");
    }
    let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM report_csv_options").fetch_one(&t.state.db).await.unwrap();
    assert_eq!(left, 0);
    t.finish().await;
}

/// What the release before (0.9.1) does with a report that has the option: it reads and writes
/// `reports` only, where nothing is new to it. The option holds until then, counts for nothing while
/// the report has no CSV files, and goes with the report.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_release_before_reads_changes_and_deletes_a_report_with_one_csv_file() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let mut body = t.report_body(&dashboard, json!([{ "userId": t.owner_id }]));
    body["csvOneFile"] = json!(true);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let stored: String = sqlx::query_scalar("SELECT formats FROM reports").fetch_one(&t.state.db).await.unwrap();
    assert_eq!(stored, r#"["pdf","csv"]"#, "only what 0.9.1 knows");
    let path = format!("/reports/{id}");
    for (formats, one) in [(r#"["pdf"]"#, false), (r#"["csv"]"#, true)] {
        sqlx::query("UPDATE reports SET formats = $1").bind(formats).execute(&t.state.db).await.unwrap();
        let r = t.call(&Who::Owner, Method::GET, &path, None).await;
        assert_eq!(r.body["csvOneFile"], json!(one), "{formats}: {}", r.body);
    }
    sqlx::query("DELETE FROM reports WHERE id = $1").bind(&id).execute(&t.state.db).await.unwrap();
    let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM report_csv_options").fetch_one(&t.state.db).await.unwrap();
    assert_eq!(left, 0);
    t.finish().await;
}

/// One CSV file larger than a mail may be: the run fails, says so and sends nothing.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_csv_file_too_large_for_a_mail_fails_the_run() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let mut body = t.report_body(&dashboard, json!([{ "userId": t.owner_id }]));
    body["csvOneFile"] = json!(true);
    body["formats"] = json!(["csv"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    t.server_setting("reports.max_attachment_bytes", json!(1_048_576)).await;
    // Rows of about 80 bytes in the results and in the file, twice over: more than the mail, less
    // than what a report may hold.
    t.sql(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 9000) \
         INSERT INTO umsatz SELECT printf('%080d', i), i FROM n",
    )
    .await;
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str(), run["outcome"]["csvFile"].as_str()),
        (Some("failed"), Some("reports.attachment_too_large"), Some("Lager-t-glich.csv")),
        "{run}"
    );
    // This message, not the one with the size of finished files: writing stopped at the limit.
    assert_eq!(
        run["error"]["message"], "the one CSV file takes more than the 1048576 bytes a report mail may carry",
        "{run}"
    );
    assert!(fake.take().iter().all(|mail| mail.files.is_empty()), "only the creator hears of it");
    t.finish().await;
}

/// A failed "All" options query is kept the same way: the run names the failed "All" and a log
/// id, never the source's words.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_failed_all_options_query_keeps_the_source_error_in_the_server_log() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let d = t.call(&Who::Owner, Method::GET, &format!("/dashboards/{dashboard}"), None).await;
    let mut model = d.body["model"].clone();
    let ds = model["panels"][0]["targets"][0]["datasourceId"].clone();
    model["variables"] = json!([
        { "name": "region", "type": "query", "datasourceId": ds, "query": { "sql": "SELECT region FROM geheim_regionen" },
          "multi": true, "includeAll": true, "current": "$__all" }
    ]);
    let target = json!([{ "refId": "A", "datasourceId": ds,
                          "query": { "sql": "SELECT region, betrag FROM umsatz WHERE region IN ($region)" } }]);
    model["panels"][0]["targets"] = target.clone();
    model["panels"][1]["targets"] = target;
    let r = t
        .call(
            &Who::Owner,
            Method::PUT,
            &format!("/dashboards/{dashboard}"),
            Some(json!({ "model": model, "version": d.body["version"] })),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.body);
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    t.advance(5 * MINUTE);
    t.run(&fake).await;
    let run = &t.runs(&id).await[0];
    assert_eq!(run["status"].as_str(), Some("failed"), "{run}");
    assert_eq!(run["error"]["code"].as_str(), Some("variables.all_options_failed"), "{run}");
    let message = run["error"]["message"].as_str().unwrap_or_default();
    // The run names the panel first: "panel <title>: the query failed; ...".
    assert!(message.contains(": the query failed; the server log names the cause under "), "{run}");
    let log_id = message.rsplit(' ').next().unwrap_or_default();
    assert!(!log_id.is_empty() && !log_id.contains(';'), "{run}");
    for leak in ["geheim_regionen", "no such table"] {
        assert!(!run.to_string().contains(leak), "{leak} in {run}");
    }
    for mail in fake.take() {
        for leak in ["geheim_regionen", "no such table"] {
            assert!(!mail.text.contains(leak), "{leak} in {}", mail.text);
        }
    }
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scheduled_runs_waiting_too_long_are_skipped() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    let id = r.body["id"].as_str().unwrap().to_string();
    // A run queued at its time, then held up (another server led and stopped, say).
    sqlx::query(
        "INSERT INTO report_runs (id, org_id, report_id, trigger_kind, scheduled_for, status, attempt, not_before, created_at) \
         VALUES ($1, $2, $3, 'schedule', $4, 'queued', 1, $4, $4)",
    )
    .bind(uuid::Uuid::now_v7().to_string())
    .bind(&t.org)
    .bind(&id)
    .bind(START - 20 * MINUTE)
    .execute(&t.state.db)
    .await
    .unwrap();
    let fake = Fake::default();
    assert_eq!(t.run(&fake).await, 0);
    assert!(fake.take().is_empty());
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("skipped"), Some("reports.queue_late")),
        "{run}"
    );
    t.finish().await;
}

/// A report whose values pick another source of a data source variable checks that pick as a
/// share does: when it is saved, and at every run, where a pick gone to the trash suspends it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_report_holds_on_to_the_source_its_values_pick() {
    let mut t = TestApp::new().await;
    let dir = t.sources.path().to_string_lossy().to_string();
    t.server_setting("datasources.sqlite_dirs", json!([dir])).await;
    let path = t.sources.path().join("quellen.db");
    let pool = sqlx::SqlitePool::connect(&kalzit::config::sqlite_url(&path)).await.unwrap();
    sqlx::raw_sql("CREATE TABLE umsatz (region TEXT); INSERT INTO umsatz VALUES ('Nord');")
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
    let source = |name: &str| json!({ "name": name, "kind": "sqlite", "settings": { "path": path.to_string_lossy() } });
    let r = t.call(&Who::Owner, Method::POST, "/datasources", Some(source("Produktion"))).await;
    let main = r.body["id"].as_str().unwrap().to_string();
    let r = t.call(&Who::Owner, Method::POST, "/datasources", Some(source("Staging"))).await;
    let other = r.body["id"].as_str().unwrap().to_string();
    let model = json!({ "schemaVersion": 2, "title": "Quellen", "timeRange": { "from": "now-6h", "to": "now" },
        "variables": [ { "name": "quelle", "type": "datasource", "datasourceKind": "sqlite", "current": main } ],
        "panels": [ { "id": "p1", "type": "table", "title": "Regionen", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                      "targets": [ { "refId": "A", "datasourceId": "$quelle", "query": { "sql": "SELECT region FROM umsatz" } } ] } ] });
    let r = t.call(&Who::Owner, Method::POST, "/dashboards", Some(json!({ "model": model }))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let dashboard = r.body["id"].as_str().unwrap().to_string();
    let owner_id = t.owner_id.clone();
    let mut body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    // A pick of no source of the organization is refused when the report is saved.
    body["variables"] = json!({ "quelle": "unbekannt" });
    let r = t.create(&Who::Owner, body.clone()).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    body["variables"] = json!({ "quelle": other });
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // The picked source goes to the trash: the next run is suspended, nothing is sent.
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/datasources/{other}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    assert!(fake.take().is_empty());
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("suspended"), Some("reports.creator_no_source")),
        "{run}"
    );
    t.finish().await;
}

/// Redesign089 D6: "send only to me" runs the report as saved, mails only the person who asked,
/// with their rights checked like any recipient's; it is never retried, mails the creator no
/// failure, keeps the suspension as it is, is limited per person and audited.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_test_run_goes_only_to_the_person_who_asked() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (other_id, _) = t.person("Ole Berg", "ole@example.de", "viewer").await;
    let (_, editor) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let (_, admin) = t.person("Ada Kern", "ada@example.de", "admin").await;
    let r = t.create(&Who::Owner, t.report_body(&dashboard, json!([{ "userId": other_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let test = format!("/reports/{id}/test");
    // Only who may send the report, and only a person with a mailbox.
    let r = t.call(&editor, Method::POST, &test, None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::FORBIDDEN, "reports.not_owner"), "{}", r.body);
    let viewer = t.as_role("viewer").await;
    let r = t.call(&viewer, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    let robot = t.as_role("admin").await;
    let r = t.call(&robot, Method::POST, &test, None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::FORBIDDEN, "reports.test_needs_person"), "{}", r.body);
    // The creator's test: one mail to the creator, none to the recipient.
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    assert_eq!((r.body["run"]["trigger"].as_str(), r.body["run"]["status"].as_str()), (Some("test"), Some("queued")));
    let fake = Fake::default();
    assert_eq!(t.run(&fake).await, 1);
    let mails = fake.take();
    assert_eq!(mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(), ["lea@example.de"]);
    assert!(mails[0].text.contains("Ein Testlauf, nur an dich gesendet"), "{}", mails[0].text);
    assert_eq!(mails[0].files.len(), 2, "PDF and CSV, as saved");
    let run = &t.runs(&id).await[0];
    assert_eq!(
        (run["trigger"].as_str(), run["status"].as_str(), run["sent"].as_i64(), run["triggeredBy"].as_str()),
        (Some("test"), Some("ok"), Some(1), Some(t.owner_id.as_str())),
        "{run}"
    );
    // An organization admin's test goes to the admin. The mail server is down: the run fails
    // once, is not tried again, and the creator hears nothing.
    fake.down.store(true, Ordering::SeqCst);
    fake.reachable.lock().unwrap().push("lea@example.de".into());
    let r = t.call(&admin, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    assert_eq!(t.run(&fake).await, 1);
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["attempt"].as_i64()), (Some("failed"), Some(1)), "{run}");
    t.advance(6 * MINUTE);
    assert_eq!(t.run(&fake).await, 0, "no retry of a test run");
    assert!(fake.take().is_empty(), "no failure mail to the creator");
    let (mailed,): (Option<i64>,) = sqlx::query_as("SELECT failure_mailed_at FROM reports WHERE id = $1")
        .bind(&id)
        .fetch_one(&t.state.db)
        .await
        .unwrap();
    assert_eq!(mailed, None);
    fake.down.store(false, Ordering::SeqCst);
    // The creator loses a right: the test run is recorded as suspended, the report is not.
    let (nora_id,): (String,) =
        sqlx::query_as("SELECT id FROM users WHERE email = 'nora@example.de'").fetch_one(&t.state.db).await.unwrap();
    let r = t.create(&editor, t.report_body(&dashboard, json!([{ "userId": other_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let noras = r.body["id"].as_str().unwrap().to_string();
    t.set_role(&nora_id, "viewer").await;
    let r = t.call(&admin, Method::POST, &format!("/reports/{noras}/test"), None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    t.run(&fake).await;
    let run = &t.runs(&noras).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("suspended"), Some("reports.creator_no_permission")),
        "{run}"
    );
    let r = t.call(&admin, Method::GET, &format!("/reports/{noras}"), None).await;
    assert_eq!(r.body["suspended"], Value::Null, "{}", r.body);
    assert!(fake.take().is_empty());
    // At most 5 per report, person and hour.
    for _ in 0..4 {
        let r = t.call(&Who::Owner, Method::POST, &test, None).await;
        assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    }
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::TOO_MANY_REQUESTS, "reports.test_rate_limited"), "{}", r.body);
    t.advance(HOUR);
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "an hour later: {}", r.body);
    // Audited, without an address.
    let rows: Vec<(String,)> = sqlx::query_as("SELECT summary FROM audit_events WHERE action = 'report.test_sent'")
        .fetch_all(&t.state.db)
        .await
        .unwrap();
    assert_eq!(rows.len(), 8, "{rows:?}");
    assert!(rows.iter().all(|r| !r.0.contains('@')), "{rows:?}");
    t.finish().await;
}

/// Redesign089 D6: a test run is refused where "send now" is, never queued for someone who cannot
/// read the dashboard, counts towards the organization's runs, is limited per person, ends as
/// failed when interrupted and leaves a suspension as it is.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_test_run_is_held_to_the_same_limits_and_rights_as_any_run() {
    let mut t = TestApp::new().await;
    let r = t.call(&Who::Owner, Method::POST, "/folders", Some(json!({ "name": "Geheim", "restricted": true }))).await;
    assert!(r.status.is_success(), "{}", r.body);
    let folder = r.body["id"].as_str().unwrap().to_string();
    let secret = t.dashboard(Some(&folder)).await;
    let open = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (ada_id, admin) = t.person("Ada Kern", "ada@example.de", "admin").await;
    let r = t.create(&Who::Owner, t.report_body(&open, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let test = format!("/reports/{id}/test");
    let fake = Fake::default();
    // Test runs count towards the organization's runs per hour.
    t.server_setting("reports.max_runs_per_org_hour", json!(1)).await;
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::TOO_MANY_REQUESTS, "reports.rate_limited"), "{}", r.body);
    let r = t.call(&admin, Method::POST, &test, None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::TOO_MANY_REQUESTS, "reports.rate_limited"), "{}", r.body);
    assert_eq!(t.run(&fake).await, 1);
    assert_eq!(fake.take().len(), 1);
    t.server_setting("reports.max_runs_per_org_hour", json!(100)).await;
    // The limit of 5 is per person: the creator's are used up, an admin may still test.
    for _ in 0..4 {
        let r = t.call(&Who::Owner, Method::POST, &test, None).await;
        assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    }
    t.advance(10 * MINUTE);
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::TOO_MANY_REQUESTS, "reports.test_rate_limited"), "{}", r.body);
    // The first counted test was 10 minutes ago: the next one is possible in 50 minutes.
    let wait: u64 = r.headers[header::RETRY_AFTER].to_str().unwrap().parse().unwrap();
    assert!((49 * 60..=50 * 60).contains(&wait), "{wait}");
    let r = t.call(&admin, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    assert_eq!(t.run(&fake).await, 5);
    fake.take();
    // A test run interrupted by a server stop ends as failed and is not queued again.
    let r = t.call(&admin, Method::POST, &test, None).await;
    let run_id = r.body["run"]["id"].as_str().unwrap().to_string();
    sqlx::query("UPDATE report_runs SET status = 'running', lease_until = 1 WHERE id = $1")
        .bind(&run_id)
        .execute(&t.state.db)
        .await
        .unwrap();
    assert_eq!(t.run(&fake).await, 0);
    let run = t.runs(&id).await.into_iter().find(|r| r["id"] == run_id.as_str()).unwrap();
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("failed"), Some("reports.interrupted")),
        "{run}"
    );
    t.advance(6 * MINUTE);
    assert_eq!(t.run(&fake).await, 0);
    assert!(fake.take().is_empty());
    // A successful test of a suspended report leaves it suspended.
    let reason_json = json!({ "code": "reports.creator_no_permission", "message": "x" }).to_string();
    sqlx::query("UPDATE reports SET suspended_reason = $1, suspended_at = 1 WHERE id = $2")
        .bind(&reason_json)
        .bind(&id)
        .execute(&t.state.db)
        .await
        .unwrap();
    t.advance(HOUR);
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    t.run(&fake).await;
    assert_eq!(fake.take().len(), 1);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["suspended"]["code"], "reports.creator_no_permission", "{}", r.body);
    // Someone who cannot read the dashboard finds no report to test, so nothing is queued.
    let r = t.create(&Who::Owner, t.report_body(&secret, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let hidden = r.body["id"].as_str().unwrap().to_string();
    let editor = t.as_role("editor").await;
    let r = t.call(&editor, Method::POST, &format!("/reports/{hidden}/test"), None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    // An admin who loses the dashboard between the request and the run: nobody may receive it.
    let r = t.call(&admin, Method::POST, &format!("/reports/{hidden}/test"), None).await;
    assert_eq!(r.status, StatusCode::ACCEPTED, "{}", r.body);
    t.set_role(&ada_id, "editor").await;
    t.run(&fake).await;
    let run = &t.runs(&hidden).await[0];
    assert_eq!(
        (run["status"].as_str(), run["error"]["code"].as_str()),
        (Some("failed"), Some("reports.no_recipients")),
        "{run}"
    );
    assert!(fake.take().is_empty());
    // Another organization finds no report under this id.
    let r = t
        .raw(
            Method::POST,
            "/api/admin/orgs",
            Some(json!({ "name": "Andere GmbH", "ownerUserId": owner_id })),
            Some(&Who::Owner),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.body);
    let other = r.body["id"].as_str().unwrap().to_string();
    let r = t.raw(Method::POST, &format!("/api/orgs/{other}/reports/{id}/test"), None, Some(&Who::Owner)).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    // Off: refused as "send now" is.
    t.org_setting("reports.org_enabled", json!(false)).await;
    let r = t.call(&Who::Owner, Method::POST, &test, None).await;
    assert_eq!(reason(&r), "reports.disabled", "{}", r.body);
    t.finish().await;
}

/// The fill colours of a PDF file's drawing commands, as sRGB bytes, and its text without spaces.
fn pdf_colors_and_text(bytes: &[u8]) -> (Vec<(u8, u8, u8)>, String) {
    let doc = lopdf::Document::load_mem(bytes).expect("a valid PDF file");
    let pages: Vec<u32> = doc.get_pages().keys().copied().collect();
    let mut colors = Vec::new();
    for page in doc.get_pages().values() {
        for op in doc.get_and_decode_page_content(*page).expect("the page's content").operations {
            if !matches!(op.operator.as_str(), "rg" | "sc" | "scn") || op.operands.len() != 3 {
                continue;
            }
            let c: Vec<u8> = op
                .operands
                .iter()
                .filter_map(|o| o.as_float().ok())
                .map(|v| (v * 255.0).round().clamp(0.0, 255.0) as u8)
                .collect();
            if let [r, g, b] = c[..] {
                colors.push((r, g, b));
            }
        }
    }
    let text = doc.extract_text(&pages).expect("text").chars().filter(|c| !c.is_whitespace()).collect();
    (colors, text)
}

/// FR-44: the PDF of a preview has an address of its own, which only Kalzit's pages may frame, for
/// the person who had it drawn, with their rights of now and for a few minutes.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_previews_pdf_has_an_address_for_its_frame() {
    use base64::Engine;
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let body = t.report_body(&dashboard, json!([]));
    let mut addresses = Vec::new();
    for _ in 0..2 {
        let r = t.call(&nora, Method::POST, "/reports/preview?outcome=true", Some(body.clone())).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        let policy = r.headers[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
        assert!(policy.contains("frame-ancestors 'none'"), "every other answer keeps its policy: {policy}");
        let pdf = base64::engine::general_purpose::STANDARD.decode(r.body["pdf"].as_str().unwrap()).unwrap();
        addresses.push((format!("/reports/preview/{}", r.body["fileId"].as_str().unwrap()), pdf));
    }
    let (address, pdf) = addresses[0].clone();
    let r = t.call(&nora, Method::GET, &address, None).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.bytes, pdf);
    for (name, value) in [
        (header::CONTENT_TYPE, "application/pdf"),
        (header::CONTENT_DISPOSITION, "inline; filename=\"Lager-t-glich.pdf\""),
        (header::CACHE_CONTROL, "private, no-store"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; frame-ancestors 'self'"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ] {
        assert_eq!(r.headers[&name], value, "{name}");
    }
    // The UI asks for it first, without the file.
    let r = t.call(&nora, Method::HEAD, &address, None).await;
    assert_eq!((r.status, r.bytes.len()), (StatusCode::OK, 0));
    // Nobody else, not signed in or with more rights, and no made-up address.
    let r = t.call(&Who::Owner, Method::GET, &address, None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    let path = format!("/api/orgs/{}{address}", t.org);
    let r = t.raw(Method::GET, &path, None, None).await;
    assert_eq!(r.status, StatusCode::UNAUTHORIZED, "{}", r.body);
    let r = t.call(&nora, Method::GET, "/reports/preview/00000000-0000-0000-0000-000000000000", None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    let policy = r.headers[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
    assert!(policy.contains("frame-ancestors 'none'"), "a refusal cannot be framed: {policy}");
    // Rights lost since: refused, by the route and by the draft's own checks.
    t.set_role(&nora_id, "viewer").await;
    let r = t.call(&nora, Method::GET, &address, None).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    t.set_role(&nora_id, "editor").await;
    t.server_setting("reports.enabled", json!(false)).await;
    let r = t.call(&nora, Method::GET, &address, None).await;
    assert_eq!(reason(&r), "reports.disabled", "{}", r.body);
    t.server_setting("reports.enabled", json!(true)).await;
    let r = t.call(&nora, Method::GET, &address, None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "a refused file is gone: {}", r.body);
    // The other one lives on, until its time is over.
    let address = &addresses[1].0;
    let r = t.call(&nora, Method::GET, address, None).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    t.advance(5 * 60 * 1000);
    let r = t.call(&nora, Method::GET, address, None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    t.finish().await;
}

/// The dashboard is trashed after the preview: its PDF is gone with it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_previews_pdf_needs_the_dashboard_to_be_readable() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let body = t.report_body(&dashboard, json!([]));
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview?outcome=true", Some(body)).await;
    let address = format!("/reports/preview/{}", r.body["fileId"].as_str().unwrap());
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/dashboards/{dashboard}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &address, None).await;
    assert_eq!(reason(&r), "reports.dashboard_unknown", "{}", r.body);
    assert!(!r.bytes.starts_with(b"%PDF"));
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_preview_draws_the_bars_of_every_query() {
    let mut t = TestApp::new().await;
    let first = t.dashboard(None).await;
    let board = t.call(&Who::Owner, Method::GET, &format!("/dashboards/{first}"), None).await;
    let ds = board.body["model"]["panels"][0]["targets"][0]["datasourceId"].as_str().unwrap().to_string();
    let target = |ref_id: &str, sql: &str| json!({ "refId": ref_id, "datasourceId": ds, "query": { "sql": sql } });
    let model = json!({ "schemaVersion": 2, "title": "Balken", "timeRange": { "from": "now-6h", "to": "now" },
        "panels": [{ "id": "b1", "type": "bar", "title": "Regionen", "grid": { "x": 0, "y": 0, "w": 24, "h": 8 },
            "options": { "stacking": "normal", "showValues": true },
            "fieldConfig": { "defaults": {}, "overrides": [
                { "matcher": { "type": "name", "value": "betrag" }, "properties": { "color": "#102030" } },
                { "matcher": { "type": "name", "value": "kosten" }, "properties": { "color": "#405060", "displayName": "Kosten" } }
            ] },
            "targets": [
                target("A", "SELECT region, betrag FROM umsatz ORDER BY region"),
                target("B", "SELECT region, betrag / 2 AS kosten FROM umsatz ORDER BY region")
            ] }] });
    let r = t.call(&Who::Owner, Method::POST, "/dashboards", Some(json!({ "model": model }))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let dashboard = r.body["id"].as_str().unwrap().to_string();
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(t.report_body(&dashboard, json!([])))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", String::from_utf8_lossy(&r.bytes));
    let (colors, text) = pdf_colors_and_text(&r.bytes);
    assert!(text.contains("betrag") && text.contains("Kosten") && text.contains("Nord"), "{text}");
    // Both queries' bars (Nord and Süd) and legend keys, each in its own colour.
    let count = |c: (u8, u8, u8)| colors.iter().filter(|x| **x == c).count();
    assert_eq!((count((0x10, 0x20, 0x30)), count((0x40, 0x50, 0x60))), (3, 3), "{colors:?}");
    t.finish().await;
}

/// F4: a text panel's Markdown is drawn as the dashboard shows it, with the variables' values.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_preview_draws_a_text_panels_markdown() {
    let mut t = TestApp::new().await;
    let text = |id: &str, mode: &str, content: &str| {
        json!({ "id": id, "type": "text", "title": "Notiz", "grid": { "x": 0, "y": 0, "w": 24, "h": 8 },
            "options": { "mode": mode, "content": content }, "targets": [] })
    };
    let model = json!({ "schemaVersion": 2, "title": "Texte", "timeRange": { "from": "now-6h", "to": "now" },
        "variables": [{ "name": "ort", "type": "constant", "current": "Köln" }],
        "panels": [
            text("t1", "markdown", "## Lage in $ort\n\n**Größe** [Handbuch](/dashboards/x)\n\n- Übersicht"),
            text("t2", "plain", "**wie getippt**")
        ] });
    let r = t.call(&Who::Owner, Method::POST, "/dashboards", Some(json!({ "model": model }))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let dashboard = r.body["id"].as_str().unwrap().to_string();
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(t.report_body(&dashboard, json!([])))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", String::from_utf8_lossy(&r.bytes));
    let (_, text) = pdf_colors_and_text(&r.bytes);
    for expected in ["LageinKöln", "GrößeHandbuch", "•Übersicht", "**wiegetippt**"] {
        assert!(text.contains(expected), "{expected} missing in {text}");
    }
    assert!(!text.contains("##") && !text.contains("/dashboards"), "{text}");
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_suspended_report_is_taken_over_by_someone_with_its_rights() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let (max_id, max) = t.person("Max Kühn", "max@example.de", "editor").await;
    let (ole_id, _) = t.person("Ole Viewer", "ole@example.de", "viewer").await;
    let recipients = json!([{ "userId": owner_id }, { "userId": ole_id }]);
    let r = t.create(&nora, t.report_body(&dashboard, recipients)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    // The creator becomes a viewer: the next run suspends the report.
    t.set_role(&nora_id, "viewer").await;
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["suspended"]["code"], "reports.creator_no_permission", "{}", r.body);
    let version = r.body["version"].as_i64().unwrap();
    let path = format!("/reports/{id}/takeover");
    let r = t.call(&Who::Owner, Method::GET, "/reports/status", None).await;
    assert_eq!(r.body["takeover"], true, "{}", r.body);

    // Without reports:write: refused, for the creator now a viewer too.
    let viewer = t.as_role("viewer").await;
    for who in [&viewer, &nora] {
        let r = t.call(who, Method::POST, &path, Some(json!({ "version": version }))).await;
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    }
    // An editor who cannot read the dashboard finds no report to take over.
    let r = t.call(&Who::Owner, Method::POST, "/folders", Some(json!({ "name": "Geheim", "restricted": true }))).await;
    assert!(r.status.is_success(), "{}", r.body);
    let folder = r.body["id"].as_str().unwrap().to_string();
    let secret = t.dashboard(Some(&folder)).await;
    let mut body = t.report_body(&secret, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let secret_report = r.body["id"].as_str().unwrap().to_string();
    let editor = t.as_role("editor").await;
    let r = t
        .call(&editor, Method::POST, &format!("/reports/{secret_report}/takeover"), Some(json!({ "version": 1 })))
        .await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/reports/{secret_report}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    // An old version: nothing changes.
    let r = t.call(&max, Method::POST, &path, Some(json!({ "version": version - 1 }))).await;
    assert_eq!(r.status, StatusCode::CONFLICT, "{}", r.body);
    assert_eq!(r.body["error"]["code"], "version_conflict", "{}", r.body);

    // A recipient who left is dropped; the report runs with the new owner's rights from now on.
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{ole_id}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    let r = t.call(&max, Method::POST, &path, Some(json!({ "version": version }))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(r.body["recipientsRemoved"], 1, "{}", r.body);
    let report = &r.body["report"];
    assert_eq!(
        (report["ownerId"].as_str(), report["createdBy"].as_str(), &report["suspended"]),
        (Some(max_id.as_str()), Some(max_id.as_str()), &Value::Null),
        "{report}"
    );
    assert_eq!(report["version"].as_i64(), Some(version + 1), "{report}");
    assert_eq!(report["recipients"].as_array().map(Vec::len), Some(1), "{report}");
    let (summary,): (String,) = sqlx::query_as("SELECT summary FROM audit_events WHERE action = 'report.taken_over'")
        .fetch_one(&t.state.db)
        .await
        .unwrap();
    let summary: Value = serde_json::from_str(&summary).unwrap();
    assert_eq!(
        (summary["previousOwnerId"].as_str(), summary["ownerId"].as_str(), summary["recipientsRemoved"].as_i64()),
        (Some(nora_id.as_str()), Some(max_id.as_str()), Some(1)),
        "{summary}"
    );
    // The new owner may not take it over again; it is theirs.
    let r = t.call(&max, Method::POST, &path, Some(json!({ "version": version + 1 }))).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "reports.takeover_own"), "{}", r.body);
    // The next run goes out with Max's rights.
    t.advance(24 * HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let mails = fake.take();
    assert_eq!(mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(), ["lea@example.de"]);
    assert_eq!(t.runs(&id).await[0]["status"], "ok");
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_takeover_needs_the_rights_the_report_needs() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    // A running report is not taken over: it runs with its creator's rights.
    let r = t.create(&nora, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let editor = t.as_role("editor").await;
    let r = t.call(&editor, Method::POST, &format!("/reports/{id}/takeover"), Some(json!({ "version": 1 }))).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "reports.takeover_not_suspended"), "{}", r.body);
    t.set_role(&nora_id, "viewer").await;
    t.advance(HOUR);
    assert_eq!(t.run(&Fake::default()).await, 1);
    // Someone who may write reports but not export data may not take over a report with CSV files.
    let permissions =
        json!(["reports:read", "reports:write", "dashboards:read", "datasources:read", "datasources:query"]);
    let body = json!({ "name": "Berichte ohne Export", "description": "", "permissions": permissions });
    let r = t.call(&Who::Owner, Method::POST, "/roles", Some(body)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let role = r.body["id"].as_str().unwrap().to_string();
    let ida = t.as_role(&role).await;
    let r = t.call(&ida, Method::POST, &format!("/reports/{id}/takeover"), Some(json!({ "version": 1 }))).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::FORBIDDEN, "reports.takeover_no_export"), "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(
        (r.body["ownerId"].as_str(), r.body["version"].as_i64()),
        (Some(nora_id.as_str()), Some(1)),
        "{}",
        r.body
    );
    assert_eq!(r.body["suspended"]["code"], "reports.creator_no_permission", "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_report_the_worker_resumed_is_not_taken_over() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let r = t.create(&nora, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    t.set_role(&nora_id, "viewer").await;
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert!(!r.body["suspended"].is_null(), "{}", r.body);
    let seen = r.body["version"].as_i64().unwrap();
    // The creator's rights come back; the next run ends the suspension without a new version.
    t.set_role(&nora_id, "editor").await;
    t.advance(24 * HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!((&r.body["suspended"], r.body["version"].as_i64()), (&Value::Null, Some(seen)), "{}", r.body);
    // A takeover on the version seen while it was suspended: refused, nothing changes.
    let (_, max) = t.person("Max Kühn", "max@example.de", "editor").await;
    let r = t.call(&max, Method::POST, &format!("/reports/{id}/takeover"), Some(json!({ "version": seen }))).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "reports.takeover_not_suspended"), "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(
        (r.body["ownerId"].as_str(), r.body["version"].as_i64()),
        (Some(nora_id.as_str()), Some(seen)),
        "{}",
        r.body
    );
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_report_without_a_next_run_is_not_taken_over() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let r = t.create(&nora, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    t.set_role(&nora_id, "viewer").await;
    t.advance(HOUR);
    assert_eq!(t.run(&Fake::default()).await, 1);
    // A time zone the server no longer knows: the report would run never again.
    sqlx::query("UPDATE reports SET time_zone = 'Mars/Olympus_Mons' WHERE id = $1")
        .bind(&id)
        .execute(&t.state.db)
        .await
        .unwrap();
    let r = t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/takeover"), Some(json!({ "version": 1 }))).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "reports.takeover_schedule_invalid"), "{}", r.body);
    let r = t.call(&Who::Owner, Method::GET, &format!("/reports/{id}"), None).await;
    assert_eq!(r.body["ownerId"].as_str(), Some(nora_id.as_str()), "{}", r.body);
    assert!(!r.body["suspended"].is_null(), "{}", r.body);
    t.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_previous_creator_gets_a_mail_only_while_still_a_member() {
    let smtp = FakeSmtp::start().await;
    let mut t = TestApp::with_smtp_port(smtp.port).await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let (nora_id, nora) = t.person("Nora Berg", "nora@example.de", "editor").await;
    let (ole_id, ole) = t.person("Ole Brandt", "ole@example.de", "editor").await;
    let mut ids = Vec::new();
    for who in [&nora, &ole] {
        let r = t.create(who, t.report_body(&dashboard, json!([{ "userId": owner_id }]))).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        ids.push(r.body["id"].as_str().unwrap().to_string());
    }
    // Nora stays a member without the right to write reports; Ole leaves the organization.
    t.set_role(&nora_id, "viewer").await;
    let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{ole_id}"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    t.advance(HOUR);
    assert_eq!(t.run(&Fake::default()).await, 2);
    let (before_nora, before_ole) = (smtp.count("nora@example.de"), smtp.count("ole@example.de"));
    // Ole's report first, then Nora's: once Nora's notice is there, Ole's would be too.
    for id in [&ids[1], &ids[0]] {
        let r =
            t.call(&Who::Owner, Method::POST, &format!("/reports/{id}/takeover"), Some(json!({ "version": 1 }))).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while smtp.count("nora@example.de") == before_nora && std::time::Instant::now() < deadline {
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    assert_eq!(smtp.count("nora@example.de"), before_nora + 1, "the member who created it is told");
    assert_eq!(smtp.count("ole@example.de"), before_ole, "who left gets no mail");
    t.finish().await;
}

impl TestApp {
    /// Gives the dashboard `variables` and both of its panels the query `sql`.
    async fn with_variables(&mut self, dashboard: &str, variables: &Value, sql: &str) {
        let path = format!("/dashboards/{dashboard}");
        let d = self.call(&Who::Owner, Method::GET, &path, None).await;
        let mut model = d.body["model"].clone();
        let ds = model["panels"][0]["targets"][0]["datasourceId"].clone();
        model["variables"] = variables.clone();
        for v in model["variables"].as_array_mut().unwrap() {
            if v["type"] == "query" {
                v["datasourceId"] = ds.clone();
            }
        }
        let target = json!([{ "refId": "A", "datasourceId": ds, "query": { "sql": sql } }]);
        model["panels"][0]["targets"] = target.clone();
        model["panels"][1]["targets"] = target;
        let body = json!({ "model": model, "version": d.body["version"] });
        let r = self.call(&Who::Owner, Method::PUT, &path, Some(body)).await;
        assert!(r.status.is_success(), "{}", r.body);
    }

    async fn sql(&self, sql: &str) {
        let path = self.sources.path().join("lager.db");
        let pool = sqlx::SqlitePool::connect(&kalzit::config::sqlite_url(&path)).await.unwrap();
        sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_string())).execute(&pool).await.unwrap();
        pool.close().await;
    }
}

/// A query variable without a saved value: the dashboard opens with its first option, and so does
/// the report, read anew at every run. The mail goes out with that option's rows only.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_run_opens_a_variable_without_a_saved_value_as_the_dashboard_does() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let region = json!([{ "name": "region", "type": "query",
                          "query": { "sql": "SELECT DISTINCT region FROM umsatz ORDER BY region" } }]);
    t.with_variables(&dashboard, &region, "SELECT region, betrag FROM umsatz WHERE region = $region").await;
    let owner_id = t.owner_id.clone();
    let mut body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&Who::Owner, body).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let run = &t.runs(&id).await[0];
    assert_eq!(run["status"], "ok", "{run}");
    let mails = fake.take();
    assert_eq!(mails.len(), 1);
    let text = pdf_colors_and_text(&mails[0].files[0].1).1;
    assert!(text.contains("region=Nord") && !text.contains("Süd"), "{text}");
    // The first option is another one the next day.
    t.sql("DELETE FROM umsatz WHERE region = 'Nord'").await;
    t.advance(24 * HOUR);
    assert_eq!(t.run(&fake).await, 1);
    let text = pdf_colors_and_text(&fake.take()[0].files[0].1).1;
    assert!(text.contains("region=Süd") && !text.contains("Nord"), "{text}");
    t.finish().await;
}

/// Chained variables (the child stands first), several values, "All", order and regex: each opens
/// as on the dashboard.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_preview_opens_every_kind_of_variable_as_the_dashboard_does() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let regions = json!({ "sql": "SELECT DISTINCT region FROM umsatz ORDER BY region" });
    let variables = json!([
        { "name": "wert", "type": "query", "query": { "sql": "SELECT CAST(betrag AS INTEGER) FROM umsatz WHERE region = $region" } },
        { "name": "region", "type": "query", "query": regions, "sort": "alphabeticalDesc" },
        { "name": "erste", "type": "query", "query": regions, "multi": true },
        { "name": "beide", "type": "query", "query": regions, "multi": true, "allByDefault": true },
        { "name": "alle", "type": "query", "query": regions, "multi": true, "includeAll": true },
        { "name": "kurz", "type": "query", "query": regions, "regex": "/^(S)/" },
        { "name": "art", "type": "custom", "options": ["netto", "brutto"] },
        { "name": "ungenutzt", "type": "query", "query": { "sql": "SELECT x FROM fehlt" } }
    ]);
    let sql = "SELECT region, betrag FROM umsatz WHERE region = $region AND 'Nord' IN ($erste) \
               AND region IN ($beide) AND region IN ($alle) AND $kurz = 'S' AND $wert <> '' AND $art = 'netto'";
    t.with_variables(&dashboard, &variables, sql).await;
    let mut body = t.report_body(&dashboard, json!([]));
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", String::from_utf8_lossy(&r.bytes));
    let text = pdf_colors_and_text(&r.bytes).1;
    // A variable no panel uses is not read, so its broken query stops nothing.
    let cover = "alle=Alle·art=netto·beide=Nord,Süd·erste=Nord·kurz=S·region=Süd·wert=99";
    assert!(text.contains(cover), "{text}");
    assert!(!text.contains("Nichtdargestellt") && !text.contains("ungenutzt"), "{text}");
    // The report's own value counts, also for what hangs on it.
    body["variables"] = json!({ "region": "Nord" });
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(body)).await;
    let text = pdf_colors_and_text(&r.bytes).1;
    assert!(text.contains("region=Nord·wert=1234"), "{text}");
    t.finish().await;
}

/// Without any option, with a failing options query or without the right to run it, the panels say
/// which variable has no value, in the report's language, and never what the source said.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_variable_that_gets_no_value_is_named_in_the_reports_language() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let options = |sql: &str| json!([{ "name": "region", "type": "query", "query": { "sql": sql } }]);
    let panels = "SELECT region, betrag FROM umsatz WHERE region = $region";
    t.with_variables(&dashboard, &options("SELECT region FROM umsatz WHERE betrag < 0"), panels).await;
    let owner_id = t.owner_id.clone();
    let mut body = t.report_body(&dashboard, json!([{ "userId": owner_id }]));
    body["formats"] = json!(["pdf"]);
    let preview = "/reports/preview?outcome=true";
    let r = t.call(&Who::Owner, Method::POST, preview, Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let panel = &r.body["outcome"]["panels"][0];
    assert_eq!(panel["result"], "failed", "{panel}");
    assert_eq!(panel["reason"]["code"], "variables.no_options", "{panel}");
    assert_eq!(panel["reason"]["params"], json!({ "name": "region" }), "{panel}");
    let r = t.call(&Who::Owner, Method::POST, "/reports/preview", Some(body.clone())).await;
    let text = pdf_colors_and_text(&r.bytes).1;
    assert!(text.contains("DieVariableregionhatkeinenWert"), "{text}");

    // The run fails after its second try; only the creator hears why, in German.
    let r = t.create(&Who::Owner, body.clone()).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    t.advance(5 * MINUTE);
    t.run(&fake).await;
    let run = &t.runs(&id).await[0];
    assert_eq!((run["status"].as_str(), run["error"]["code"].as_str()), (Some("failed"), Some("variables.no_options")));
    assert_eq!(run["error"]["params"]["name"], "region", "{run}");
    let mails = fake.take();
    assert_eq!(mails.len(), 1);
    assert!(mails[0].text.contains("Grund: Die Variable region hat keinen Wert"), "{}", mails[0].text);

    // Its query waits for a variable that has nothing to choose from: that one is named.
    let mut waits = options("SELECT region FROM umsatz WHERE region <> $art").as_array().unwrap().clone();
    waits.push(json!({ "name": "art", "type": "custom", "options": [] }));
    t.with_variables(&dashboard, &json!(waits), panels).await;
    let r = t.call(&Who::Owner, Method::POST, preview, Some(body.clone())).await;
    let reason = &r.body["outcome"]["panels"][0]["reason"];
    assert_eq!((&reason["code"], &reason["params"]["name"]), (&json!("variables.no_options"), &json!("art")));

    // A failing options query: a log id, not the source's words.
    t.with_variables(&dashboard, &options("SELECT region FROM geheim_regionen"), panels).await;
    let r = t.call(&Who::Owner, Method::POST, preview, Some(body.clone())).await;
    let reason = &r.body["outcome"]["panels"][0]["reason"];
    assert_eq!((&reason["code"], &reason["params"]["name"]), (&json!("variables.options_failed"), &json!("region")));
    assert!(!reason["params"]["id"].as_str().unwrap().is_empty(), "{reason}");
    for leak in ["geheim", "no such table"] {
        assert!(!r.body["outcome"].to_string().contains(leak), "{leak} in {}", r.body["outcome"]);
    }

    // The options query runs with the rights of the report's person, who needs to query its source.
    t.with_variables(&dashboard, &options("SELECT region FROM umsatz"), panels).await;
    let permissions = ["dashboards:read", "reports:read", "reports:write"];
    let role = json!({ "name": "Nur Berichte", "description": "", "permissions": permissions });
    let r = t.call(&Who::Owner, Method::POST, "/roles", Some(role)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let role = r.body["id"].as_str().unwrap().to_string();
    let (person_id, person) = t.person("Ole Berg", "ole@example.de", "viewer").await;
    t.set_role(&person_id, &role).await;
    let r = t.call(&person, Method::POST, preview, Some(body)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(
        r.body["outcome"]["panels"][0]["reason"]["code"], "variables.options_forbidden",
        "{}",
        r.body["outcome"]
    );
    t.finish().await;
}

/// A typed address of an account is like any other to people who do not see the members'
/// addresses. The run decides: only a member who may read the dashboard gets the report, and the
/// creator learns how many were left out, not who or why.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn typed_addresses_of_accounts_are_checked_by_the_run() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let owner_id = t.owner_id.clone();
    let role = async |t: &mut TestApp, name: &str, permissions: Value| {
        let body = json!({ "name": name, "permissions": permissions });
        let r = t.call(&Who::Owner, Method::POST, "/roles", Some(body)).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        r.body["id"].as_str().unwrap().to_string()
    };
    let writes = role(&mut t, "Berichte", json!(["dashboards:read", "reports:read", "reports:write"])).await;
    let blind = role(&mut t, "Ohne Dashboards", json!(["reports:read"])).await;
    let (_, rita) = t.person("Rita Bericht", "rita@example.de", &writes).await;
    let (ole, _) = t.person("Ole Viewer", "ole@example.de", "viewer").await;
    t.person("Nils Ohne", "nils@example.de", &blind).await;
    let elsewhere = json!({ "name": "Eva Extern", "email": "eva@example.de", "password": PASSWORD });
    let r = t.raw(Method::POST, "/api/admin/users", Some(elsewhere), Some(&Who::Owner)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);

    let to = |addresses: &[&str]| {
        let list: Vec<_> = addresses.iter().map(|a| json!({ "email": a })).collect();
        let mut body = t.report_body(&dashboard, json!(list));
        body["formats"] = json!(["pdf"]);
        body
    };
    let addresses = ["OLE@example.de", "nils@example.de", "eva@example.de", "partner@example.de"];
    let bodies: Vec<_> = addresses.iter().map(|a| to(&[a])).collect();
    let mut all = to(&addresses);
    // Where outside addresses are off, every address gets the same answer.
    for body in &bodies {
        let r = t.create(&rita, body.clone()).await;
        assert_eq!(reason(&r), "reports.external_not_allowed", "{}", r.body);
    }
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    // Who sees the members' addresses hears of a member, not of an account elsewhere.
    for (body, wanted) in bodies.iter().zip([true, true, false, false]) {
        let r = t.create(&Who::Owner, body.clone()).await;
        assert_eq!(reason(&r) == "reports.recipient_is_account", wanted, "{}", r.body);
        assert_eq!(r.status == StatusCode::CREATED, !wanted, "{}", r.body);
        if !wanted {
            let path = format!("/reports/{}", r.body["id"].as_str().unwrap());
            assert_eq!(t.call(&Who::Owner, Method::DELETE, &path, None).await.status, StatusCode::NO_CONTENT);
        }
    }
    // Ole is on the report by address and by account: one mail.
    for user_id in [&owner_id, &ole] {
        all["recipients"].as_array_mut().unwrap().push(json!({ "userId": user_id }));
    }
    let r = t.create(&rita, all).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let shown = r.body["recipients"].as_array().unwrap();
    assert!(shown[..4].iter().all(|x| x["external"] == json!(true) && x.get("name").is_none()), "{}", r.body);

    let fake = Fake::default();
    t.advance(HOUR);
    t.run(&fake).await;
    let mails = fake.take();
    let mut got: Vec<_> = mails.iter().map(|m| m.to.as_str()).collect();
    got.sort_unstable();
    assert_eq!(got, ["eva@example.de", "lea@example.de", "ole@example.de", "partner@example.de"]);
    // Only the outside addresses have an unsubscribe link, an account elsewhere among them.
    let outside = ["eva@example.de", "partner@example.de"];
    assert!(mails.iter().all(|m| m.unsubscribe.is_some() == outside.contains(&m.to.as_str())));
    let r = t.call(&rita, Method::GET, &format!("/reports/{id}/runs"), None).await;
    let run = &r.body["items"][0];
    assert_eq!((&run["status"], &run["sent"], &run["skippedRecipients"]), (&json!("partial"), &json!(4), &json!(1)));
    for hidden in ["nils", "eva", "account"] {
        assert!(!r.body.to_string().contains(hidden), "{hidden}: {}", r.body);
    }
    t.finish().await;
}

/// A report with one typed address: an account elsewhere on the server gives the same mail and the
/// same run as an address nobody knows here.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_report_to_one_typed_address_treats_an_account_elsewhere_like_any_outside_address() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let body = json!({ "name": "Ohne Dashboards", "permissions": ["reports:read"] });
    let blind = t.call(&Who::Owner, Method::POST, "/roles", Some(body)).await.body["id"].as_str().unwrap().to_string();
    let writer = t.report_writer().await;
    t.person("Ole Viewer", "ole@example.de", "viewer").await;
    t.person("Nils Ohne", "nils@example.de", &blind).await;
    let elsewhere = json!({ "name": "Eva Extern", "email": "eva@example.de", "password": PASSWORD });
    let r = t.raw(Method::POST, "/api/admin/users", Some(elsewhere), Some(&Who::Owner)).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    t.org_setting("reports.allow_external_recipients", json!(true)).await;

    let fake = Fake::default();
    let mut seen = Vec::new();
    for address in ["partner@example.de", "eva@example.de", "ole@example.de", "nils@example.de"] {
        let mut body = t.report_body(&dashboard, json!([{ "email": address }]));
        body["formats"] = json!(["pdf"]);
        let r = t.create(&writer, body).await;
        assert_eq!(r.status, StatusCode::CREATED, "{address}: {}", r.body);
        let id = r.body["id"].as_str().unwrap().to_string();
        let r = t.call(&writer, Method::POST, &format!("/reports/{id}/send"), None).await;
        assert!(r.status.is_success(), "{address}: {}", r.body);
        t.run(&fake).await;
        let mails: Vec<_> = fake.take().into_iter().map(|m| (m.to, m.unsubscribe.is_some())).collect();
        let r = t.call(&writer, Method::GET, &format!("/reports/{id}/runs"), None).await;
        let run = &r.body["items"][0];
        let said = ["status", "error", "recipients", "sent", "skippedRecipients"].map(|k| run[k].clone());
        seen.push((mails, said));
    }
    let [partner, eva, ole, nils] = &seen[..] else { unreachable!() };
    assert_eq!(partner.0, [("partner@example.de".to_string(), true)]);
    assert_eq!(eva.0, [("eva@example.de".to_string(), true)]);
    assert_eq!(partner.1, eva.1);
    // A member is held to the rules for members: with read rights a member's mail, without none.
    assert_eq!(ole.0, [("ole@example.de".to_string(), false)]);
    assert!(nils.0.iter().all(|(to, _)| to != "nils@example.de"), "{:?}", nils.0);
    // The mark of a member's address is no unsubscribe.
    let (unsubscribed,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM audit_events WHERE action = 'report.unsubscribed'")
            .fetch_one(&t.state.db)
            .await
            .unwrap();
    assert_eq!(unsubscribed, 0);
    t.finish().await;
}

/// The recipients of a report in the database, read as 0.8.9 reads them: it refuses a field it does
/// not know, and then the report has no recipients at all.
async fn recipients_for_089(t: &TestApp, id: &str) -> Vec<(Option<String>, Option<String>)> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Recipient {
        #[serde(default)]
        user_id: Option<String>,
        #[serde(default)]
        email: Option<String>,
    }
    let (stored,): (String,) =
        sqlx::query_as("SELECT recipients FROM reports WHERE id = $1").bind(id).fetch_one(&t.state.db).await.unwrap();
    let list: Vec<Recipient> = serde_json::from_str(&stored).unwrap_or_else(|e| panic!("{e}: {stored}"));
    list.into_iter().map(|r| (r.user_id, r.email)).collect()
}

/// An address that was a member's when the report was saved, or at a run, gets nothing once the
/// account is deleted, leaves the organization or changes its address, also after a save.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_address_that_was_a_members_never_becomes_an_outside_address_by_itself() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let writer = t.report_writer().await;
    let (gone, _) = t.person("Gero Weg", "gero@example.de", "viewer").await;
    let (left, _) = t.person("Lina Raus", "lina@example.de", "viewer").await;
    let (renamed, _) = t.person("Nora Neu", "nora@example.de", "viewer").await;
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    let addresses =
        ["gero@example.de", "lina@example.de", "nora@example.de", "spaeter@example.de", "partner@example.de"];
    let list: Vec<_> = addresses.iter().map(|a| json!({ "email": a })).collect();
    let mut body = t.report_body(&dashboard, json!(list));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&writer, body.clone()).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let id = r.body["id"].as_str().unwrap().to_string();
    let as_typed: Vec<_> = addresses.iter().map(|a| (None, Some(a.to_string()))).collect();
    assert_eq!(recipients_for_089(&t, &id).await, as_typed);
    // One of them becomes a member after the save; the run notices.
    let (later, _) = t.person("Sina Später", "spaeter@example.de", "viewer").await;
    let fake = Fake::default();
    let r = t.call(&writer, Method::POST, &format!("/reports/{id}/send"), None).await;
    assert!(r.status.is_success(), "{}", r.body);
    t.run(&fake).await;
    assert_eq!(fake.take().len(), 5);
    assert_eq!(recipients_for_089(&t, &id).await, as_typed);

    // The account goes with its membership, as when a server admin deletes it.
    for sql in ["DELETE FROM org_members WHERE user_id = $1", "DELETE FROM users WHERE id = $1"] {
        sqlx::query(sql).bind(&gone).execute(&t.state.db).await.unwrap();
    }
    for member in [&left, &later] {
        let r = t.call(&Who::Owner, Method::DELETE, &format!("/members/{member}"), None).await;
        assert!(r.status.is_success(), "{}", r.body);
    }
    sqlx::query("UPDATE users SET email = 'neu@example.de' WHERE id = $1")
        .bind(&renamed)
        .execute(&t.state.db)
        .await
        .unwrap();
    let only_partner = async |t: &mut TestApp, later: i64| {
        t.advance(later);
        t.run(&fake).await;
        let got: Vec<_> = fake.take().into_iter().map(|m| m.to).collect();
        assert_eq!(got, ["partner@example.de"]);
        assert_eq!(t.runs(&id).await[0]["skippedRecipients"], 4);
    };
    only_partner(&mut t, HOUR).await;
    // A save that keeps the addresses does not change that.
    let path = format!("/reports/{id}");
    body["version"] = t.call(&writer, Method::GET, &path, None).await.body["version"].clone();
    let r = t.call(&writer, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(recipients_for_089(&t, &id).await, as_typed);
    only_partner(&mut t, 24 * HOUR).await;

    // Taken off the report and added again, it is an outside address like any other.
    let mut version = r.body["version"].clone();
    for list in [json!([{ "email": "partner@example.de" }]), body["recipients"].clone()] {
        body["recipients"] = list;
        body["version"] = version;
        let r = t.call(&writer, Method::PUT, &path, Some(body.clone())).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        version = r.body["version"].clone();
    }
    t.advance(24 * HOUR);
    t.run(&fake).await;
    let got: Vec<_> = fake.take().into_iter().map(|m| (m.to, m.unsubscribe.is_some())).collect();
    assert_eq!(got.len(), 5, "{got:?}");
    assert!(got.iter().all(|(_, link)| *link), "{got:?}");
    t.finish().await;
}

/// An admin, who sees the members' addresses, changes and resumes a report that has one of them,
/// and is still told about a new one.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_admin_changes_and_resumes_a_report_that_has_a_members_address() {
    let mut t = TestApp::new().await;
    let dashboard = t.dashboard(None).await;
    let writer = t.report_writer().await;
    t.person("Ole Viewer", "ole@example.de", "viewer").await;
    t.person("Pia Viewer", "pia@example.de", "viewer").await;
    t.org_setting("reports.allow_external_recipients", json!(true)).await;
    let mut body = t.report_body(&dashboard, json!([{ "email": "ole@example.de" }]));
    body["formats"] = json!(["pdf"]);
    let r = t.create(&writer, body.clone()).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let path = format!("/reports/{}", r.body["id"].as_str().unwrap());

    body["version"] = r.body["version"].clone();
    body["schedule"]["time"] = json!("11:00");
    let r = t.call(&Who::Owner, Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    for step in ["pause", "resume"] {
        let version = t.call(&Who::Owner, Method::GET, &path, None).await.body["version"].clone();
        let send = json!({ "version": version });
        let r = t.call(&Who::Owner, Method::POST, &format!("{path}/{step}"), Some(send)).await;
        assert_eq!(r.status, StatusCode::OK, "{step}: {}", r.body);
        body["version"] = r.body["version"].clone();
    }
    body["recipients"] = json!([{ "email": "ole@example.de" }, { "email": "pia@example.de" }]);
    let r = t.call(&Who::Owner, Method::PUT, &path, Some(body)).await;
    assert_eq!(reason(&r), "reports.recipient_is_account", "{}", r.body);
    let fake = Fake::default();
    t.advance(2 * HOUR);
    t.run(&fake).await;
    assert_eq!(fake.take().into_iter().map(|m| m.to).collect::<Vec<_>>(), ["ole@example.de"]);
    t.finish().await;
}
