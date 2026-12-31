//! Oracle. The cases need the real server of the full run, except the one that must not reach any.
//! Each test makes tables of its own. The login of the full run may not create another one, so the
//! source reads with the login that made the tables.

use std::time::Duration;

use oracle_rs::Connection;
use reqwest::Url;
use serde_json::{Value, json};

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, sql_selections,
};
use crate::shapes::Shape;

pub(super) struct Oracle;

struct Database {
    host: String,
    port: u16,
    service: String,
    user: String,
    password: String,
    /// The end of every name this test makes on the server; Oracle stores names in upper case.
    suffix: String,
    /// The tables are on a server.
    real: bool,
}

const WRONG: &str = "Falsch-0815-geheim";

impl Database {
    async fn connect(&self) -> Connection {
        let target = format!("{}:{}/{}", self.host, self.port, self.service);
        Connection::connect(&target, &self.user, &self.password).await.unwrap()
    }

    async fn run(&self, statements: &[String]) {
        let admin = self.connect().await;
        for sql in statements {
            admin.execute(sql, &[]).await.unwrap_or_else(|e| panic!("{sql}: {e}"));
        }
        admin.commit().await.unwrap();
        admin.close().await.unwrap();
    }

    /// Waits until a read-only transaction, as Kalzit runs every query in, may read `table`: Oracle
    /// refuses one whose definition it counts as newer than the transaction (ORA-01466), and
    /// compares the two coarsely. A refusal may end the session, so each try has its own.
    async fn readable(&self, table: &str) {
        let read = async {
            loop {
                let session = self.connect().await;
                let read = async {
                    session.execute("SET TRANSACTION READ ONLY", &[]).await?;
                    session.query(&format!("SELECT COUNT(*) FROM {table}"), &[]).await
                }
                .await;
                let _ = session.close().await;
                match read {
                    Ok(_) => break,
                    Err(e) => println!("{table} is not readable yet: {e}"),
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(30), read).await.expect("the new table was not readable in time");
    }

    fn with_login(&self, user: &str, password: &str) -> Source {
        Source {
            settings: json!({ "host": self.host, "port": self.port, "serviceName": self.service, "user": user }),
            secrets: json!({ "password": password }),
        }
    }

    fn asked(&self, sql: String) -> Asked {
        Asked { source: self.source(), query: json!({ "sql": sql }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for Oracle {
    fn kind(&self) -> &'static str {
        "oracle"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real Oracle Database")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_uppercase();
        let real = server.is_some();
        let url = server.unwrap_or_else(|| Url::parse("oracle://kalzit:geheim@127.0.0.1:1521/FREEPDB1").unwrap());
        let at = Database {
            host: url.host_str().unwrap().trim_matches(['[', ']']).to_string(),
            port: url.port().unwrap_or(1521),
            service: url.path().trim_start_matches('/').to_string(),
            user: url.username().to_string(),
            password: url.password().unwrap_or_default().to_string(),
            suffix,
            real,
        };
        if real {
            let s = &at.suffix;
            at.run(&[
                format!("CREATE TABLE zahlen_{s} (n NUMBER(5))"),
                format!("INSERT INTO zahlen_{s} SELECT LEVEL FROM dual CONNECT BY LEVEL <= 20"),
                format!(
                    "CREATE TABLE orte_{s} (id NUMBER(19), name VARCHAR2(40), hoehe NUMBER(10, 2), \
                     stufe NUMBER(5), doc JSON, text VARCHAR2(200) CHECK (text IS JSON))"
                ),
                format!(
                    "INSERT INTO orte_{s} VALUES (9007199254740993, 'Österreich', 12.5, 4, \
                     '{{\"gross\": 9007199254740993, \"klein\": 2}}', '{{\"gross\": 9007199254740993}}')"
                ),
                format!("INSERT INTO orte_{s} VALUES (2, NULL, 7.25, 3, '{{\"klein\": 3}}', NULL)"),
            ])
            .await;
            for table in ["zahlen", "orte"] {
                at.readable(&format!("{table}_{s}")).await;
            }
        }
        Box::new(at)
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_login(&self.user, &self.password)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Oracle".into())), ("version", Param::Version)])
    }

    /// A user that does not exist: Oracle refuses it like a wrong password, but it locks a user
    /// after ten of those. The driver keeps only that Oracle refused the login, not its words
    /// (ORA-01017).
    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_login(&format!("LESER_{}", self.suffix), WRONG),
            forms: vec![WRONG.into()],
            refusal: "authentication rejected",
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(format!("SELECT n FROM zahlen_{} WHERE n <= {n} ORDER BY n", self.suffix))]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let large = json!({ "$type": "int64", "value": "9007199254740993" });
        let fields = json!([
            { "name": "ID", "type": "decimal", "values": ["2", "9007199254740993"] },
            { "name": "NAME", "type": "string", "values": [null, "Österreich"] },
            { "name": "HOEHE", "type": "decimal", "values": ["7.25", "12.5"] },
            { "name": "STUFE", "type": "number", "values": [3, 4] },
            { "name": "DOC", "type": "json", "values": [{ "klein": 3 }, { "gross": large, "klein": 2 }] },
            { "name": "TEXT", "type": "string", "values": [null, "{\"gross\": 9007199254740993}"] }
        ]);
        let sql = format!("SELECT id, name, hoehe, stufe, doc, text FROM orte_{} ORDER BY id", self.suffix);
        vec![(self.asked(sql), fields)]
    }

    fn selections(&self) -> Vec<Selected> {
        sql_selections(&format!("orte_{}", self.suffix), ["NAME", "HOEHE"], |sql| self.asked(sql))
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let name = format!("ORTE_{}", self.suffix);
        vec![(self.source(), Known::Table { name, columns: vec!["ID", "NAME", "HOEHE", "STUFE", "DOC", "TEXT"] })]
    }

    async fn stop(&self) {
        if self.real {
            let s = &self.suffix;
            self.run(&[format!("DROP TABLE zahlen_{s} PURGE"), format!("DROP TABLE orte_{s} PURGE")]).await;
        }
    }
}
