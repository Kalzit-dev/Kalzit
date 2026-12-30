//! Graphite, Redis, Oracle and ClickHouse's native protocol against real servers, through the
//! router. Each test needs its `KALZIT_TEST_<SOURCE>_URL`; the CI job `datasources-sql-kv` sets all
//! of them from service containers together with `KALZIT_TEST_REQUIRE_DATABASES=1`, which turns a
//! missing URL into a failure. Elsewhere (Windows, a laptop) a missing URL skips the test with a
//! printed notice.
//!
//! - `KALZIT_TEST_GRAPHITE_URL`: `http://host:port` of graphite-web, and
//!   `KALZIT_TEST_GRAPHITE_CARBON`: `host:port` of carbon's plaintext listener, to write test data
//! - `KALZIT_TEST_REDIS_URL`: `redis://host:port` with a user that may create ACL users (the test
//!   makes a read-only one for Kalzit); `KALZIT_TEST_REDIS_MODULES=1` requires JSON, search and
//!   time series (Redis 8 or Redis Stack)
//! - `KALZIT_TEST_ORACLE_URL`: `oracle://user:password@host:port/service` of a user that may
//!   create tables in its schema
//! - `KALZIT_TEST_CLICKHOUSE_NATIVE_URL`: `clickhouse://user:password@host:port/database` (the
//!   native protocol, port 9000)
//!
//! Units of each kind run on every build in the kind's own module.

mod common;
mod source_harness;

use std::time::Duration;

use serde_json::{Value, json};
use source_harness::{T, env, parts, types};
use tokio::io::{AsyncWriteExt, BufStream};

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64
}

impl T {
    /// Runs one query over the last ten minutes.
    async fn recent(&self, id: &str, query: Value, variables: Value) -> Value {
        let now = now_ms();
        self.query_over(id, query, variables, (now - 600_000, now + 60_000)).await
    }
}

fn field<'a>(result: &'a Value, name: &str) -> &'a Value {
    result["result"]["frame"]["fields"]
        .as_array()
        .and_then(|f| f.iter().find(|f| f["name"] == name))
        .map_or(&Value::Null, |f| &f["values"])
}

// ---- Graphite ----

/// Sends lines in carbon's plaintext protocol (`path value timestamp`), which confirms nothing.
async fn carbon_send(carbon: &str, lines: &str) {
    let mut socket = tokio::net::TcpStream::connect(carbon).await.unwrap();
    socket.write_all(lines.as_bytes()).await.unwrap();
    socket.shutdown().await.unwrap();
}

/// Graphite: targets with functions and variables, tags, the schema, refused variable values.
#[tokio::test]
async fn graphite_renders_targets_and_lists_metrics() {
    let Some(url) = env("KALZIT_TEST_GRAPHITE_URL") else { return };
    let Some(carbon) = env("KALZIT_TEST_GRAPHITE_CARBON") else { return };
    // Points a minute apart over the last five minutes, in carbon's plaintext protocol.
    let now = now_ms() / 1000;
    let mut lines = String::new();
    for (i, back) in [300, 240, 180, 120, 60].iter().enumerate() {
        lines.push_str(&format!("kalzit.test.requests {} {}\n", 10 + i, now - back));
        lines.push_str(&format!("kalzit.test.errors {} {}\n", i, now - back));
    }
    carbon_send(&carbon, &lines).await;

    let t = T::new().await;
    let id = t.create("graphite", json!({ "url": url }), json!({})).await;
    let h = t.health(&id).await;
    assert_eq!(h["ok"], true, "{h}");

    // Carbon writes each series to disk shortly after it receives it, one after the other: wait
    // until both have points, since the sum below has a value as soon as either has. Carbon's
    // plaintext protocol confirms nothing, and carbon drops the points of a new series for good
    // when its limit of new series per minute (MAX_CREATES_PER_MINUTE, 50) is used up, which its
    // own and statsd's series nearly do in a fresh container's first minute. So the points are
    // sent again while a series is missing: the same values at the same times, which carbon
    // stores once.
    let has_points = |r: &Value, name: &str| field(r, name).as_array().is_some_and(|v| v.iter().any(|x| x.is_number()));
    for attempt in 1..=120 {
        let both = t.recent(&id, json!({ "target": "kalzit.test.*" }), json!({})).await;
        if has_points(&both, "kalzit.test.requests") && has_points(&both, "kalzit.test.errors") {
            break;
        }
        assert!(attempt < 120, "carbon has not stored the points of both series after 2 minutes: {both}");
        tokio::time::sleep(Duration::from_secs(1)).await;
        if attempt % 5 == 0 {
            carbon_send(&carbon, &lines).await;
        }
    }
    let r = t.recent(&id, json!({ "target": "sumSeries(kalzit.test.*)" }), json!({})).await;
    assert_eq!(types(&r).first().map(String::as_str), Some("time"), "{r}");
    assert!(field(&r, "sumSeries(kalzit.test.*)").as_array().unwrap().iter().any(|v| v.is_number()), "{r}");

    let r = t.recent(&id, json!({ "target": "aliasByNode(kalzit.test.$m, 2)" }), json!({ "m": "requests" })).await;
    assert!(field(&r, "requests").is_array(), "{r}");
    assert_eq!(r["result"]["frame"]["meta"]["executedQuery"], "aliasByNode(kalzit.test.requests, 2)", "{r}");
    let r = t.recent(&id, json!({ "target": "kalzit.test.$m" }), json!({ "m": "requests),sumSeries(kalzit.*" })).await;
    assert_eq!(r["error"]["code"], "query_rejected", "{r}");
    assert_eq!(r["error"]["reason"], "graphite.variable_characters", "{r}");
    let r = t.recent(&id, json!({ "target": "notAFunction(kalzit.test.requests)" }), json!({})).await;
    assert_eq!(r["error"]["code"], "datasource_error", "{r}");

    let schema = t.schema(&id).await;
    assert_eq!(schema["kind"], "metrics", "{schema}");
    t.finish().await;
}

