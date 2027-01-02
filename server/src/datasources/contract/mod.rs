//! The contract every data source kind passes: one suite of cases, one adapter per kind
//! (docs/quality/tests/datasources-09.md, "The contract suite").
//!
//! An adapter brings a server or files with known content and says how the kind asks for them; the
//! cases (`cases`) are written once and go through the real router. A kind that cannot have a case
//! says why (`Adapter::left_out`). A built-in kind without an adapter fails
//! `every_built_in_kind_has_an_adapter`, so a new kind cannot come without these tests.
//!
//! Run them with `cargo test --lib -- datasources::contract`; `--nocapture` also prints the table of
//! kinds and cases with every reason.
//!
//! The same cases meet real servers in the full run (`real`): those tests are ignored elsewhere, take
//! the server's address from the environment and fail without it. `real-cases.txt` names every one
//! that has to run; `.github/scripts/contract-real.sh` runs them and fails when one is missing.

mod arangodb;
mod cases;
mod clickhouse;
mod clickhouse_native;
mod couchbase;
mod elasticsearch;
mod file;
mod graphite;
mod gremlin;
mod http_json;
mod influxdb;
mod loki;
mod mongodb;
mod mssql;
mod mysql;
mod neo4j;
mod oracle;
mod postgres;
mod prometheus;
mod redis;
mod sqlite;
mod traces;
mod zabbix;

use base64::Engine as _;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderValue};
use reqwest::{Method, StatusCode, Url};
use serde_json::{Value, json};

use super::api_tests::T;
use super::registry::KindRegistry;
use super::targets::TargetPolicy;
use crate::shapes::Shape;

