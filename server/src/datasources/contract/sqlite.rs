//! SQLite: a file in the allowed directory.

use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, sql_selections};
use crate::shapes::Shape;

pub(super) struct Sqlite;

struct Database {
    path: String,
}

#[async_trait::async_trait(?Send)]
impl Adapter for Sqlite {
    fn kind(&self) -> &'static str {
        "sqlite"
    }

    fn left_out(&self, case: Case, _mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin).then_some("a file has no login")
    }

    async fn start(&self, app: &T, _server: Option<Url>) -> Box<dyn Endpoint> {
        let numbers = (1..=20).map(|n| format!("({n})")).collect::<Vec<_>>().join(", ");
        let sql = format!(
            "CREATE TABLE zahlen (n INTEGER); INSERT INTO zahlen VALUES {numbers};
             CREATE TABLE orte (id INTEGER PRIMARY KEY, name TEXT, hoehe REAL);
             INSERT INTO orte VALUES (9007199254740993, 'Österreich', 12.5), (2, NULL, 7.25);"
        );
        let path = app.sqlite_file("vertrag.db", &sql).await;
        Box::new(Database { path: path.to_string_lossy().into_owned() })
    }
}

impl Database {
    fn asked(&self, sql: impl Into<String>) -> Asked {
        Asked { source: self.source(), query: json!({ "sql": sql.into() }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        Source { settings: json!({ "path": self.path }), secrets: json!({}) }
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected_read_only", vec![("engine", Param::Is("SQLite".into())), ("version", Param::Version)])
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(format!("SELECT n FROM zahlen WHERE n <= {n} ORDER BY n"))]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let fields = json!([
            { "name": "id", "type": "int64", "values": ["2", "9007199254740993"] },
            { "name": "name", "type": "string", "values": [null, "Österreich"] },
            { "name": "hoehe", "type": "number", "values": [7.25, 12.5] }
        ]);
        vec![(self.asked("SELECT id, name, hoehe FROM orte ORDER BY id"), fields)]
    }

    fn selections(&self) -> Vec<Selected> {
        sql_selections("orte", ["name", "hoehe"], |sql| self.asked(&sql))
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        vec![(self.source(), Known::Table { name: "orte".into(), columns: vec!["id", "name", "hoehe"] })]
    }
}