// ---- Redis ----

/// One RESP connection for setting up test data (writes Kalzit never sends).
struct RedisAdmin(BufStream<tokio::net::TcpStream>);

impl RedisAdmin {
    async fn connect(host: &str, port: u16, auth: Option<(&str, &str)>) -> RedisAdmin {
        let socket = tokio::net::TcpStream::connect((host, port)).await.unwrap();
        let mut admin = RedisAdmin(BufStream::new(socket));
        if let Some((user, password)) = auth {
            let r = admin.call(&["AUTH", user, password]).await;
            assert_eq!(r, kalzit::datasources::redis::resp::Reply::Status("OK".into()));
        }
        admin
    }

    async fn call(&mut self, args: &[&str]) -> kalzit::datasources::redis::resp::Reply {
        use kalzit::datasources::redis::resp;
        let args: Vec<Vec<u8>> = args.iter().map(|a| a.as_bytes().to_vec()).collect();
        self.0.write_all(&resp::encode(&args)).await.unwrap();
        self.0.flush().await.unwrap();
        let mut budget = 1 << 20;
        resp::read(&mut self.0, &mut budget).await.unwrap()
    }

    /// A command that must succeed.
    async fn ok(&mut self, args: &[&str]) {
        let r = self.call(args).await;
        assert!(!matches!(r, kalzit::datasources::redis::resp::Reply::Error(_)), "{args:?}: {r:?}");
    }
}

