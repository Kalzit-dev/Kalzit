//! Neo4j. The cases need the real server of the full run, except the one that must not reach any. The
//! free edition has one database for all, so each test marks its nodes with labels of its own and
//! signs in with a user of its own (Neo4j locks a user out after a few wrong passwords).

use std::time::Duration;

use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Source, T, WrongLogin};
use crate::datasources::bolt::{self, ConnectOptions};
use crate::datasources::targets::TargetPolicy;
use crate::shapes::Shape;

pub(super) struct Neo4j;

struct Database {
    /// The address with the administrator's login; `None` where no server is needed.
    admin: Option<Url>,
    host: String,
    port: u16,
    /// The end of every name this test makes on the server.
    suffix: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// Users belong to the server, not to a database.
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
impl Adapter for Neo4j {
    fn kind(&self) -> &'static str {
        "neo4j"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real Neo4j")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let Some(url) = server else {
            return Box::new(Database { admin: None, host: "127.0.0.1".into(), port: 7687, suffix });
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
                (SYSTEM, format!("CREATE USER leser_{suffix} SET PASSWORD '{PASSWORD}' CHANGE NOT REQUIRED")),
            ],
        )
        .await;
        let (host, port) = (url.host_str().unwrap().to_string(), url.port().unwrap_or(7687));
        Box::new(Database { admin: Some(url), host, port, suffix })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "host": self.host, "port": self.port, "user": format!("leser_{}", self.suffix) }),
            secrets: json!({ "password": password }),
        }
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
        ("health.connected", vec![("engine", Param::Is("Neo4j".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: "unauthorized due to authentication failure",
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

    fn schemas(&self) -> Vec<(Source, Known)> {
        let (label, edge_type) = (format!("Ort_{}", self.suffix), format!("NEBEN_{}", self.suffix));
        vec![(self.source(), Known::Graph { label, edge_type, property: "einwohner" })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        let s = &self.suffix;
        run(
            admin,
            &[
                (None, format!("MATCH (n:Zahl_{s}|Ort_{s}) DETACH DELETE n")),
                (SYSTEM, format!("DROP USER leser_{s}")),
            ],
        )
        .await;
    }
}
