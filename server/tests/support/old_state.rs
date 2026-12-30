//! The databases old releases left behind (`upgrades/states`, see `upgrades/README.md`), loaded
//! back into SQLite or PostgreSQL, for the tests that start from one.

// Each test binary compiles this module and uses only part of it.
#![allow(dead_code)]

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde_json::Value;
use sqlx::Connection;

use crate::common;
use crate::db_rows::{Cell, Db, Row, Tables, differences};

/// The key of every state (`upgrades/rows.mjs`).
pub const KEY: [u8; 32] = [7; 32];
/// This version's migrations, to run only the ones an old release had.
pub static MIGRATIONS: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

pub fn states_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/upgrades/states")
}

pub struct State {
    pub version: String,
    pub rows: Tables,
    /// Migration number and checksum, as the release recorded them.
    pub migrations: Vec<(i64, Vec<u8>)>,
    /// The same of its additions (`migrations/additions`), empty before 0.9.1.
    pub additions: Vec<(i64, Vec<u8>)>,
    pub facts: Value,
}

fn cell(value: &Value) -> Cell {
    match value {
        Value::Null => Cell::Null,
        Value::Number(n) => n.as_i64().map_or_else(|| Cell::Real(n.as_f64().unwrap()), Cell::Int),
        Value::String(text) => Cell::Text(text.clone()),
        Value::Object(bytes) => {
            Cell::Bytes(data_encoding::HEXLOWER.decode(bytes["hex"].as_str().unwrap().as_bytes()).unwrap())
        }
        other => panic!("not a stored value: {other}"),
    }
}

pub fn load(version: &str) -> State {
    let dir = states_dir().join(version);
    let read = |name: &str| {
        std::fs::read_to_string(dir.join(name))
            .unwrap_or_else(|e| panic!("the state of {version} (tests/upgrades/README.md): {name}: {e}"))
    };
    let mut rows = Tables::new();
    let (mut migrations, mut additions) = (Vec::new(), Vec::new());
    for line in read("rows.jsonl").lines() {
        let line: Value = serde_json::from_str(line).unwrap();
        let table = line["table"].as_str().unwrap();
        let row: Row = line["row"].as_object().unwrap().iter().map(|(c, v)| (c.clone(), cell(v))).collect();
        if ["_sqlx_migrations", kalzit::db::ADDITIONS_TABLE].contains(&table) {
            let (Cell::Int(number), Cell::Bytes(checksum)) = (&row["version"], &row["checksum"]) else {
                panic!("{version}: a migration without number or checksum")
            };
            let of = if table == "_sqlx_migrations" { &mut migrations } else { &mut additions };
            of.push((*number, checksum.clone()));
        } else {
            rows.entry(table.to_string()).or_default().push(row);
        }
    }
    migrations.sort();
    additions.sort();
    let facts = serde_json::from_str(&read("facts.json")).unwrap();
    State { version: version.to_string(), rows, migrations, additions, facts }
}

impl State {
    /// The number of the last migration the release had.
    pub fn schema(&self) -> i64 {
        self.migrations.last().unwrap().0
    }

    /// Writes the database at `url` as the release left it.
    pub async fn write(&mut self, url: &str) {
        sqlx::any::install_default_drivers();
        let schema = self.schema();
        let known: Vec<(i64, Vec<u8>)> =
            MIGRATIONS.iter().filter(|m| m.version <= schema).map(|m| (m.version, m.checksum.to_vec())).collect();
        assert_eq!(known, self.migrations, "{}: a migration changed after its release", self.version);
        let mut conn = sqlx::AnyConnection::connect(url).await.unwrap();
        MIGRATIONS.run_to(schema, &mut conn).await.unwrap();
        if let Some((last, _)) = self.additions.last() {
            let additions = kalzit::db::additions();
            let known: Vec<(i64, Vec<u8>)> =
                additions.iter().filter(|m| m.version <= *last).map(|m| (m.version, m.checksum.to_vec())).collect();
            assert_eq!(known, self.additions, "{}: an addition changed after its release", self.version);
            additions.run_to(*last, &mut conn).await.unwrap();
        }
        conn.close().await.unwrap();

        let mut db = Db::open(url).await;
        // A table the release left empty has no rows in the state; what the migrations put there
        // goes too.
        for table in kalzit::db_copy::TABLES {
            let known = match &mut db {
                Db::Sqlite(conn) => {
                    let sql = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = $1";
                    sqlx::query_scalar::<_, i64>(sql).bind(*table).fetch_one(conn).await.unwrap()
                }
                Db::Postgres(conn) => {
                    let sql = "SELECT COUNT(*) FROM information_schema.tables \
                               WHERE table_schema = current_schema() AND table_name::text = $1";
                    sqlx::query_scalar::<_, i64>(sql).bind(*table).fetch_one(conn).await.unwrap()
                }
            };
            if known > 0 {
                self.rows.entry(table.to_string()).or_default();
            } else {
                assert!(!self.rows.contains_key(*table), "{}: rows of {table}, which it does not have", self.version);
            }
        }
        db.replace_all(&self.rows).await;
        // The state arrives as it is, before anything is upgraded.
        let mut stored = Tables::new();
        for table in self.rows.keys() {
            stored.insert(table.clone(), db.rows(table).await);
        }
        let keys = self.rows.iter().map(|(t, rows)| (t.clone(), columns(rows))).collect();
        assert_eq!(differences(&self.rows, &stored, &keys, &BTreeSet::new()), Vec::<String>::new());
        db.close().await;
    }

    pub fn id(&self, name: &str) -> &str {
        self.facts["ids"][name].as_str().unwrap_or_else(|| panic!("{}: no id {name}", self.version))
    }

    pub fn count(&self, table: &str) -> usize {
        self.rows.get(table).map_or(0, Vec::len)
    }
}

fn columns(rows: &[Row]) -> Vec<String> {
    rows.first().map(|row| row.keys().cloned().collect()).unwrap_or_default()
}

pub fn text(cell: &Cell) -> &str {
    match cell {
        Cell::Text(text) => text,
        other => panic!("not a text: {other:?}"),
    }
}

/// A data directory with the secrets key of the states.
pub fn data_dir() -> tempfile::TempDir {
    let dir = common::private_tempdir();
    let file = dir.path().join(kalzit::secrets::KEY_FILE);
    std::fs::write(&file, data_encoding::BASE64.encode(&KEY)).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    dir
}

/// Every stored state, oldest first.
pub fn stored() -> Vec<String> {
    let mut found: Vec<String> = std::fs::read_dir(states_dir())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    found.sort_by_key(|v| number(v));
    found
}

pub fn number(version: &str) -> [u32; 3] {
    let parts: Vec<u32> = version.split('.').map(|p| p.parse().unwrap()).collect();
    parts.try_into().unwrap_or_else(|_| panic!("not a version: {version}"))
}