/// Redis: every result form, the key schema, refused writes, and an argument that cannot become a
/// second command.
#[tokio::test]
async fn redis_reads_by_type_and_refuses_writes() {
    use kalzit::datasources::redis::resp::Reply;
    let Some(url) = env("KALZIT_TEST_REDIS_URL") else { return };
    let modules_required = std::env::var("KALZIT_TEST_REDIS_MODULES").is_ok_and(|v| v == "1");
    let (host, port, user, password, _) = parts(&url);
    let auth = password.as_deref().map(|p| (if user.is_empty() { "default" } else { user.as_str() }, p));
    let mut admin = RedisAdmin::connect(&host, port, auth).await;
    admin
        .ok(&[
            "DEL",
            "kalzit:user:1",
            "kalzit:counter",
            "kalzit:big",
            "kalzit:list",
            "kalzit:scores",
            "kalzit:events",
            "kalzit:doc:1",
            "kalzit:temp",
        ])
        .await;
    admin.ok(&["HSET", "kalzit:user:1", "name", "Jörg", "alter", "41"]).await;
    admin.ok(&["SET", "kalzit:counter", "42"]).await;
    admin.ok(&["SET", "kalzit:big", "9007199254740993"]).await;
    admin.ok(&["RPUSH", "kalzit:list", "a", "b", "c"]).await;
    admin.ok(&["ZADD", "kalzit:scores", "1.5", "graz", "3", "wien"]).await;
    admin.ok(&["XADD", "kalzit:events", "*", "temp", "21.5", "ort", "Linz"]).await;
    // Kalzit's own login: read commands only.
    admin
        .ok(&[
            "ACL",
            "SETUSER",
            "kalzit-ro",
            "reset",
            "on",
            ">kalzit-ci-redis-ro",
            "~*",
            "-@all",
            "+@read",
            "-@dangerous",
            "+ping",
            "+info",
            "+select",
        ])
        .await;
    let doc = r#"{"ort":"Graz","n":[1,2],"id":9007199254740993}"#;
    let modules = matches!(admin.call(&["JSON.SET", "kalzit:doc:1", "$", doc]).await, Reply::Status(_));
    assert!(modules || !modules_required, "JSON, search and time series are required, but JSON.SET failed");
    let now = now_ms();
    if modules {
        admin.ok(&["TS.CREATE", "kalzit:temp", "LABELS", "area", "nord"]).await;
        admin.ok(&["TS.ADD", "kalzit:temp", &(now - 120_000).to_string(), "1.5"]).await;
        admin.ok(&["TS.ADD", "kalzit:temp", &(now - 60_000).to_string(), "2.5"]).await;
        let _ = admin.call(&["FT.DROPINDEX", "kalzit-idx"]).await;
        admin
            .ok(&[
                "FT.CREATE",
                "kalzit-idx",
                "ON",
                "JSON",
                "PREFIX",
                "1",
                "kalzit:doc:",
                "SCHEMA",
                "$.ort",
                "AS",
                "ort",
                "TAG",
            ])
            .await;
    }

    let t = T::new().await;
    let id = t
        .create(
            "redis",
            json!({ "host": host, "port": port, "user": "kalzit-ro" }),
            json!({ "password": "kalzit-ci-redis-ro" }),
        )
        .await;
    let h = t.health(&id).await;
    assert_eq!(h["ok"], true, "{h}");
    assert!(h["message"].as_str().unwrap().contains("Redis") || h["message"].as_str().unwrap().contains("Valkey"));

    let r = t.recent(&id, json!({ "command": "GET kalzit:counter" }), json!({})).await;
    assert_eq!(field(&r, "value"), &json!([42.0]), "{r}");
    // Whole numbers keep every digit.
    let r = t.recent(&id, json!({ "command": "MGET kalzit:counter kalzit:big" }), json!({})).await;
    assert_eq!(r["result"]["frame"]["fields"][1]["type"], "int64", "{r}");
    assert_eq!(field(&r, "value"), &json!(["42", "9007199254740993"]), "{r}");
    let r = t.recent(&id, json!({ "command": "HGETALL kalzit:user:$id" }), json!({ "id": "1" })).await;
    assert_eq!(field(&r, "field"), &json!(["name", "alter"]), "{r}");
    assert_eq!(field(&r, "value"), &json!(["Jörg", "41"]), "{r}");
    let r = t.recent(&id, json!({ "command": "ZREVRANGE kalzit:scores 0 -1 WITHSCORES" }), json!({})).await;
    assert_eq!(field(&r, "member"), &json!(["wien", "graz"]), "{r}");
    assert_eq!(field(&r, "score"), &json!([3.0, 1.5]), "{r}");
    let r = t.recent(&id, json!({ "command": "LRANGE kalzit:list 0 -1" }), json!({})).await;
    assert_eq!(field(&r, "value"), &json!(["a", "b", "c"]), "{r}");
    let r =
        t.recent(&id, json!({ "command": "MGET $keys" }), json!({ "keys": ["kalzit:counter", "kalzit:none"] })).await;
    assert_eq!(field(&r, "key"), &json!(["kalzit:counter", "kalzit:none"]), "{r}");
    assert_eq!(field(&r, "value"), &json!([42.0, null]), "{r}");
    let r = t.recent(&id, json!({ "command": "XRANGE kalzit:events - +" }), json!({})).await;
    let doc = &r["result"]["documents"]["documents"][0];
    assert_eq!(doc["ort"], "Linz", "{r}");
    assert!(doc["_time"].is_i64(), "{r}");
    let r = t.recent(&id, json!({ "command": "SCAN 0 MATCH kalzit:* COUNT 1000" }), json!({})).await;
    assert!(field(&r, "key").as_array().is_some_and(|k| k.contains(&json!("kalzit:counter"))), "{r}");

    if modules {
        let r = t.recent(&id, json!({ "command": "JSON.GET kalzit:doc:1 $" }), json!({})).await;
        let big = json!({ "$type": "int64", "value": "9007199254740993" });
        assert_eq!(r["result"]["documents"]["documents"], json!([{ "ort": "Graz", "n": [1, 2], "id": big }]), "{r}");
        let r = t.recent(&id, json!({ "command": "TS.RANGE kalzit:temp $__timeFrom $__timeTo" }), json!({})).await;
        assert_eq!(field(&r, "kalzit:temp"), &json!([1.5, 2.5]), "{r}");
        assert_eq!(field(&r, "time"), &json!([now - 120_000, now - 60_000]), "{r}");
        let r = t
            .recent(&id, json!({ "command": "TS.MRANGE $__timeFrom $__timeTo WITHLABELS FILTER area=nord" }), json!({}))
            .await;
        assert_eq!(r["result"]["frame"]["fields"][1]["labels"]["area"], "nord", "{r}");
        // The index fills in the background.
        let mut r = Value::Null;
        for _ in 0..20 {
            r = t.recent(&id, json!({ "command": "FT.SEARCH kalzit-idx '@ort:{Graz}'" }), json!({})).await;
            if r["result"]["documents"]["documents"].as_array().is_some_and(|d| !d.is_empty()) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        assert_eq!(r["result"]["documents"]["documents"][0]["ort"], "Graz", "{r}");
        assert_eq!(r["result"]["documents"]["documents"][0]["id"], big, "{r}");
    }

    for refused in ["SET kalzit:counter 0", "FLUSHALL", "DEL kalzit:counter", "EVAL \"return 1\" 0", "CONFIG GET *"] {
        let r = t.recent(&id, json!({ "command": refused }), json!({})).await;
        assert_eq!(r["error"]["code"], "query_rejected", "{refused}: {r}");
        assert_eq!(r["error"]["reason"], "redis.command_not_allowed", "{refused}: {r}");
    }
    let r = t.recent(&id, json!({ "command": "KEYS *" }), json!({})).await;
    assert_eq!(r["error"]["reason"], "redis.keys_refused", "{r}");
    // A value with a line break and a second command stays one argument: no such key, no flush.
    let r = t
        .recent(&id, json!({ "command": "GET $k" }), json!({ "k": "kalzit:counter\r\n*1\r\n$8\r\nFLUSHALL\r\n" }))
        .await;
    assert_eq!(field(&r, "value"), &json!([null]), "{r}");
    assert_eq!(admin.call(&["GET", "kalzit:counter"]).await, Reply::Bulk(b"42".to_vec()));
    // The login itself may not write either: the boundary on Redis' side.
    let mut ro = RedisAdmin::connect(&host, port, Some(("kalzit-ro", "kalzit-ci-redis-ro"))).await;
    assert!(matches!(ro.call(&["SET", "kalzit:counter", "0"]).await, Reply::Error(e) if e.starts_with("NOPERM")));

    let schema = t.schema(&id).await;
    assert_eq!(schema["kind"], "keys", "{schema}");
    let user = schema["keys"].as_array().unwrap().iter().find(|k| k["name"] == "kalzit:user:1").cloned();
    assert_eq!(user, Some(json!({ "name": "kalzit:user:1", "type": "hash" })), "{schema}");
    t.finish().await;
}

// ---- Oracle ----

/// How long a new table may take until a read-only transaction may read it.
const ORACLE_TABLE_READY: Duration = Duration::from_secs(30);

/// Waits until a read-only transaction, as Kalzit runs every query in, may read `table`. Oracle
/// refuses a table whose definition it counts as newer than the transaction (ORA-01466, "table
/// definition has changed") and compares the table's DDL time at a coarser grain than its
/// transactions: a table created a moment before is refused, though its creation was committed
/// first. Oracle Free then closes the session without the error number, so the source answers
/// `oracle.statement_failed`. Each check runs on a session of its own, since a refusal ends it.
async fn oracle_readable_read_only(target: &str, user: &str, password: &str, table: &str) {
    let deadline = std::time::Instant::now() + ORACLE_TABLE_READY;
    loop {
        let c = oracle_rs::Connection::connect(target, user, password).await.unwrap();
        let read = async {
            c.execute("SET TRANSACTION READ ONLY", &[]).await?;
            c.query(&format!("SELECT COUNT(*) FROM {table}"), &[]).await
        }
        .await;
        let _ = c.rollback().await;
        let _ = c.close().await;
        match read {
            Ok(_) => return,
            Err(e) if std::time::Instant::now() < deadline => {
                eprintln!("{table} is not readable in a read-only transaction yet: {e}");
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            Err(e) => panic!("{table} was not readable in a read-only transaction within {ORACLE_TABLE_READY:?}: {e}"),
        }
    }
}

/// Where Oracle ends a `--` comment, compared with the statement check.
#[tokio::test]
async fn oracle_comments_end_where_the_check_ends_them() {
    let Some(url) = env("KALZIT_TEST_ORACLE_URL") else { return };
    let (host, port, user, password, service) = parts(&url);
    let target = format!("{host}:{port}/{service}");
    let c = oracle_rs::Connection::connect(&target, &user, &password.unwrap_or_default()).await.unwrap();
    let mut columns = Vec::new();
    for (_, sql) in common::line_end_queries("FROM dual") {
        columns.push(c.query(&sql, &[]).await.unwrap().columns.len());
    }
    let [query, _] = common::commented_queries("FROM dual");
    for query in [query, common::hinted_query("/*+ FULL(@SEL$1 dual) */", "FROM dual")] {
        let mut answers = Vec::new();
        for sql in [query.clone(), common::sent(kalzit::datasources::sql::Engine::Oracle, &query)] {
            answers.push(format!("{:?}", c.query(&sql, &[]).await.unwrap().rows));
        }
        assert_eq!(answers[0], answers[1], "{query}");
    }
    let _ = c.close().await;
    common::comments_end_alike(kalzit::datasources::sql::Engine::Oracle, "FROM dual", &columns);
}

/// Strings and quoted names in every form the statement check takes are for Oracle what the check
/// reads. It asks everything and fails once with the full list.
#[tokio::test]
async fn oracle_reads_strings_and_names_like_the_check() {
    let Some(url) = env("KALZIT_TEST_ORACLE_URL") else { return };
    let (host, port, user, password, service) = parts(&url);
    let (target, password) = (format!("{host}:{port}/{service}"), password.unwrap_or_default());
    let mut c = oracle_rs::Connection::connect(&target, &user, &password).await.unwrap();
    let ask = async |sql: String| -> Result<common::Answer, String> {
        let answer = c.query(&sql, &[]).await;
        let answer = match answer {
            Ok(answer) => answer,
            // A refused statement can end the driver's session, so the next one gets its own.
            Err(e) => {
                if let Ok(next) = oracle_rs::Connection::connect(&target, &user, &password).await {
                    c = next;
                }
                return Err(e.to_string());
            }
        };
        let row = answer.rows.first().ok_or("no row")?;
        // The driver hands NUMBER values over as text or as numbers.
        let number = |at: usize| {
            let value = row.get(at)?;
            value.as_i64().or_else(|| value.as_str()?.trim().parse().ok())
        };
        let names = answer.columns.iter().map(|column| column.name.clone()).collect();
        Ok(common::Answer { names, numbers: vec![number(0), number(1)] })
    };
    let engine = kalzit::datasources::sql::Engine::Oracle;
    let differences = common::reading_differences("Oracle", engine, "LENGTH", "FROM dual", ask).await;
    let _ = c.close().await;
    common::assert_no_differences(&differences);
}

/// Oracle: macros and variables as binds, exact numbers, the schema, refused writes and calls.
#[tokio::test]
async fn oracle_reads_in_read_only_transactions() {
    let Some(url) = env("KALZIT_TEST_ORACLE_URL") else { return };
    let (host, port, user, password, service) = parts(&url);
    let password = password.unwrap_or_default();
    let admin = oracle_rs::Connection::connect(&format!("{host}:{port}/{service}"), &user, &password).await.unwrap();
    // A refused statement can end the driver's session, so the drops that may fail run on their own.
    let target = format!("{host}:{port}/{service}");
    let drop_quietly = |statement: &'static str| {
        let (target, user, password) = (target.clone(), user.clone(), password.clone());
        async move {
            let c = oracle_rs::Connection::connect(&target, &user, &password).await.unwrap();
            let _ = c.execute(statement, &[]).await;
        }
    };
    drop_quietly("DROP SEQUENCE kalzit_seq").await;
    admin.execute("CREATE SEQUENCE kalzit_seq START WITH 1 NOCACHE", &[]).await.unwrap();
    drop_quietly("DROP TABLE kalzit_events").await;
    admin
        .execute(
            "CREATE TABLE kalzit_events (t TIMESTAMP, land VARCHAR2(40), n NUMBER(5), preis NUMBER(10, 2), \
             big NUMBER(20))",
            &[],
        )
        .await
        .unwrap();
    let now = now_ms();
    let stamp =
        |ms: i64| chrono::DateTime::from_timestamp_millis(ms).unwrap().format("%Y-%m-%d %H:%M:%S%.3f").to_string();
    for (at, land, n, preis, big) in
        [(now - 120_000, "Österreich", 3, "12.50", "9007199254740993"), (now - 60_000, "Schweiz", 4, "7.25", "1")]
    {
        admin
            .execute(
                &format!(
                    "INSERT INTO kalzit_events VALUES (TO_TIMESTAMP('{}', 'YYYY-MM-DD HH24:MI:SS.FF3'), '{land}', {n}, \
                     {preis}, {big})",
                    stamp(at)
                ),
                &[],
            )
            .await
            .unwrap();
    }
    admin.commit().await.unwrap();
    oracle_readable_read_only(&target, &user, &password, "kalzit_events").await;

    let t = T::new().await;
    let id = t
        .create(
            "oracle",
            json!({ "host": host, "port": port, "serviceName": service, "user": user }),
            json!({ "password": password }),
        )
        .await;
    let h = t.health(&id).await;
    assert_eq!(h["ok"], true, "{h}");

    let r = t
        .recent(
            &id,
            json!({ "sql": "SELECT t, land, n, preis, big FROM kalzit_events WHERE $__timeFilter(t) AND land = $land \
                            ORDER BY t FETCH FIRST 10 ROWS ONLY" }),
            json!({ "land": "Österreich" }),
        )
        .await;
    assert_eq!(types(&r), ["time", "string", "number", "decimal", "decimal"], "{r}");
    assert_eq!(field(&r, "T"), &json!([now - 120_000]), "{r}");
    assert_eq!(field(&r, "PREIS"), &json!(["12.5"]), "{r}");
    assert_eq!(field(&r, "N"), &json!([3]), "{r}");
    assert!(field(&r, "BIG").to_string().contains("9007199254740993"), "{r}");
    assert!(r["result"]["frame"]["meta"]["executedQuery"].as_str().unwrap().contains(":3"), "{r}");
    let r = t.recent(&id, json!({ "sql": "SELECT COUNT(*) AS n FROM kalzit_events" }), json!({})).await;
    assert!(field(&r, "N").to_string().contains('2'), "{r}");

    for refused in [
        "INSERT INTO kalzit_events (n) VALUES (1)",
        "DELETE FROM kalzit_events",
        "SELECT * FROM kalzit_events FOR UPDATE",
        "SELECT UTL_HTTP.REQUEST('http://127.0.0.1:1/') FROM dual",
        "SELECT * FROM kalzit_events@elsewhere",
        "SELECT kalzit_seq.NEXTVAL FROM dual",
        "SELECT kalzit_seq.currval FROM dual",
    ] {
        let r = t.recent(&id, json!({ "sql": refused }), json!({})).await;
        assert_eq!(r["error"]["code"], "query_rejected", "{refused}: {r}");
    }
    let r = t.recent(&id, json!({ "sql": "SELECT * FROM kalzit_nothing" }), json!({})).await;
    // A statement error, never a broken connection: Oracle Free closes the session without the
    // ORA error (`oracle.statement_failed`); a server that sends it answers `oracle.error`.
    assert_eq!(r["error"]["code"], "datasource_error", "{r}");
    assert!(["oracle.error", "oracle.statement_failed"].contains(&r["error"]["reason"].as_str().unwrap_or("")), "{r}");
    // The data is untouched, and the pooled connection still answers after the refusals.
    let r = t.recent(&id, json!({ "sql": "SELECT COUNT(*) AS n FROM kalzit_events" }), json!({})).await;
    assert!(field(&r, "N").to_string().contains('2'), "{r}");

    // The sequence was never advanced.
    let seq =
        admin.query("SELECT last_number FROM user_sequences WHERE sequence_name = 'KALZIT_SEQ'", &[]).await.unwrap();
    // The driver hands NUMBER values over as text or as numbers; either way the number must be 1.
    let last = seq.rows[0].get(0).and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())));
    assert_eq!(last, Some(1), "{seq:?}");
    let schema = t.schema(&id).await;
    assert_eq!(schema["kind"], "tables", "{schema}");
    assert!(schema["tables"].as_array().unwrap().iter().any(|t| t["name"] == "KALZIT_EVENTS"), "{schema}");
    drop_quietly("DROP SEQUENCE kalzit_seq").await;
    drop_quietly("DROP TABLE kalzit_events").await;
    t.finish().await;
}

