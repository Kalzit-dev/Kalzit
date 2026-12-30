//! Helpers shared by the integration tests.

// Each test binary compiles this module and uses only part of it.
#![allow(dead_code)]

use std::sync::Arc;

use kalzit::app::AppState;

/// How long a test waits for something that happens by itself (a background job, a reload)
/// before it calls it a hang. It only guards against hangs on slow CI runners; the test asserts
/// the behaviour itself.
pub const HANG_GUARD: std::time::Duration = std::time::Duration::from_secs(60);

/// A temporary directory that passes the data directory check: closed to group and others on
/// Unix (`tempfile` creates it with the umask's mode, often 0755). On Windows it keeps the ACL of
/// the user's temporary folder, which the ACL check accepts.
pub fn private_tempdir() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    }
    dir
}

/// Ends a test app: stops its background work and closes its databases, then deletes its data
/// directory. Windows cannot delete a file that is still open, and a `TempDir` that is simply
/// dropped ignores that error, so every test app's `kalzit.db` stayed behind in the temporary
/// folder. Deleting here fails the test instead.
pub struct Finish {
    state: AppState,
    dir: Arc<tempfile::TempDir>,
    schema: Option<PgSchema>,
}

impl Finish {
    /// For the app on `state` whose data directory is `dir`. The app keeps its own handle on
    /// `dir`; it must be gone before `finish` runs.
    pub fn new(state: AppState, dir: Arc<tempfile::TempDir>) -> Self {
        Self { state, dir, schema: None }
    }

    /// Also drops the app's PostgreSQL schema (`database`), once the app is closed.
    pub fn with_schema(mut self, schema: Option<PgSchema>) -> Self {
        self.schema = schema;
        self
    }

    pub async fn finish(self) {
        self.state.close().await;
        drop(self.state);
        remove_dir(Arc::try_unwrap(self.dir).expect("the test app still holds its data directory"));
        if let Some(schema) = self.schema {
            schema.drop_now().await;
        }
    }
}

/// Deletes a test's temporary directory and fails the test when that does not work, where a
/// dropped `TempDir` would give up silently (see `Finish`).
pub fn remove_dir(dir: tempfile::TempDir) {
    let path = dir.path().to_path_buf();
    if let Err(e) = dir.close() {
        panic!("the data directory {} was not deleted: {e}", path.display());
    }
}

/// Whether the environment variable `name` is `1`.
fn flag(name: &str) -> bool {
    std::env::var(name).is_ok_and(|v| v == "1")
}

/// The PostgreSQL test database (`KALZIT_TEST_POSTGRES_URL`), or `None` where none is set. Where
/// one is expected (`KALZIT_TEST_REQUIRE_POSTGRES=1`, as in the CI jobs on PostgreSQL, or
/// `KALZIT_TEST_REQUIRE_DATABASES=1`), a missing URL fails the test instead of skipping it.
pub fn postgres_base() -> Option<String> {
    match std::env::var("KALZIT_TEST_POSTGRES_URL") {
        Ok(url) if !url.is_empty() => Some(url),
        _ if flag("KALZIT_TEST_REQUIRE_POSTGRES") || flag("KALZIT_TEST_REQUIRE_DATABASES") => {
            panic!("KALZIT_TEST_POSTGRES_URL is not set, but PostgreSQL is required (KALZIT_TEST_REQUIRE_*=1)")
        }
        _ => None,
    }
}

/// `postgres_base` for a test that only runs on PostgreSQL: says what was not run without it.
/// Straight to stderr: cargo hides what a passed test prints, and this one passes without running.
pub fn postgres_url(what: &str) -> Option<String> {
    let url = postgres_base();
    if url.is_none() {
        use std::io::Write;
        let _ = writeln!(std::io::stderr(), "KALZIT_TEST_POSTGRES_URL not set, {what} not run");
    }
    url
}

/// A throwaway schema on the PostgreSQL test database, dropped with everything in it when the
/// test is done: by `drop_now` where the test gets there, otherwise (a failed test) when the
/// guard is dropped.
pub struct PgSchema {
    base: String,
    name: String,
    /// The database URL that works in the schema.
    pub url: String,
    dropped: bool,
}