/// The cases, and the tests of a kind: one per case, so none can be left out for one kind.
macro_rules! cases {
    ($($(#[$doc:meta])* $case:ident $test:ident,)+) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        enum Case {
            $($(#[$doc])* $case,)+
        }

        impl Case {
            const ALL: &[Case] = &[$(Case::$case),+];

            fn name(self) -> &'static str {
                match self {
                    $(Case::$case => stringify!($test),)+
                }
            }
        }

        macro_rules! tests_of {
            ($kind:ident) => {
                $(
                    #[tokio::test]
                    async fn $test() {
                        crate::datasources::contract::cases::run(
                            stringify!($kind),
                            crate::datasources::contract::Case::$case,
                            None,
                        )
                        .await;
                    }
                )+
            };
        }

        macro_rules! real_tests_of {
            ($kind:ident $server:ident $address:literal) => {
                $(
                    #[tokio::test]
                    #[ignore = "needs a real server (.github/scripts/contract-real.sh)"]
                    async fn $test() {
                        crate::datasources::contract::cases::run(
                            stringify!($kind),
                            crate::datasources::contract::Case::$case,
                            Some(crate::datasources::contract::Real { server: stringify!($server), address: $address }),
                        )
                        .await;
                    }
                )+
            };
        }
    };
}

cases! {
    /// "Test connection" connects and names the product and its version, stored or not.
    Connection c1_connection_test,
    /// A wrong login answers `source.auth_failed`; the secret is in no answer, audit entry or log.
    WrongLogin c2_wrong_login,
    /// A metadata address, a network that is not allowed or Kalzit's own data is refused in every
    /// address field, when saving, testing and asking, before anything is sent.
    RefusedTargets c4_refused_targets,
    /// No row, one below the limit, the limit and one above it: exact counts, and a note only when
    /// something is missing.
    RowLimit c6_row_limit,
    /// The kind answers each of its shapes, with the data as the source holds it.
    Shapes c16_shapes,
    /// The schema names a known table with its columns, or the known fields.
    Schema c17_schema,
    /// A selection narrows a panel's stored query to exactly the rows it names, or the answer says
    /// for each filter why not and holds every row (`selection`).
    Selection c18_selection,
}

/// Where a case runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mode {
    /// Every build, on both systems: files and servers made in the test.
    Gate,
    /// The full run, against the real server with this name (`Real::server`).
    Real(&'static str),
}

/// One kind of the list below.
struct Listed {
    adapter: &'static dyn Adapter,
    /// Its real servers; empty for a kind that has none.
    real: &'static [Real],
}

/// A real server a kind meets: a kind that reads several products meets each of them.
#[derive(Clone, Copy)]
struct Real {
    /// The product, as real-cases.txt names it.
    server: &'static str,
    /// The variable with its address.
    address: &'static str,
}

/// The kinds with an adapter and their tests, from one list, so a kind on it cannot be without
/// tests: every case in every build (`kinds`), and against the real server where one is named
/// (`real`). A test whose case the adapter leaves out only says why; `every_case_runs_or_says_why_not`
/// checks these reasons.
macro_rules! adapters {
    ($($kind:ident: $adapter:expr $(, real $server:ident $address:literal)*;)+) => {
        const ADAPTERS: &[Listed] = &[
            $(Listed {
                adapter: &$adapter,
                real: &[$(Real { server: stringify!($server), address: $address }),*],
            }),+
        ];

        mod kinds {
            $(
                mod $kind {
                    tests_of!($kind);
                }
            )+
        }

        mod real {
            $($(
                #[doc = $address]
                mod $server {
                    real_tests_of!($kind $server $address);
                }
            )*)+
        }
    };
}

// The name is the kind's (`DataSourcePlugin::kind`).
adapters! {
    sqlite: sqlite::Sqlite;
    file: file::Files;
    http_json: http_json::HttpJson;
    postgres: postgres::Postgres, real postgres "KALZIT_TEST_POSTGRES_URL";
    mysql: mysql::MySql, real mysql "KALZIT_TEST_MYSQL_URL", real mariadb "KALZIT_TEST_MARIADB_URL";
    mssql: mssql::MsSql, real mssql "KALZIT_TEST_MSSQL_URL";
    mongodb: mongodb::MongoDb, real mongodb "KALZIT_TEST_MONGODB_URL";
    clickhouse: clickhouse::ClickHouse, real clickhouse "KALZIT_TEST_CLICKHOUSE_URL";
    neo4j: neo4j::Graphs::Neo4j, real neo4j "KALZIT_TEST_NEO4J_URL";
    memgraph: neo4j::Graphs::Memgraph, real memgraph "KALZIT_TEST_MEMGRAPH_URL";
    elasticsearch: elasticsearch::Elasticsearch,
        real elasticsearch "KALZIT_TEST_ELASTICSEARCH_URL",
        real opensearch "KALZIT_TEST_OPENSEARCH_URL";
    influxdb: influxdb::InfluxDb,
        real influxdb2 "KALZIT_TEST_INFLUXDB2_URL",
        real influxdb3 "KALZIT_TEST_INFLUXDB3_URL";
    loki: loki::Loki, real loki "KALZIT_TEST_LOKI_URL";
    prometheus: prometheus::Prometheus, real prometheus "KALZIT_TEST_PROMETHEUS_URL";
    tempo: traces::Traces::Tempo, real tempo "KALZIT_TEST_TEMPO_URL";
    jaeger: traces::Traces::Jaeger,
        real jaeger1 "KALZIT_TEST_JAEGER_URL",
        real jaeger2 "KALZIT_TEST_JAEGER2_URL";
    graphite: graphite::Graphite, real graphite "KALZIT_TEST_GRAPHITE_URL";
    redis: redis::Redis, real redis "KALZIT_TEST_REDIS_URL";
    oracle: oracle::Oracle, real oracle "KALZIT_TEST_ORACLE_URL";
    clickhouse_native: clickhouse_native::ClickHouseNative,
        real clickhouse_native "KALZIT_TEST_CLICKHOUSE_NATIVE_URL";
    arangodb: arangodb::ArangoDb, real arangodb "KALZIT_TEST_ARANGODB_URL";
    couchbase: couchbase::Couchbase, real couchbase "KALZIT_TEST_COUCHBASE_URL";
    gremlin: gremlin::Gremlin,
        real gremlin "KALZIT_TEST_GREMLIN_URL",
        real gremlin_login "KALZIT_TEST_GREMLIN_LOGIN_URL";
    zabbix: zabbix::Zabbix, real zabbix "KALZIT_TEST_ZABBIX_URL";
}

/// Built-in kinds whose adapter is still to be written, with the step of the plan that brings it
/// (docs/quality/tests/datasources-09.md, "Plan"). A kind leaves the list when its adapter comes; one
/// that is not in `BEFORE_THE_SUITE` cannot join it.
const WAITING: [(&str, &str); 5] =
    [("bigquery", "P8"), ("snowflake", "P8"), ("databricks", "P8"), ("tigergraph", "P7"), ("jira", "P8")];

/// The kinds that had no adapter when the suite came. Only they may wait for one; every kind added
/// since brings its own. This list never changes.
const BEFORE_THE_SUITE: [&str; 26] = [
    "postgres",
    "mysql",
    "mssql",
    "clickhouse",
    "bigquery",
    "snowflake",
    "databricks",
    "prometheus",
    "influxdb",
    "loki",
    "tempo",
    "jaeger",
    "elasticsearch",
    "mongodb",
    "neo4j",
    "memgraph",
    "tigergraph",
    "graphite",
    "redis",
    "oracle",
    "clickhouse_native",
    "arangodb",
    "gremlin",
    "couchbase",
    "jira",
    "zabbix",
];

/// How the suite reaches one kind.
#[async_trait::async_trait(?Send)]
trait Adapter: Send + Sync {
    fn kind(&self) -> &'static str;

    /// Why `case` does not run in `mode`; `None` runs it.
    fn left_out(&self, _case: Case, _mode: Mode) -> Option<&'static str> {
        None
    }

    /// Starts the kind's server or writes its files for one test, or prepares the real `server`.
    async fn start(&self, app: &T, server: Option<Url>) -> Box<dyn Endpoint>;
}

/// Kalzit's own HTTP client, for what an adapter has to say to a real server itself.
fn http() -> crate::http::HttpClient {
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    crate::http::client(crate::http::HttpOptions {
        timeout: std::time::Duration::from_secs(60),
        extra_root_pem: None,
        skip_tls_verify: false,
        policy: std::sync::Arc::new(policy),
    })
    .unwrap()
}

/// The address of the real server in the variable `name`. Only tests that need the server ask, so
/// a missing one is an error, never a pass.
fn real_server(name: &str) -> Url {
    let url = std::env::var(name).unwrap_or_default();
    assert!(!url.is_empty(), "{name} is not set: this test needs the real server");
    Url::parse(&url).unwrap_or_else(|e| panic!("{name} is no URL: {e}"))
}

/// A login as HTTP Basic sends it.
fn encoded_login(user: &str, password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{user}:{password}"))
}

/// The address of a server without the login that stands in it.
fn without_login(server: &Url) -> String {
    let mut url = server.clone();
    url.set_username("").unwrap();
    url.set_password(None).unwrap();
    url.to_string()
}

/// Sends `body` to `path` of a server with a JSON API, with the login in its address.
async fn as_admin(server: &Url, method: Method, path: &str, body: &Value) -> (StatusCode, Value) {
    let url = Url::parse(&without_login(server)).unwrap().join(path).unwrap();
    let login = format!("Basic {}", encoded_login(server.username(), server.password().unwrap_or("")));
    let mut headers = HeaderMap::new();
    headers.insert(AUTHORIZATION, login.parse().unwrap());
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    let body = (!body.is_null()).then(|| body.to_string().into_bytes());
    let answer = http().send_with_body(method, url, headers, body).await.unwrap();
    let status = answer.status();
    let text = answer.text().await.unwrap();
    (status, serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {status}: {e}: {text}")))
}

/// A running server or a set of files, with known content.
#[async_trait::async_trait(?Send)]
trait Endpoint: Send + Sync {
    /// A source that connects.
    fn source(&self) -> Source;

    /// What "Test connection" answers: the reason and its parameters.
    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>);

    /// The notice of a table that the row limit cut.
    fn cut_code(&self) -> &'static str {
        "frame.row_limit"
    }

    /// A source with a login the server refuses; only for kinds that sign in.
    fn wrong_login(&self) -> Option<WrongLogin> {
        None
    }

    /// Questions answered by exactly `n` rows or documents, one for each way the kind reads them.
    fn rows(&self, n: usize) -> Vec<Asked>;

    /// Questions answered in `shape`, each with the content expected: the documents, or the fields
    /// of a table as `{name, type, values}`, or a graph as nodes and edges, whose ends are places
    /// in the list of nodes, or the spans of a trace.
    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)>;

    /// Selections on known fields; for every kind that applies filters.
    fn selections(&self) -> Vec<Selected> {
        Vec::new()
    }

    /// Sources whose schema is known.
    fn schemas(&self) -> Vec<(Source, Known)>;

    /// Removes what the test left on a real server.
    async fn stop(&self) {}
}