/// A column of a type the driver does not decode is refused with the conversion to write, and that
/// conversion gives the value. The columns beside it are read as they are.
#[tokio::test]
async fn oracle_refuses_what_it_cannot_read_and_says_how_to_convert_it() {
    let Some(url) = env("KALZIT_TEST_ORACLE_URL") else { return };
    let (host, port, user, password, service) = parts(&url);
    let t = T::new().await;
    let settings = json!({ "host": host, "port": port, "serviceName": service, "user": user });
    let id = t.create("oracle", settings, json!({ "password": password.unwrap_or_default() })).await;
    let ask = async |value: &str| {
        let sql = format!("SELECT {value} AS wert, 'da' AS rest FROM dual");
        t.recent(&id, json!({ "sql": sql }), json!({})).await
    };
    for (value, conversion, expected) in [
        ("CAST(7.25 AS BINARY_DOUBLE)", "CAST(... AS NUMBER)", "7.25"),
        ("CAST(-7.25 AS BINARY_FLOAT)", "CAST(... AS NUMBER)", "-7.25"),
        ("CAST(NULL AS BINARY_DOUBLE)", "CAST(... AS NUMBER)", ""),
        ("INTERVAL '2' DAY", "TO_CHAR(...)", "+02 00:00:00"),
        ("INTERVAL '3' MONTH", "TO_CHAR(...)", "+00-03"),
        ("ROWID", "ROWIDTOCHAR(...)", ""),
        ("CAST(ROWID AS UROWID)", "ROWIDTOCHAR(...)", ""),
    ] {
        let r = ask(value).await;
        let float = conversion.starts_with("CAST");
        let reason = if float { "oracle.float_unsupported" } else { "oracle.column_unsupported" };
        assert_eq!(r["error"]["reason"], reason, "{value}: {r}");
        assert_eq!(r["error"]["params"]["conversion"], conversion, "{value}: {r}");
        let r = ask(&conversion.replace("...", value)).await;
        assert_eq!(field(&r, "REST"), &json!(["da"]), "{value}: {r}");
        let found = &field(&r, "WERT")[0];
        match value {
            "CAST(NULL AS BINARY_DOUBLE)" => assert_eq!(found, &Value::Null, "{r}"),
            "ROWID" | "CAST(ROWID AS UROWID)" => assert_eq!(found.as_str().map(str::len), Some(18), "{r}"),
            _ => assert_eq!(found, expected, "{value}: {r}"),
        }
    }
    // Many rows, which the driver reads before it hands over the columns.
    for columns in ["ROWID AS wert, 'da' AS rest", "LEVEL AS n, ROWID AS wert, 'Text ' || LEVEL AS rest", "ROWID"] {
        let sql = format!("SELECT {columns} FROM dual CONNECT BY LEVEL <= 2000");
        let r = t.recent(&id, json!({ "sql": sql }), json!({})).await;
        assert_eq!(r["error"]["reason"], "oracle.column_unsupported", "{columns}: {r}");
        assert_eq!(r["error"]["params"]["type"], "ROWID", "{columns}: {r}");
    }
    // A NUMBER does not hold these: a statement error (see above), and as text they are read.
    for value in ["BINARY_DOUBLE_INFINITY", "BINARY_DOUBLE_NAN", "TO_BINARY_DOUBLE('1e300')"] {
        let r = ask(&format!("CAST({value} AS NUMBER)")).await;
        let reason = r["error"]["reason"].as_str().unwrap_or("");
        assert!(["oracle.error", "oracle.statement_failed"].contains(&reason), "{value}: {r}");
        let r = ask(&format!("TO_CHAR({value})")).await;
        assert!(field(&r, "WERT")[0].as_str().is_some_and(|text| !text.is_empty()), "{value}: {r}");
    }
    let r = t.recent(&id, json!({ "sql": "SELECT TRUE AS ja, FALSE AS nein FROM dual" }), json!({})).await;
    assert_eq!((field(&r, "JA"), field(&r, "NEIN")), (&json!([true]), &json!([false])), "{r}");
    t.finish().await;
}

