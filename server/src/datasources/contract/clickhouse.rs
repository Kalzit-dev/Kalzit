//! ClickHouse over its HTTP interface. The cases need the real server of the full run, except the one
//! that must not reach any. Each test makes tables and a login of its own, which may only read them.

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, http, sql_selections,
};
use crate::shapes::Shape;

pub(super) struct ClickHouse;

struct Database {
    /// The address with the administrator's login; `None` where no server is needed.
    admin: Option<Url>,
    url: String,
    database: String,
    /// The end of every name this test makes on the server.
    suffix: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

/// Runs statements as the administrator.
async fn run(admin: &Url, statements: &[String]) {
    let client = http();
    let mut url = admin.clone();
    let mut headers = HeaderMap::new();
    for (name, value) in
        [("x-clickhouse-user", admin.username()), ("x-clickhouse-key", admin.password().unwrap_or_default())]
    {
        headers.insert(HeaderName::from_static(name), HeaderValue::from_str(value).unwrap());
    }
    url.set_username("").unwrap();
    url.set_password(None).unwrap();
    url.set_path("/");
    url.query_pairs_mut().append_pair("database", admin.path().trim_start_matches('/'));
    for sql in statements {
        let body = Some(sql.clone().into_bytes());
        let answer = client.send_with_body(Method::POST, url.clone(), headers.clone(), body).await.unwrap();
        let ok = answer.status().is_success();
        let text = answer.text().await.unwrap();
        assert!(ok, "{sql}: {text}");
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for ClickHouse {
    fn kind(&self) -> &'static str {
        "clickhouse"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real ClickHouse")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let Some(url) = server else {
            let (url, database) = ("http://127.0.0.1:8123/".to_string(), "kalzit".to_string());
            return Box::new(Database { admin: None, url, database, suffix });
        };
        let numbers = (1..=20).map(|n| format!("({n})")).collect::<Vec<_>>().join(", ");
        run(
            &url,
            &[
                format!("CREATE TABLE zahlen_{suffix} (n Int64) ENGINE = MergeTree ORDER BY n"),
                format!("INSERT INTO zahlen_{suffix} VALUES {numbers}"),
                format!(
                    "CREATE TABLE orte_{suffix} (id Int64, name Nullable(String), hoehe Float64) \
                     ENGINE = MergeTree ORDER BY id"
                ),
                format!("INSERT INTO orte_{suffix} VALUES (9007199254740993, 'Österreich', 12.5), (2, NULL, 7.25)"),
                format!("CREATE USER leser_{suffix} IDENTIFIED BY '{PASSWORD}'"),
                format!("GRANT SELECT ON zahlen_{suffix} TO leser_{suffix}"),
                format!("GRANT SELECT ON orte_{suffix} TO leser_{suffix}"),
            ],
        )
        .await;
        let base = format!("http://{}:{}/", url.host_str().unwrap(), url.port().unwrap_or(8123));
        let database = url.path().trim_start_matches('/').to_string();
        Box::new(Database { admin: Some(url), url: base, database, suffix })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "url": self.url, "database": self.database,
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
        ("health.connected", vec![("engine", Param::Is("ClickHouse".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: "Authentication failed",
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
        run(admin, &[format!("DROP TABLE zahlen_{s}"), format!("DROP TABLE orte_{s}"), format!("DROP USER leser_{s}")])
            .await;
    }
}