/// A throwaway schema on the PostgreSQL database at `base`.
pub async fn postgres_schema(base: &str) -> PgSchema {
    let name = format!("kalzit_test_{}", uuid::Uuid::now_v7().simple());
    sqlx::any::install_default_drivers();
    let admin = sqlx::AnyPool::connect(base).await.unwrap();
    // The schema name is a fixed prefix plus UUID hex digits, so it is safe to splice in.
    sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {name}"))).execute(&admin).await.unwrap();
    admin.close().await;
    let sep = if base.contains('?') { '&' } else { '?' };
    let url = format!("{base}{sep}options=-csearch_path%3D{name}");
    PgSchema { base: base.to_string(), name, url, dropped: false }
}

impl PgSchema {
    /// Drops the schema now; fails the test when that does not work.
    pub async fn drop_now(mut self) {
        self.dropped = true;
        drop_schema(&self.base, &self.name).await.unwrap();
    }
}

impl Drop for PgSchema {
    fn drop(&mut self) {
        if self.dropped {
            return;
        }
        // Drop cannot wait on the test's runtime, so a thread of its own does the work. A lock
        // the ended test still holds gives up after the lock timeout rather than hanging.
        let (base, name) = (self.base.clone(), self.name.clone());
        let done = std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
            runtime.block_on(drop_schema(&base, &name)).map_err(std::io::Error::other)
        })
        .join();
        if !matches!(done, Ok(Ok(()))) {
            eprintln!("the test schema {} was not dropped", self.name);
        }
    }
}

async fn drop_schema(base: &str, name: &str) -> Result<(), sqlx::Error> {
    sqlx::any::install_default_drivers();
    let admin = sqlx::AnyPool::connect(base).await?;
    let mut conn = admin.acquire().await?;
    sqlx::query("SET lock_timeout = '10s'").execute(&mut *conn).await?;
    // A fixed prefix plus hex digits (`postgres_schema`): safe to splice in.
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA IF EXISTS {name} CASCADE"))).execute(&mut *conn).await?;
    drop(conn);
    admin.close().await;
    Ok(())
}

/// What a fake Graphite was asked for: the `target` and `maxDataPoints` of every render request.
#[derive(Clone, Default)]
pub struct GraphiteAsked(Arc<std::sync::Mutex<Vec<(String, String)>>>);

impl GraphiteAsked {
    pub fn all(&self) -> Vec<(String, String)> {
        self.0.lock().unwrap().clone()
    }
}