/// The bytes 00 FF 10 have the same length whether they come as RAW or as BLOB, and neither they nor
/// a CLOB are empty like the NULL beside them.
#[tokio::test]
async fn oracle_marks_values_it_does_not_read() {
    let Some(url) = env("KALZIT_TEST_ORACLE_URL") else { return };
    let (host, port, user, password, service) = parts(&url);
    let t = T::new().await;
    let settings = json!({ "host": host, "port": port, "serviceName": service, "user": user });
    let id = t.create("oracle", settings, json!({ "password": password.unwrap_or_default() })).await;
    let sql = "SELECT HEXTORAW('00FF10') AS roh, TO_BLOB(HEXTORAW('00FF10')) AS b, TO_CLOB('Text') AS c, \
               CAST(NULL AS RAW(3)) AS leer, 'da' AS rest FROM dual";
    let r = t.recent(&id, json!({ "sql": sql }), json!({})).await;
    let cells = ["ROH", "B", "C", "LEER", "REST"].map(|name| field(&r, name)[0].clone());
    let binary = json!("(binary, 3 B)");
    assert_eq!(cells, [binary.clone(), binary, json!("(not read: CLOB)"), Value::Null, json!("da")], "{r}");
    t.finish().await;
}

// ---- ClickHouse, native protocol ----

