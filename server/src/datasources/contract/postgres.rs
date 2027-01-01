//! PostgreSQL. No fake speaks its protocol, so the cases need the real server of the full run, except
//! the one that must not reach any. Each test makes tables and a login of its own.

use reqwest::Url;
use serde_json::{Value, json};
use sqlx::AssertSqlSafe;
use sqlx::postgres::PgPool;

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, sql_selections,
};
use crate::shapes::Shape;

pub(super) struct Postgres;

struct Database {
    /// `None` where no server is needed.
    admin: Option<PgPool>,
    host: String,
    port: u16,
    database: String,
    /// The end of every name this test makes on the server.
    suffix: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

#[async_trait::async_trait(?Send)]
impl Adapter for Postgres {
    fn kind(&self) -> &'static str {
        "postgres"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real PostgreSQL")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let Some(url) = server else {
            let (host, database) = ("127.0.0.1".to_string(), "kalzit".to_string());
            return Box::new(Database { admin: None, host, port: 5432, database, suffix });
        };
        let admin = PgPool::connect(url.as_str()).await.unwrap();
        let numbers = (1..=20).map(|n| format!("({n})")).collect::<Vec<_>>().join(", ");
        let sql = format!(
            "CREATE TABLE zahlen_{suffix} (n int8);
             INSERT INTO zahlen_{suffix} VALUES {numbers};
             CREATE TABLE orte_{suffix} (id int8 PRIMARY KEY, name text, hoehe float8);
             INSERT INTO orte_{suffix} VALUES (9007199254740993, 'Österreich', 12.5), (2, NULL, 7.25);
             CREATE ROLE leser_{suffix} LOGIN PASSWORD '{PASSWORD}';
             GRANT SELECT ON zahlen_{suffix}, orte_{suffix} TO leser_{suffix};"
        );
        sqlx::raw_sql(AssertSqlSafe(sql)).execute(&admin).await.unwrap();
        Box::new(Database {
            admin: Some(admin),
            host: url.host_str().unwrap().trim_matches(['[', ']']).to_string(),
            port: url.port().unwrap_or(5432),
            database: url.path().trim_start_matches('/').to_string(),
            suffix,
        })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "host": self.host, "port": self.port, "database": self.database,
                              "user": format!("leser_{}", self.suffix) }),
            secrets: json!({ "password": password }),
        }
    }

    fn asked(&self, sql: String) -> Asked {
        Asked { source: self.source(), query: json!({ "sql": sql }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("PostgreSQL".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: "password authentication failed",
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(format!("SELECT n FROM zahlen_{} WHERE n <= {n} ORDER BY n", self.suffix))]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let fields = json!([
            { "name": "id", "type": "int64", "values": ["2", "9007199254740993"] },
            { "name": "name", "type": "string", "values": [null, "Österreich"] },
            { "name": "hoehe", "type": "number", "values": [7.25, 12.5] }
        ]);
        vec![(self.asked(format!("SELECT id, name, hoehe FROM orte_{} ORDER BY id", self.suffix)), fields)]
    }

    fn selections(&self) -> Vec<Selected> {
        sql_selections(&format!("orte_{}", self.suffix), ["name", "hoehe"], |sql| self.asked(sql))
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let name = format!("orte_{}", self.suffix);
        vec![(self.source(), Known::Table { name, columns: vec!["id", "name", "hoehe"] })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        let s = &self.suffix;
        let sql = format!("DROP TABLE zahlen_{s}, orte_{s}; DROP ROLE leser_{s};");
        sqlx::raw_sql(AssertSqlSafe(sql)).execute(admin).await.unwrap();
        admin.close().await;
    }
}