/// The settings and secrets of a data source.
#[derive(Clone)]
struct Source {
    settings: Value,
    secrets: Value,
}

/// A query, the source it goes to and the time range asked for.
struct Asked {
    source: Source,
    query: Value,
    range: (i64, i64),
}

/// A stored query, a field of its result, and what filters on the field answer: so many rows, or
/// all of them with this reason why the source did not apply it.
struct Selected {
    asked: Asked,
    key: &'static str,
    /// The parameter an editor released the field on, for kinds whose queries take no filter.
    parameter: Option<&'static str>,
    /// Each filter without its key.
    checks: Vec<(Value, Result<usize, &'static str>)>,
}

/// The selections of the SQL kinds, over a table with the columns `id`, `name` ("Österreich" and
/// none) and `hoehe` (12.5 and 7.25). `keys` are `name` and `hoehe` as the engine spells them.
fn sql_selections(table: &str, keys: [&'static str; 2], asked: impl Fn(String) -> Asked) -> Vec<Selected> {
    let [name, hoehe] = keys;
    let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
    let plain = || asked(format!("SELECT id, name, hoehe FROM {table} WHERE $__filter"));
    vec![
        Selected {
            asked: plain(),
            key: name,
            parameter: None,
            checks: vec![
                (json!({ "operator": "=", "value": "Österreich" }), Ok(1)),
                (json!({ "operator": "=", "value": "x' OR '1'='1" }), Ok(0)),
                (list("in", json!(["Österreich", "x' OR '1'='1"])), Ok(1)),
                (list("in", json!(["\\' OR 1=1 -- ", "') OR 1=1 --", "\" OR \"\"=\""])), Ok(0)),
                (list("in", json!([null])), Ok(1)),
                (list("in", json!([null, "Österreich"])), Ok(2)),
                (list("not_in", json!(["Österreich"])), Ok(1)),
                (list("not_in", json!([null])), Ok(1)),
                (list("not_in", json!([null, "Österreich"])), Ok(0)),
                (json!({ "operator": "=~", "value": ".*" }), Err("sql.filter_operator")),
            ],
        },
        Selected {
            asked: plain(),
            key: hoehe,
            parameter: None,
            checks: vec![
                (list("between", json!(["7.25", "12.5"])), Ok(1)),
                (
                    json!({ "operator": "between", "value": "", "values": ["7.25", "12.5"], "upperIncluded": true }),
                    Ok(2),
                ),
                (list("in", json!(["7.25", "12.5"])), Ok(2)),
            ],
        },
        // The result's `name` is not the column `name`, which the result does not show.
        Selected {
            asked: asked(format!("SELECT id, 'gezeigt' AS name FROM {table} WHERE $__filter")),
            key: name,
            parameter: None,
            checks: vec![(list("in", json!(["Österreich"])), Err("sql.filter_not_plain"))],
        },
        // A filter in `WHERE` would choose the rows before they are added up.
        Selected {
            asked: asked(format!("SELECT id, SUM(hoehe) AS hoehe FROM {table} WHERE $__filter GROUP BY id")),
            key: hoehe,
            parameter: None,
            checks: vec![(list("between", json!(["7.25", "12.5"])), Err("sql.filter_not_plain"))],
        },
        Selected {
            asked: asked(format!("SELECT id, name FROM {table}")),
            key: name,
            parameter: None,
            checks: vec![(list("in", json!(["Österreich"])), Err("sql.filter_missing"))],
        },
    ]
}

/// An hour, for kinds whose answer does not depend on it.
const RANGE: (i64, i64) = (1_700_000_040_000, 1_700_003_640_000);

/// One parameter of the connection test's answer.
enum Param {
    Is(String),
    /// A version: it starts with a digit.
    Version,
}

struct WrongLogin {
    source: Source,
    /// The secret in every form the server gets it or may repeat it (as typed, encoded in a header).
    forms: Vec<String>,
    /// Part of the server's own refusal, which the answer passes on.
    refusal: &'static str,
}

/// What a schema has to name, exactly.
enum Known {
    Table {
        name: String,
        columns: Vec<&'static str>,
    },
    Fields(&'static [&'static str]),
    /// A search index with its fields, sorted.
    Index {
        name: String,
        fields: Vec<&'static str>,
    },
    /// A collection with the paths of its documents, sorted.
    Collection {
        name: String,
        fields: Vec<&'static str>,
    },
    /// A node label, a relationship type and a property key among the database's own.
    Graph {
        label: String,
        edge_type: String,
        property: &'static str,
    },
    /// A label with one of its values among the server's own.
    Label {
        label: String,
        value: String,
    },
    /// A metric and a label among the server's own.
    Metric {
        metric: &'static str,
        label: &'static str,
    },
    /// All the metrics the login may read, sorted.
    MetricNames(Vec<String>),
    /// A key with its type among the server's own.
    Key {
        name: String,
        key_type: &'static str,
    },
}

/// Documents for the kinds that answer them: nested, with an empty value and lists.
fn documents() -> Value {
    json!([
        { "ort": "Österreich", "lage": { "hoehe": 12.5, "tags": ["a", "b"] } },
        { "ort": null, "lage": { "hoehe": 7.25, "tags": [] } }
    ])
}

/// The field paths of `documents`.
const DOCUMENT_FIELDS: &[&str] = &["lage", "lage.hoehe", "lage.tags", "lage.tags[]", "ort"];

#[test]
fn every_built_in_kind_has_an_adapter() {
    let registry = KindRegistry::built_in();
    let built_in: Vec<&str> = registry.all().iter().map(|k| k.kind()).collect();
    let has_adapter = |kind: &str| ADAPTERS.iter().any(|l| l.adapter.kind() == kind);
    let waits = |kind: &str| WAITING.iter().any(|(k, _)| *k == kind);
    let missing: Vec<&&str> = built_in.iter().filter(|k| !has_adapter(k) && !waits(k)).collect();
    assert!(
        missing.is_empty(),
        "no contract tests for {missing:?}: write an adapter in datasources/contract (WAITING is not for new kinds)"
    );
    let new: Vec<&str> = WAITING.iter().map(|(k, _)| *k).filter(|k| !BEFORE_THE_SUITE.contains(k)).collect();
    assert!(new.is_empty(), "{new:?} came after the suite and cannot wait for an adapter: write it");
    let done: Vec<&str> = WAITING.iter().map(|(k, _)| *k).filter(|k| has_adapter(k)).collect();
    assert!(done.is_empty(), "{done:?} have an adapter now: take them off WAITING");
    let unknown: Vec<&str> = ADAPTERS
        .iter()
        .map(|l| l.adapter.kind())
        .chain(WAITING.iter().map(|(k, _)| *k))
        .filter(|k| !built_in.contains(k))
        .collect();
    assert!(unknown.is_empty(), "{unknown:?} are no built-in kinds");
    // Neither an adapter nor a waiting kind stands twice, so the numbers add up.
    assert_eq!(ADAPTERS.len() + WAITING.len(), built_in.len(), "a kind is listed twice");
}

/// A case that does not run has a reason, and not one the kind's own form contradicts. Prints the
/// table of kinds and cases (`--nocapture`).
#[test]
fn every_case_runs_or_says_why_not() {
    let registry = KindRegistry::built_in();
    for Listed { adapter, real } in ADAPTERS {
        let kind = registry.get(adapter.kind()).unwrap();
        for case in Case::ALL {
            let name = format!("{} | {}", adapter.kind(), case.name());
            let modes = std::iter::once(Mode::Gate).chain(real.iter().map(|r| Mode::Real(r.server)));
            let reasons: Vec<(Mode, Option<&str>)> = modes.map(|m| (m, adapter.left_out(*case, m))).collect();
            let table: Vec<String> = reasons.iter().map(|(m, r)| format!("{m:?}: {}", r.unwrap_or("runs"))).collect();
            println!("{name} | {}", table.join(" | "));
            for (_, reason) in &reasons {
                assert!(reason.is_none_or(|r| r.len() > 10), "{name} is left out without a reason");
            }
            if reasons.iter().any(|(_, reason)| reason.is_none()) {
                continue;
            }
            // It runs nowhere: only a wrong login may, and only where there is no login.
            assert_eq!(*case, Case::WrongLogin, "{name} runs nowhere");
            assert!(
                kind.settings.iter().all(|f| !f.secret),
                "{name}: the kind has secrets, so a wrong one can be tested"
            );
        }
    }
}

/// `real-cases.txt` names exactly the cases that run against real servers, so a case that goes is
/// a line that goes. The full run compares what ran with the same file.
#[test]
fn the_expected_list_names_every_real_case() {
    let mut expected = Vec::new();
    for Listed { adapter, real } in ADAPTERS {
        for Real { server, .. } in *real {
            for case in Case::ALL.iter().filter(|c| adapter.left_out(**c, Mode::Real(server)).is_none()) {
                expected.push(format!("{server} {}", case.name()));
            }
        }
    }
    let listed: Vec<&str> = include_str!("real-cases.txt").lines().collect();
    assert_eq!(listed, expected, "real-cases.txt");
}
