//! SQL Server. No fake speaks its protocol, so the cases need the real server of the full run, except
//! the one that must not reach any. Each test makes tables and a login of its own.

use std::time::Duration;

use reqwest::Url;
use serde_json::{Value, json};
use tokio_util::compat::TokioAsyncWriteCompatExt;

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, sql_selections,
};
use crate::shapes::Shape;

pub(super) struct MsSql;

struct Database {
    /// How the tests' own statements reach the server; `None` where no server is needed.
    admin: Option<tiberius::Config>,
    host: String,
    port: u16,
    database: String,
    /// The end of every name this test makes on the server.
    suffix: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

#[async_trait::async_trait(?Send)]
impl Adapter for MsSql {
    fn kind(&self) -> &'static str {
        "mssql"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real SQL Server")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let Some(url) = server else {
            let (host, database) = ("127.0.0.1".to_string(), "kalzit".to_string());
            return Box::new(Database { admin: None, host, port: 1433, database, suffix });
        };
        let host = url.host_str().unwrap().trim_matches(['[', ']']).to_string();
        let port = url.port().unwrap_or(1433);
        let database = url.path().trim_start_matches('/').to_string();
        let mut admin = tiberius::Config::new();
        admin.host(&host);
        admin.port(port);
        admin.database(&database);
        admin.authentication(tiberius::AuthMethod::sql_server(url.username(), url.password().unwrap_or("")));
        admin.trust_cert();
        crate::http::ensure_crypto_provider();
        let numbers = (1..=20).map(|n| format!("({n})")).collect::<Vec<_>>().join(", ");
        // The columns may be empty, so the server does not name their exact types and the first value
        // decides.
        let sql = format!(
            "CREATE TABLE zahlen_{suffix} (n bigint);
             INSERT INTO zahlen_{suffix} VALUES {numbers};
             CREATE TABLE orte_{suffix} (id bigint, name nvarchar(40), hoehe float);
             INSERT INTO orte_{suffix} VALUES (9007199254740993, N'Österreich', 12.5), (2, NULL, 7.25);
             CREATE LOGIN leser_{suffix} WITH PASSWORD = '{PASSWORD}';
             CREATE USER leser_{suffix} FOR LOGIN leser_{suffix};
             GRANT SELECT ON zahlen_{suffix} TO leser_{suffix};
             GRANT SELECT ON orte_{suffix} TO leser_{suffix};"
        );
        let at = Database { admin: Some(admin), host, port, database, suffix };
        at.run(&sql).await.unwrap();
        Box::new(at)
    }
}

impl Database {
    /// Runs one batch as the administrator.
    async fn run(&self, sql: &str) -> Result<(), tiberius::error::Error> {
        let Some(admin) = &self.admin else { return Ok(()) };
        let tcp = tokio::net::TcpStream::connect((self.host.as_str(), self.port)).await?;
        let mut client = tiberius::Client::connect(admin.clone(), tcp.compat_write()).await?;
        client.simple_query(sql).await?.into_results().await?;
        client.close().await
    }

    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "host": self.host, "port": self.port, "database": self.database,
                              "user": format!("leser_{}", self.suffix), "trustServerCertificate": true }),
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
        ("health.connected", vec![("engine", Param::Is("SQL Server".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: "Login failed for user",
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
        if self.admin.is_none() {
            return;
        }
        let s = &self.suffix;
        self.run(&format!("DROP TABLE zahlen_{s}, orte_{s}; DROP USER leser_{s};")).await.unwrap();
        // A login goes only when nobody uses it, and the source keeps connections open. Ended ones
        // take a moment to leave.
        let sql = format!(
            "DECLARE @ends nvarchar(max) = N'';
             SELECT @ends += N'KILL ' + CAST(session_id AS nvarchar(10)) + N';'
                 FROM sys.dm_exec_sessions WHERE login_name = N'leser_{s}';
             EXEC (@ends);
             DROP LOGIN leser_{s};"
        );
        let mut dropped = self.run(&sql).await;
        for _ in 0..50 {
            if dropped.is_ok() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
            dropped = self.run(&sql).await;
        }
        dropped.unwrap();
    }
}
