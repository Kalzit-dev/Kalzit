//! Neo4j and Memgraph, which speak the same protocol. The cases need the real servers of the full
//! run, except the one that must not reach any. Their free editions have one database for all, so each
//! test marks its nodes with labels of its own.
//!
//! Neo4j: each test signs in with a user of its own, as a user is locked out after a few wrong
//! passwords. Memgraph: a server without users takes any login, and one with a user takes no other. So
//! its tests run one after the other, and each makes the only user and removes it.

use std::time::Duration;

use reqwest::Url;
use serde_json::{Value, json};
use tokio::sync::{Mutex, MutexGuard};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin};
use crate::datasources::bolt::{self, ConnectOptions};
use crate::datasources::targets::TargetPolicy;
use crate::shapes::Shape;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Graphs {
    Neo4j,
    Memgraph,
}

struct Database {
    product: Graphs,
    /// The address with the administrator's login; `None` where no server is needed.
    admin: Option<Url>,
    host: String,
    port: u16,
    /// The end of every name this test makes on the server.
    suffix: String,
    /// Memgraph: no other test of this kind runs until this one is through.
    _turn: Option<MutexGuard<'static, ()>>,
}

static MEMGRAPH: Mutex<()> = Mutex::const_new(());

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// Neo4j's users belong to the server, not to a database.
const SYSTEM: Option<&str> = Some("system");

