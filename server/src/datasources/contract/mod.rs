//! The contract every data source kind passes: one suite of cases, one adapter per kind
//! (docs/quality/tests/datasources-09.md, "The contract suite").
//!
//! An adapter brings a server or files with known content and says how the kind asks for them; the
//! cases (`cases`) are written once and go through the real router. A kind that cannot have a case
//! says why (`Adapter::not_applicable`). A built-in kind without an adapter fails
//! `every_built_in_kind_has_an_adapter`, so a new kind cannot come without these tests.
//!
//! Run them with `cargo test --lib -- datasources::contract`; `--nocapture` also prints the table of
//! kinds and cases with every reason.

mod cases;
mod file;
mod http_json;
mod sqlite;

use serde_json::{Value, json};

use super::api_tests::T;
use super::registry::KindRegistry;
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
}

/// The kinds with an adapter. The name is the kind's (`DataSourcePlugin::kind`).
macro_rules! adapters {
    ($($kind:ident: $adapter:expr,)+) => {
        const ADAPTERS: &[&dyn Adapter] = &[$(&$adapter),+];

        mod kinds {
            $(
                mod $kind {
                    tests_of!($kind);
                }
            )+
        }
    };
}

adapters! {
    sqlite: sqlite::Sqlite,
    file: file::Files,
    http_json: http_json::HttpJson,
}

/// Built-in kinds whose adapter is still to be written, with the step of the plan that brings it
/// (docs/quality/tests/datasources-09.md, "Plan"). A kind leaves the list when its adapter comes; one
/// that is not in `BEFORE_THE_SUITE` cannot join it.
const WAITING: [(&str, &str); 26] = [
    ("postgres", "P1"),
    ("mysql", "P4"),
    ("mssql", "P4"),
    ("clickhouse", "P4"),
    ("bigquery", "P8"),
    ("snowflake", "P8"),
    ("databricks", "P8"),
    ("prometheus", "P1"),
    ("influxdb", "P5"),
    ("loki", "P5"),
    ("tempo", "P6"),
    ("jaeger", "P6"),
    ("elasticsearch", "P6"),
    ("mongodb", "P7"),
    ("neo4j", "P7"),
    ("memgraph", "P7"),
    ("tigergraph", "P7"),
    ("graphite", "P5"),
    ("redis", "P7"),
    ("oracle", "P4"),
    ("clickhouse_native", "P4"),
    ("arangodb", "P7"),
    ("gremlin", "P7"),
    ("couchbase", "P7"),
    ("jira", "P8"),
    ("zabbix", "P8"),
];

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

    /// Why the kind cannot have `case`; `None` runs it.
    fn not_applicable(&self, _case: Case) -> Option<&'static str> {
        None
    }

    /// Starts the kind's server, or writes its files, for one test.
    async fn start(&self, app: &T) -> Box<dyn Endpoint>;
}

/// A running server or a set of files, with known content.
trait Endpoint: Send + Sync {
    /// A source that connects.
    fn source(&self) -> Source;

    /// What "Test connection" answers: the reason and its parameters.
    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>);

    /// A source with a login the server refuses; only for kinds that sign in.
    fn wrong_login(&self) -> Option<WrongLogin> {
        None
    }

    /// Questions answered by exactly `n` rows or documents, one for each way the kind reads them.
    fn rows(&self, n: usize) -> Vec<Asked>;

    /// Questions answered in `shape`, each with the content expected: the documents, or the fields
    /// of a table as `{name, type, values}`.
    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)>;

    /// Sources whose schema is known.
    fn schemas(&self) -> Vec<(Source, Known)>;
}

/// The settings and secrets of a data source.
#[derive(Clone)]
struct Source {
    settings: Value,
    secrets: Value,
}

/// A query and the source it goes to.
struct Asked {
    source: Source,
    query: Value,
}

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
    Table { name: String, columns: Vec<&'static str> },
    Fields(&'static [&'static str]),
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
    let has_adapter = |kind: &str| ADAPTERS.iter().any(|a| a.kind() == kind);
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
        .map(|a| a.kind())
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
    for adapter in ADAPTERS {
        let kind = registry.get(adapter.kind()).unwrap();
        for case in Case::ALL {
            let reason = adapter.not_applicable(*case);
            println!("{} | {} | {}", adapter.kind(), case.name(), reason.unwrap_or("runs"));
            let Some(reason) = reason else { continue };
            assert!(reason.len() > 10, "{} leaves out {} without a reason", adapter.kind(), case.name());
            match case {
                Case::WrongLogin => assert!(
                    kind.settings.iter().all(|f| !f.secret),
                    "{} has secrets, so a wrong one can be tested",
                    adapter.kind()
                ),
                // Every kind connects somewhere, answers rows and has a shape and a schema.
                _ => panic!("{} cannot leave out {}: {reason}", adapter.kind(), case.name()),
            }
        }
    }
}