/// The same for ClickHouse over the native protocol, through the data source.
#[tokio::test]
async fn clickhouse_native_reads_strings_and_names_like_the_check() {
    let Some(url) = env("KALZIT_TEST_CLICKHOUSE_NATIVE_URL") else { return };
    let (host, port, user, password, database) = parts(&url);
    let settings = json!({ "host": host, "port": port, "database": database, "user": user });
    let t = T::new().await;
    let id = t.create("clickhouse_native", settings, json!({ "password": password.unwrap_or_default() })).await;
    let ask = async |sql: String| -> Result<common::Answer, String> {
        let r = t.recent(&id, json!({ "sql": sql }), json!({})).await;
        let Some(fields) = r["result"]["frame"]["fields"].as_array() else { return Err(r.to_string()) };
        let names = fields.iter().map(|f| f["name"].as_str().unwrap_or_default().to_string()).collect();
        let numbers = fields.iter().map(|f| common::number(&f["values"][0])).collect();
        Ok(common::Answer { names, numbers })
    };
    let engine = kalzit::datasources::sql::Engine::ClickHouse;
    let differences = common::reading_differences("ClickHouse native", engine, "lengthUTF8", "", ask).await;
    t.finish().await;
    common::assert_no_differences(&differences);
}

/// ClickHouse over the native protocol: parameters, types, the schema, refused writes.
#[tokio::test]
async fn clickhouse_native_reads_with_parameters_and_refuses_writes() {
    let Some(url) = env("KALZIT_TEST_CLICKHOUSE_NATIVE_URL") else { return };
    let (host, port, user, password, database) = parts(&url);
    let password = password.unwrap_or_default();
    let options = nativeclick::ClientOptions {
        username: user.clone(),
        password: password.clone(),
        default_database: database.clone(),
        ..nativeclick::ClientOptions::default()
    };
    let admin = nativeclick::Client::connect((host.as_str(), port), options).await.unwrap();
    let now = now_ms();
    for statement in [
        "DROP TABLE IF EXISTS kalzit_native".to_string(),
        "CREATE TABLE kalzit_native (t DateTime64(3, 'UTC'), land LowCardinality(String), n UInt32, big Int64, \
         preis Decimal(10, 2), tags Array(String)) ENGINE = MergeTree ORDER BY t"
            .to_string(),
        format!(
            "INSERT INTO kalzit_native VALUES (fromUnixTimestamp64Milli({}), 'Österreich', 3, 9007199254740993, 12.50, \
             ['a']), (fromUnixTimestamp64Milli({}), 'Schweiz', 4, 1, 7.25, [])",
            now - 120_000,
            now - 60_000
        ),
    ] {
        admin.execute(statement.as_str()).await.unwrap();
    }

    let t = T::new().await;
    let id = t
        .create(
            "clickhouse_native",
            json!({ "host": host, "port": port, "database": database, "user": user }),
            json!({ "password": password }),
        )
        .await;
    let h = t.health(&id).await;
    assert_eq!(h["ok"], true, "{h}");

    let r = t
        .recent(
            &id,
            json!({ "sql": "SELECT t, land, n, big, preis, tags FROM kalzit_native WHERE $__timeFilter(t) AND land = $land ORDER BY t" }),
            json!({ "land": "Österreich" }),
        )
        .await;
    assert_eq!(types(&r), ["time", "string", "number", "int64", "decimal", "json"], "{r}");
    assert_eq!(field(&r, "t"), &json!([now - 120_000]), "{r}");
    assert_eq!(field(&r, "big"), &json!(["9007199254740993"]), "{r}");
    assert_eq!(field(&r, "preis"), &json!(["12.50"]), "{r}");
    assert_eq!(field(&r, "tags"), &json!([["a"]]), "{r}");
    assert!(r["result"]["frame"]["meta"]["executedQuery"].as_str().unwrap().contains("{p3:String}"), "{r}");

    let r = t.recent(&id, json!({ "sql": "SELECT number FROM numbers(1000000)" }), json!({})).await;
    assert_eq!(r["result"]["frame"]["meta"]["notices"][0]["code"], "frame.row_limit", "{r}");
    for refused in [
        "INSERT INTO kalzit_native (n) VALUES (1)",
        "SELECT * FROM kalzit_native SETTINGS readonly = 0",
        "SELECT * FROM url('http://127.0.0.1:1/', CSV, 'a String')",
    ] {
        let r = t.recent(&id, json!({ "sql": refused }), json!({})).await;
        assert_eq!(r["error"]["code"], "query_rejected", "{refused}: {r}");
    }
    // After a query cut off at the row limit, the next one gets a clean connection.
    let r = t.recent(&id, json!({ "sql": "SELECT count() AS c FROM kalzit_native" }), json!({})).await;
    assert_eq!(field(&r, "c"), &json!(["2"]), "{r}");

    let schema = t.schema(&id).await;
    assert_eq!(schema["kind"], "tables", "{schema}");
    assert!(schema["tables"].as_array().unwrap().iter().any(|t| t["name"] == "kalzit_native"), "{schema}");
    admin.execute("DROP TABLE IF EXISTS kalzit_native").await.unwrap();
    t.finish().await;
}

#[tokio::test]
async fn clickhouse_native_marks_binary_values() {
    let Some(url) = env("KALZIT_TEST_CLICKHOUSE_NATIVE_URL") else { return };
    let (host, port, user, password, database) = parts(&url);
    let t = T::new().await;
    let settings = json!({ "host": host, "port": port, "database": database, "user": user });
    let id = t.create("clickhouse_native", settings, json!({ "password": password.unwrap_or_default() })).await;
    let sql = "SELECT unhex('00FF10') AS b, CAST(NULL AS Nullable(String)) AS leer";
    let r = t.recent(&id, json!({ "sql": sql }), json!({})).await;
    assert_eq!((field(&r, "b"), field(&r, "leer")), (&json!(["(binary, 3 B)"]), &json!([null])), "{r}");
    t.finish().await;
}