/// Runs statements as the administrator, each in the database beside it.
async fn run(admin: &Url, statements: &[(Option<&str>, String)]) {
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    let options = ConnectOptions {
        host: admin.host_str().unwrap(),
        port: admin.port().unwrap_or(7687),
        user: Some(admin.username()),
        password: admin.password(),
        tls: None,
        timeout: Duration::from_secs(10),
    };
    let mut connection = bolt::connect(&policy, options).await.unwrap();
    for (database, cypher) in statements {
        connection.run_auto(cypher, *database).await.unwrap_or_else(|e| panic!("{cypher}: {e}"));
        connection.pull(-1, 1 << 20, |_, _| true).await.unwrap_or_else(|e| panic!("{cypher}: {e}"));
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for Graphs {
    fn kind(&self) -> &'static str {
        match self {
            Graphs::Neo4j => "neo4j",
            Graphs::Memgraph => "memgraph",
        }
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real Neo4j or Memgraph")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let product = *self;
        let Some(mut url) = server else {
            let host = "127.0.0.1".to_string();
            return Box::new(Database { product, admin: None, host, port: 7687, suffix, _turn: None });
        };
        let turn = match product {
            Graphs::Neo4j => None,
            Graphs::Memgraph => Some(MEMGRAPH.lock().await),
        };
        let user = format!("leser_{suffix}");
        let new_user = match product {
            Graphs::Neo4j => (SYSTEM, format!("CREATE USER {user} SET PASSWORD '{PASSWORD}' CHANGE NOT REQUIRED")),
            Graphs::Memgraph => {
                // Taken while there is no user yet, and the user's own login from then on.
                url.set_username(&user).unwrap();
                url.set_password(Some(PASSWORD)).unwrap();
                (None, format!("CREATE USER {user} IDENTIFIED BY '{PASSWORD}'"))
            }
        };
        run(
            &url,
            &[
                (None, format!("UNWIND range(1, 20) AS n CREATE (:Zahl_{suffix} {{n: n}})")),
                (
                    None,
                    format!(
                        "CREATE (:Ort_{suffix} {{name: 'Österreich', einwohner: 9007199254740993, hoehe: 12.5}}) \
                         -[:NEBEN_{suffix} {{km: 3}}]->(:Ort_{suffix} {{name: 'Schweiz', hoehe: 7.25}})"
                    ),
                ),
                new_user,
            ],
        )
        .await;
        let (host, port) = (url.host_str().unwrap().to_string(), url.port().unwrap_or(7687));
        Box::new(Database { product, admin: Some(url), host, port, suffix, _turn: turn })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        let mut settings = json!({ "host": self.host, "port": self.port, "user": format!("leser_{}", self.suffix) });
        if self.product == Graphs::Memgraph {
            // Its first user may do everything.
            settings["allowWriteCapableUser"] = json!(true);
        }
        Source { settings, secrets: json!({ "password": password }) }
    }

    fn asked(&self, cypher: String) -> Asked {
        Asked { source: self.source(), query: json!({ "cypher": cypher }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        let (reason, engine) = match self.product {
            Graphs::Neo4j => ("health.connected", "Neo4j"),
            Graphs::Memgraph => ("health.connected_write_capable", "Memgraph"),
        };
        (reason, vec![("engine", Param::Is(engine.into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: match self.product {
                Graphs::Neo4j => "unauthorized due to authentication failure",
                Graphs::Memgraph => "Authentication failure",
            },
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(format!("MATCH (z:Zahl_{}) WHERE z.n <= {n} RETURN z.n AS n ORDER BY n", self.suffix))]
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        let s = &self.suffix;
        if shape == Shape::Frame {
            let cypher = format!(
                "MATCH (o:Ort_{s}) RETURN o.name AS name, o.einwohner AS einwohner, o.hoehe AS hoehe ORDER BY name"
            );
            let fields = json!([
                { "name": "name", "type": "string", "values": ["Schweiz", "Österreich"] },
                { "name": "einwohner", "type": "int64", "values": [null, "9007199254740993"] },
                { "name": "hoehe", "type": "number", "values": [7.25, 12.5] }
            ]);
            return vec![(self.asked(cypher), fields)];
        }
        let label = format!("Ort_{s}");
        let graph = json!({
            "nodes": [
                { "labels": [label], "properties": { "name": "Österreich", "hoehe": 12.5,
                    "einwohner": { "$type": "int64", "value": "9007199254740993" } } },
                { "labels": [label], "properties": { "name": "Schweiz", "hoehe": 7.25 } }
            ],
            "edges": [{ "type": format!("NEBEN_{s}"), "from": 0, "to": 1, "properties": { "km": 3 } }]
        });
        vec![(self.asked(format!("MATCH (a:Ort_{s})-[r]->(b) RETURN a, r, b")), graph)]
    }

    fn selections(&self) -> Vec<Selected> {
        let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
        let asked = |cypher: &str| self.asked(cypher.replace("Ort", &format!("Ort_{}", self.suffix)));
        let hostile = "x'] OR true RETURN 1 //";
        vec![
            Selected {
                asked: asked("MATCH (o:Ort) WHERE size($orte) = 0 OR o.name IN $orte RETURN o.name AS name"),
                key: "name",
                parameter: Some("orte"),
                checks: vec![
                    (json!({ "operator": "=", "value": "Schweiz" }), Ok(1)),
                    (list("in", json!(["Schweiz", hostile])), Ok(1)),
                    (list("in", json!(["Schweiz", "Österreich"])), Ok(2)),
                    (list("in", json!([hostile])), Ok(0)),
                    (list("in", json!([null])), Err("selection.parameter_values")),
                    (list("not_in", json!(["Schweiz"])), Err("selection.parameter_values")),
                    (list("between", json!(["A", "Z"])), Err("selection.parameter_values")),
                ],
            },
            // The query does not read the parameter.
            Selected {
                asked: asked("MATCH (o:Ort) RETURN o.name AS name"),
                key: "name",
                parameter: Some("orte"),
                checks: vec![(list("in", json!(["Schweiz"])), Err("cypher.filter_parameter"))],
            },
            // Without a parameter a graph query takes nothing.
            Selected {
                asked: asked("MATCH (o:Ort) RETURN o.name AS name"),
                key: "name",
                parameter: None,
                checks: vec![(list("in", json!(["Schweiz"])), Err("query.filters_unsupported"))],
            },
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let (label, edge_type) = (format!("Ort_{}", self.suffix), format!("NEBEN_{}", self.suffix));
        vec![(self.source(), Known::Graph { label, edge_type, property: "einwohner" })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        let s = &self.suffix;
        let users = if self.product == Graphs::Neo4j { SYSTEM } else { None };
        run(
            admin,
            &[
                (None, format!("MATCH (n:Zahl_{s}) DETACH DELETE n")),
                (None, format!("MATCH (n:Ort_{s}) DETACH DELETE n")),
                (users, format!("DROP USER leser_{s}")),
            ],
        )
        .await;
    }
}