/// A Graphite that answers every `render` with one series of one point and keeps what it was
/// asked: a target with `$__interval_ms` in it shows the interval a run used, `maxDataPoints`
/// the points. Its address and the record.
#[expect(clippy::disallowed_methods, reason = "a fake data source, not an API route")]
pub async fn fake_graphite() -> (std::net::SocketAddr, GraphiteAsked) {
    type Params = axum::extract::Query<std::collections::HashMap<String, String>>;
    let asked = GraphiteAsked::default();
    let keep = asked.clone();
    let app = axum::Router::new().route(
        "/render",
        axum::routing::get(move |axum::extract::Query(q): Params| {
            let keep = keep.clone();
            async move {
                let target = q.get("target").cloned().unwrap_or_default();
                let points = q.get("maxDataPoints").cloned().unwrap_or_default();
                keep.0.lock().unwrap().push((target.clone(), points));
                let from = q.get("from").and_then(|f| f.parse::<i64>().ok()).unwrap_or(0);
                axum::Json(serde_json::json!([{ "target": target, "datapoints": [[1.0, from]] }]))
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (addr, asked)
}

/// A TigerGraph (GSQL server, 4.x paths) whose graph `kunden` answers every interpreted query
/// with live graph data: customers `Kunde:1` (K-1003, Anna Weber) and `Kunde:2` (K-2001, Bernd
/// Verborgen), supplier `Lieferant:9`, `KAUFT` from both customers, `KENNT` between them and
/// `LIEFERT` from the supplier to Anna. Every vertex carries `geheim`, a property no panel names.
/// A query with `FEHLER` in it fails with a message that names the server's insides. The user
/// `leser` only reads (a queryreader). Its address and how many queries it ran.
#[expect(clippy::disallowed_methods, reason = "a fake data source, not an API route")]
pub async fn fake_tigergraph() -> (std::net::SocketAddr, Arc<std::sync::atomic::AtomicUsize>) {
    let runs = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = runs.clone();
    use axum::routing::{get, post};
    use serde_json::json;
    fn reply(status: u16, v: serde_json::Value) -> axum::response::Response {
        use axum::response::IntoResponse;
        let status = axum::http::StatusCode::from_u16(status).unwrap();
        (status, [("content-type", "application/json")], v.to_string()).into_response()
    }
    let vertex = |ty: &str, id: &str, attributes: serde_json::Value| json!({ "v_id": id, "v_type": ty, "attributes": attributes });
    let edge = |ty: &str, from: (&str, &str), to: (&str, &str)| {
        json!({ "e_type": ty, "from_type": from.0, "from_id": from.1, "to_type": to.0, "to_id": to.1,
                "directed": true, "attributes": {} })
    };
    let results = json!([
        { "R": [
            vertex("Kunde", "1", json!({ "kundennr": "K-1003", "name": "Anna Weber", "geheim": "IBAN-4711" })),
            vertex("Kunde", "2", json!({ "kundennr": "K-2001", "name": "Bernd Verborgen", "geheim": "IBAN-4712" })),
            vertex("Lieferant", "9", json!({ "name": "Südvertrieb KG", "geheim": "IBAN-4719" }))
        ] },
        { "@@edges": [
            edge("KAUFT", ("Kunde", "1"), ("Lieferant", "9")),
            edge("KAUFT", ("Kunde", "2"), ("Lieferant", "9")),
            edge("KENNT", ("Kunde", "1"), ("Kunde", "2")),
            edge("LIEFERT", ("Lieferant", "9"), ("Kunde", "1"))
        ] }
    ]);
    let schema = json!({ "error": false, "results": {
        "GraphName": "kunden",
        "VertexTypes": [
            { "Name": "Kunde", "PrimaryId": { "AttributeName": "id", "AttributeType": { "Name": "STRING" } },
              "Attributes": [{ "AttributeName": "kundennr", "AttributeType": { "Name": "STRING" } },
                             { "AttributeName": "name", "AttributeType": { "Name": "STRING" } },
                             { "AttributeName": "geheim", "AttributeType": { "Name": "STRING" } }] },
            { "Name": "Lieferant", "PrimaryId": { "AttributeName": "id", "AttributeType": { "Name": "STRING" } },
              "Attributes": [{ "AttributeName": "name", "AttributeType": { "Name": "STRING" } },
                             { "AttributeName": "geheim", "AttributeType": { "Name": "STRING" } }] }
        ],
        "EdgeTypes": [
            { "Name": "KAUFT", "IsDirected": true, "FromVertexTypeName": "Kunde", "ToVertexTypeName": "Lieferant", "Config": {}, "Attributes": [] },
            { "Name": "KENNT", "IsDirected": true, "FromVertexTypeName": "Kunde", "ToVertexTypeName": "Kunde", "Config": {}, "Attributes": [] },
            { "Name": "LIEFERT", "IsDirected": true, "FromVertexTypeName": "Lieferant", "ToVertexTypeName": "Kunde", "Config": {}, "Attributes": [] }
        ]
    } });
    let app = axum::Router::new()
        .route("/gsql/v1/schema/graphs/{g}", get(move || {
            let schema = schema.clone();
            async move { reply(200, schema) }
        }))
        .route(
            "/gsql/v1/users/{name}",
            get(|| async {
                reply(
                    200,
                    json!({ "error": false, "message": "", "results": { "name": "leser", "isSuperUser": false,
                        "disabled": false, "roles": { "kunden": ["queryreader"] },
                        "privileges": { "kunden": { "privileges": ["READ_SCHEMA", "READ_DATA"] } } } }),
                )
            }),
        )
        .route("/gsql/v1/queries", get(|| async { reply(200, json!({ "error": false, "message": "", "results": [] })) }))
        .route(
            "/gsql/v1/queries/info",
            get(|| async { reply(200, json!({ "error": false, "message": "", "results": [] })) }),
        )
        .route(
            "/gsql/v1/queries/interpret",
            post(move |body: String| {
                let results = results.clone();
                counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                async move {
                if body.contains("FEHLER") {
                    return reply(
                        400,
                        json!({ "error": true, "message": "Interner Fehler auf tg-intern.kunden.example bei FEHLER" }),
                    );
                }
                reply(200, json!({ "error": false, "message": "", "results": results }))
                }
            }),
        )
        .route(
            "/restpp/version",
            get(|| async { reply(200, json!({ "error": false, "message": "TigerGraph version: 4.1.2" })) }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (addr, runs)
}

/// The database for a test app that runs on either database: a throwaway schema on PostgreSQL
/// where `KALZIT_TEST_POSTGRES_URL` is set (its `url` goes into `database.url`, and the app keeps
/// the guard), otherwise `None` (SQLite in the data directory).
pub async fn database() -> Option<PgSchema> {
    match postgres_base() {
        Some(base) => Some(postgres_schema(&base).await),
        None => None,
    }
}

/// Kalzit's database at `url` through a single connection: a request uses one at a time, so every
/// request works on it. One that asks for a second while it holds the first gets none and fails.
/// Together with `cold_settings`: settings found in the cache need no connection.
pub async fn one_connection(url: &str) -> sqlx::AnyPool {
    kalzit::db::connect(url, 1).await.unwrap()
}

/// Forgets the settings `state` keeps in memory, so the next request reads them from the
/// database, as the first one after a start or a change does.
pub fn cold_settings(state: &AppState) {
    kalzit::settings::cache(state).invalidate_all_here();
}

/// Line-end characters behind a `--` comment, each with a query whose second column stands behind
/// it: the server answers two columns where the character ends the comment.
pub fn line_end_queries(from: &str) -> Vec<(char, String)> {
    ['\n', '\r', '\u{b}', '\u{c}', '\u{85}', '\u{2028}', '\u{2029}']
        .map(|end| (end, format!("SELECT 1 AS a -- x{end}, 2 AS b\n{from}")))
        .to_vec()
}

/// A query of the numbers 1 and 2 with comments between its parts, and one that names a column
/// that does not exist behind them.
pub fn commented_queries(from: &str) -> [String; 2] {
    ["2", "kalzit_none"].map(|b| format!("SELECT /* ä\n 'b */ 1 AS a, -- it's; c\n /* d */ {b} AS b -- e\n{from}"))
}

/// A query of the numbers 1 and 2 with `hint` and a comment.
pub fn hinted_query(hint: &str, from: &str) -> String {
    format!("SELECT {hint} 1 AS a, -- b\n 2 AS b\n{from}")
}

/// The text Kalzit sends for `sql`: without its comments, with its hint.
pub fn sent(engine: kalzit::datasources::sql::Engine, sql: &str) -> String {
    use kalzit::datasources::sql::{Context, prepare};
    let variables = std::collections::BTreeMap::new();
    let context = Context {
        range: kalzit::shapes::TimeRange { from: 0, to: 60_000 },
        interval_ms: 1_000,
        variables: &variables,
        identifiers: None,
        identifier_variables: None,
        filters: &[],
        column_types: None,
    };
    let sent = prepare(sql, engine, &context).unwrap().sql;
    assert!(sent.contains("/*") == sql.contains("/*+") && !sent.contains("--"), "{engine:?}: {sent}");
    sent
}

/// Queries that ask the server for the length of a string in the ways to write one, as far as the
/// statement check takes them, with the length by the check's reading: `None` where the string
/// holds digits of bytes or bits. The second column is always 2. `length` is the server's function
/// that counts characters.
pub fn string_queries(
    engine: kalzit::datasources::sql::Engine,
    length: &str,
    from: &str,
) -> Vec<(String, Option<i64>)> {
    use kalzit::datasources::sql::{Context, Engine, prepare, quoted_ranges};
    let variables = std::collections::BTreeMap::new();
    let mut queries = Vec::new();
    for prefix in ["", "n", "N", "e", "E", "b", "B", "x", "X", "r", "R", "q", "_utf8mb4", "1e", "é"] {
        // A longer word before a string is a character set (MySQL) or a type (PostgreSQL, where the
        // test creates these two); the other servers know neither. InfluxDB 3 has no `N'...'`.
        let known = match prefix {
            "n" | "N" => engine != Engine::DataFusion,
            "_utf8mb4" => matches!(engine, Engine::MySql | Engine::Postgres),
            "é" => engine != Engine::DataFusion,
            _ => true,
        };
        if !known {
            continue;
        }
        for (open, close) in [("'", "'"), ("\"", "\""), ("$$", "$$"), ("$t$", "$t$"), ("'''", "'''"), ("'[", "]'")] {
            for body in [
                "a", "01", "1F", "ä€", "a\nb", "a]b", "a'b", "a\"b", "a''b", "''a", "a\"\"b", "a\\", "a\\\\", "a\\'b",
                "a\\\"b", "a\\''b", "a\\\\''b", "a$b", "a$$b", "a'\n'b", "a' 'b", "a--b", "a/*b",
            ] {
                let sql = format!("SELECT {length}({prefix}{open}{body}{close}) AS a, {length}('bc') AS b {from}");
                let context = Context {
                    range: kalzit::shapes::TimeRange { from: 0, to: 60_000 },
                    interval_ms: 1_000,
                    variables: &variables,
                    identifiers: None,
                    identifier_variables: None,
                    filters: &[],
                    column_types: None,
                };
                let Ok(sent) = prepare(&sql, engine, &context) else { continue };
                assert_eq!(sent.sql, sql, "{engine:?}");
                let strings = quoted_ranges(&sql, engine).unwrap();
                // Two parts are the string and `'bc'`.
                let [(at, name), _] = strings.as_slice() else { continue };
                if *name {
                    continue;
                }
                let before = sql[..at.start].chars().next_back().unwrap().to_ascii_lowercase();
                let text = &sql[at.clone()];
                let expected = if let Some(rest) = text.strip_prefix('$') {
                    let tag = rest.find('$').unwrap() + 2;
                    Some(text[tag..text.len() - tag].chars().count())
                } else if before == 'b' || before == 'x' {
                    // DataFusion takes the length of text only.
                    if engine == Engine::DataFusion {
                        continue;
                    }
                    // These take hexadecimal digits in pairs only.
                    let pairs = matches!(engine, Engine::MySql | Engine::Sqlite);
                    if before == 'x' && pairs && text.len() % 2 == 1 {
                        continue;
                    }
                    None
                } else {
                    let escapes = matches!(engine, Engine::MySql | Engine::ClickHouse) || before == 'e';
                    let quote = text.chars().next().unwrap();
                    let mut inner = text[1..text.len() - 1].chars();
                    let mut count = 0;
                    while let Some(c) = inner.next() {
                        if c == quote || (c == '\\' && escapes) {
                            let escaped = inner.next();
                            // ClickHouse keeps the backslash where it escapes nothing.
                            if engine == Engine::ClickHouse && escaped == Some(']') {
                                count += 1;
                            }
                        }
                        count += 1;
                    }
                    Some(count)
                };
                queries.push((sql, expected.map(|n| n as i64)));
            }
        }
    }
    println!("{engine:?}: {} strings", queries.len());
    assert!(queries.len() > 12, "{engine:?}: {queries:?}");
    queries
}

/// Queries of a column named in the ways to quote a name, as far as the statement check takes them,
/// with the name by the check's reading. The second column is always `b`.
pub fn name_queries(engine: kalzit::datasources::sql::Engine, from: &str) -> Vec<(String, String)> {
    use kalzit::datasources::sql::{Context, prepare, quoted_ranges};
    let variables = std::collections::BTreeMap::new();
    let mut queries = Vec::new();
    for (open, close) in [('"', '"'), ('`', '`'), ('[', ']')] {
        for body in
            ["a", "a'b", "a''b", "a\"b", "a\"\"b", "a`b", "a``b", "a]b", "a]]b", "a[b", "a\\", "a\\b", "a--b", "a/*b"]
        {
            let sql = format!("SELECT 1 AS {open}{body}{close}, 2 AS b {from}");
            let context = Context {
                range: kalzit::shapes::TimeRange { from: 0, to: 60_000 },
                interval_ms: 1_000,
                variables: &variables,
                identifiers: None,
                identifier_variables: None,
                filters: &[],
                column_types: None,
            };
            let Ok(sent) = prepare(&sql, engine, &context) else { continue };
            assert_eq!(sent.sql, sql, "{engine:?}");
            let names = quoted_ranges(&sql, engine).unwrap();
            let [(at, true)] = names.as_slice() else { continue };
            let doubled = format!("{close}{close}");
            let name = sql[at.start + 1..at.end - 1].replace(&doubled, &close.to_string());
            queries.push((sql, name));
        }
    }
    println!("{engine:?}: {} names", queries.len());
    assert!(queries.len() > 5, "{engine:?}: {queries:?}");
    queries
}

/// What a server answered to a query: the names of its columns and the numbers of its first row.
#[derive(Debug)]
pub struct Answer {
    pub names: Vec<String>,
    pub numbers: Vec<Option<i64>>,
}

/// A number a server wrote as a number or as text.
pub fn number(value: &serde_json::Value) -> Option<i64> {
    value.as_i64().or_else(|| value.as_str()?.trim().parse().ok())
}

/// Asks a server every query of `string_queries` and `name_queries` and returns each answer that
/// differs from the check's reading, errors included, so that a test shows all of them at once.
pub async fn reading_differences(
    server: &str,
    engine: kalzit::datasources::sql::Engine,
    length: &str,
    from: &str,
    mut ask: impl AsyncFnMut(String) -> Result<Answer, String>,
) -> Vec<String> {
    use kalzit::datasources::sql::Engine;
    let mut differences = Vec::new();
    for (sql, expected) in string_queries(engine, length, from) {
        let answer = ask(sql.clone()).await.map(|answer| answer.numbers);
        // The length of bytes and bits is not compared, only the column after them.
        let same = match answer.as_deref() {
            Ok([first, second]) => (expected.is_none() || *first == expected) && *second == Some(2),
            _ => false,
        };
        if !same {
            differences.push(format!("{server}: {sql:?}: expected {expected:?} and 2, answered {answer:?}"));
        }
    }
    // Oracle writes names without quotes in capital letters.
    let second = if engine == Engine::Oracle { "B" } else { "b" };
    for (sql, expected) in name_queries(engine, from) {
        let answer = ask(sql.clone()).await.map(|answer| answer.names);
        if answer.as_ref().is_ok_and(|names| *names == [expected.as_str(), second]) {
            continue;
        }
        differences.push(format!("{server}: {sql:?}: expected {expected:?} and {second:?}, answered {answer:?}"));
    }
    differences
}

/// Fails with the whole list.
pub fn assert_no_differences(differences: &[String]) {
    assert!(differences.is_empty(), "{} differences:\n{}", differences.len(), differences.join("\n"));
}

/// The statement check ends a comment where the server does, or refuses the query. `columns` has
/// the number of columns the server answered to each of `line_end_queries`.
pub fn comments_end_alike(engine: kalzit::datasources::sql::Engine, from: &str, columns: &[usize]) {
    use kalzit::datasources::sql::{Context, prepare};
    let variables = std::collections::BTreeMap::new();
    let queries = line_end_queries(from);
    assert_eq!(columns.len(), queries.len());
    let ends: Vec<char> = queries.iter().zip(columns).filter(|(_, n)| **n == 2).map(|((end, _), _)| *end).collect();
    println!("{engine:?} ends a comment at {ends:?}");
    assert!(ends.contains(&'\n'), "{engine:?}: {columns:?}");
    for (end, sql) in queries {
        let context = Context {
            range: kalzit::shapes::TimeRange { from: 0, to: 60_000 },
            interval_ms: 1_000,
            variables: &variables,
            identifiers: None,
            identifier_variables: None,
            filters: &[],
            column_types: None,
        };
        // What passes was read with the comment ending at the line feed only.
        let passes = prepare(&sql, engine, &context).is_ok();
        assert_eq!(passes, end == '\n', "{engine:?} {end:?}");
        assert!(!passes || ends.contains(&end), "{engine:?} {end:?}");
    }
}
