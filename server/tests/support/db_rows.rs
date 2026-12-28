//! The rows of a Kalzit database as values that can be compared between SQLite and PostgreSQL,
//! for the tests that move a whole database (`upgrades.rs`, `round_trips.rs`).

// Each test binary compiles this module and uses only part of it.
#![allow(dead_code)]

use std::collections::{BTreeMap, BTreeSet};

use kalzit::db_copy::{SELF_REFERENCES, TABLES};
use sqlx::postgres::{PgConnection, PgRow};
use sqlx::sqlite::{SqliteConnection, SqliteRow};
use sqlx::{AssertSqlSafe, Column, Connection, Row as _, TypeInfo, ValueRef};

#[derive(Clone, Debug)]
pub enum Cell {
    Null,
    Int(i64),
    Real(f64),
    Text(String),
    Bytes(Vec<u8>),
}

impl PartialEq for Cell {
    /// Equal in meaning: SQLite keeps a whole number in a REAL column as INTEGER, and the default
    /// '' of a BYTEA column as text (`db_copy::read`).
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Cell::Null, Cell::Null) => true,
            (Cell::Int(a), Cell::Int(b)) => a == b,
            (Cell::Real(a), Cell::Real(b)) => a.to_bits() == b.to_bits(),
            (Cell::Int(a), Cell::Real(b)) | (Cell::Real(b), Cell::Int(a)) => *a as f64 == *b && *b as i64 == *a,
            (Cell::Text(a), Cell::Text(b)) => a == b,
            (Cell::Bytes(a), Cell::Bytes(b)) => a == b,
            (Cell::Text(a), Cell::Bytes(b)) | (Cell::Bytes(b), Cell::Text(a)) => a.is_empty() && b.is_empty(),
            _ => false,
        }
    }
}

pub type Row = BTreeMap<String, Cell>;

/// The rows of every table.
pub type Tables = BTreeMap<String, Vec<Row>>;

/// A quoted SQL identifier (the same quoting in SQLite and PostgreSQL).
pub fn ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// One connection with the driver of the database itself: the `Any` driver hides how a value is
/// stored.
pub enum Db {
    Sqlite(SqliteConnection),
    Postgres(PgConnection),
}

impl Db {
    pub async fn open(url: &str) -> Self {
        if url.starts_with("postgres") {
            Db::Postgres(PgConnection::connect(url).await.unwrap())
        } else {
            Db::Sqlite(SqliteConnection::connect(url).await.unwrap())
        }
    }

    pub async fn close(self) {
        match self {
            Db::Sqlite(conn) => conn.close().await.unwrap(),
            Db::Postgres(conn) => conn.close().await.unwrap(),
        }
    }

    pub async fn execute(&mut self, sql: &str) {
        let done = match self {
            Db::Sqlite(conn) => sqlx::raw_sql(AssertSqlSafe(sql.to_string())).execute(conn).await.map(|_| ()),
            Db::Postgres(conn) => sqlx::raw_sql(AssertSqlSafe(sql.to_string())).execute(conn).await.map(|_| ()),
        };
        done.unwrap_or_else(|e| panic!("{sql}: {e}"));
    }

    /// Every row of `table`, in no particular order.
    pub async fn rows(&mut self, table: &str) -> Vec<Row> {
        let sql = AssertSqlSafe(format!("SELECT * FROM {}", ident(table)));
        match self {
            Db::Sqlite(conn) => sqlx::query(sql).fetch_all(conn).await.unwrap().iter().map(sqlite_row).collect(),
            Db::Postgres(conn) => sqlx::query(sql).fetch_all(conn).await.unwrap().iter().map(postgres_row).collect(),
        }
    }

    /// Every table of Kalzit's database with its rows.
    pub async fn tables(&mut self) -> Tables {
        let mut all = Tables::new();
        for table in TABLES {
            all.insert(table.to_string(), self.rows(table).await);
        }
        all
    }

    /// Writes `row` as it is.
    pub async fn insert(&mut self, table: &str, row: &Row) {
        // NULL is written into the text, so every bound value has the type of its column.
        let mut values = Vec::new();
        let mut bound = Vec::new();
        for cell in row.values() {
            if matches!(cell, Cell::Null) {
                values.push("NULL".to_string());
            } else {
                bound.push(cell);
                values.push(format!("${}", bound.len()));
            }
        }
        let columns: Vec<String> = row.keys().map(|c| ident(c)).collect();
        let sql = format!("INSERT INTO {} ({}) VALUES ({})", ident(table), columns.join(", "), values.join(", "));
        macro_rules! run {
            ($conn:expr) => {{
                let mut query = sqlx::query(AssertSqlSafe(sql));
                for cell in bound {
                    query = match cell {
                        Cell::Int(v) => query.bind(*v),
                        Cell::Real(v) => query.bind(*v),
                        Cell::Text(v) => query.bind(v.clone()),
                        Cell::Bytes(v) => query.bind(v.clone()),
                        Cell::Null => unreachable!("written into the text"),
                    };
                }
                query.execute($conn).await.map(|_| ())
            }};
        }
        let done = match self {
            Db::Sqlite(conn) => run!(conn),
            Db::Postgres(conn) => run!(conn),
        };
        done.unwrap_or_else(|e| panic!("{table}: {e}: {row:?}"));
    }

    /// Replaces the contents of every table with `rows`, parents before what refers to them.
    pub async fn replace_all(&mut self, rows: &Tables) {
        self.execute("BEGIN").await;
        for table in TABLES.iter().rev().filter(|t| rows.contains_key(**t)) {
            self.execute(&format!("DELETE FROM {}", ident(table))).await;
        }
        for table in TABLES.iter().filter(|t| rows.contains_key(**t)) {
            for row in parents_first(table, &rows[*table]) {
                self.insert(table, row).await;
            }
        }
        self.execute("COMMIT").await;
    }
}

/// `rows` of `table` with each row after the row of the same table it refers to.
fn parents_first<'a>(table: &str, rows: &'a [Row]) -> Vec<&'a Row> {
    let Some((_, parent)) = SELF_REFERENCES.iter().find(|(t, _)| *t == table) else {
        return rows.iter().collect();
    };
    let mut sorted: Vec<&Row> = Vec::new();
    while sorted.len() < rows.len() {
        let next: Vec<&Row> = rows
            .iter()
            .filter(|row| !sorted.iter().any(|s| s["id"] == row["id"]))
            .filter(|row| row[*parent] == Cell::Null || sorted.iter().any(|s| s["id"] == row[*parent]))
            .collect();
        assert!(!next.is_empty(), "{table}: a row refers to a missing parent");
        sorted.extend(next);
    }
    sorted
}

fn sqlite_row(row: &SqliteRow) -> Row {
    let mut cells = Row::new();
    for (i, column) in row.columns().iter().enumerate() {
        let raw = row.try_get_raw(i).unwrap();
        // SQLite keeps a type per value, so the value's own class counts, not the column's.
        let cell = if raw.is_null() {
            Cell::Null
        } else {
            let class = raw.type_info().name().to_string();
            match class.as_str() {
                "INTEGER" => Cell::Int(row.try_get_unchecked(i).unwrap()),
                "REAL" => Cell::Real(row.try_get_unchecked(i).unwrap()),
                "TEXT" => Cell::Text(row.try_get_unchecked(i).unwrap()),
                "BLOB" => Cell::Bytes(row.try_get_unchecked(i).unwrap()),
                other => panic!("column {}: unexpected storage class {other}", column.name()),
            }
        };
        cells.insert(column.name().to_string(), cell);
    }
    cells
}

fn postgres_row(row: &PgRow) -> Row {
    let mut cells = Row::new();
    for (i, column) in row.columns().iter().enumerate() {
        let cell = match column.type_info().name() {
            "INT8" => row.get::<Option<i64>, _>(i).map(Cell::Int),
            "INT4" => row.get::<Option<i32>, _>(i).map(|v| Cell::Int(v.into())),
            "INT2" => row.get::<Option<i16>, _>(i).map(|v| Cell::Int(v.into())),
            "BOOL" => row.get::<Option<bool>, _>(i).map(|v| Cell::Int(v.into())),
            "FLOAT8" => row.get::<Option<f64>, _>(i).map(Cell::Real),
            "BYTEA" => row.get::<Option<Vec<u8>>, _>(i).map(Cell::Bytes),
            "TEXT" | "VARCHAR" => row.get::<Option<String>, _>(i).map(Cell::Text),
            other => panic!("column {}: unexpected type {other}", column.name()),
        };
        cells.insert(column.name().to_string(), cell.unwrap_or(Cell::Null));
    }
    cells
}

/// `cell` short enough for a message.
fn short(cell: &Cell) -> String {
    let text = format!("{cell:?}");
    match text.char_indices().nth(200) {
        Some((end, _)) => format!("{}... ({} characters)", &text[..end], text.chars().count()),
        None => text,
    }
}

/// What `after` does not hold of `before`: every row, found by the columns `keys` answers for its
/// table, with every column it had, and the same number of rows. New columns are no difference.
/// `ignore` names `table.column` pairs a caller checks by itself.
pub fn differences(
    before: &Tables,
    after: &Tables,
    keys: &BTreeMap<String, Vec<String>>,
    ignore: &BTreeSet<&str>,
) -> Vec<String> {
    let mut found = Vec::new();
    for (table, rows) in before {
        let Some(now) = after.get(table) else {
            found.push(format!("{table}: the table is gone"));
            continue;
        };
        if now.len() != rows.len() {
            found.push(format!("{table}: {} rows, now {}", rows.len(), now.len()));
        }
        let key = &keys[table];
        let name = |row: &Row| key.iter().map(|k| format!("{:?}", row[k])).collect::<Vec<_>>().join(" ");
        let by_key: BTreeMap<String, &Row> = now.iter().map(|row| (name(row), row)).collect();
        for row in rows {
            let Some(new) = by_key.get(&name(row)) else {
                found.push(format!("{table}: the row {} is gone", name(row)));
                continue;
            };
            for (column, cell) in row {
                if ignore.contains(format!("{table}.{column}").as_str()) {
                    continue;
                }
                match new.get(column) {
                    Some(value) if value == cell => {}
                    Some(value) => {
                        found.push(format!("{table}.{column} of {}: {}, now {}", name(row), short(cell), short(value)))
                    }
                    None => found.push(format!("{table}.{column}: the column is gone")),
                }
            }
        }
    }
    found
}

/// The primary key columns of every table, read from a SQLite database.
pub async fn primary_keys(sqlite: &mut SqliteConnection) -> BTreeMap<String, Vec<String>> {
    let mut keys = BTreeMap::new();
    for table in TABLES {
        let columns: Vec<(String, i64)> = sqlx::query_as("SELECT name, pk FROM pragma_table_info($1)")
            .bind(*table)
            .fetch_all(&mut *sqlite)
            .await
            .unwrap();
        let mut key: Vec<(i64, String)> =
            columns.iter().filter(|(_, pk)| *pk > 0).map(|(c, pk)| (*pk, c.clone())).collect();
        key.sort();
        // A table without a primary key: the whole row.
        let names = if key.is_empty() {
            columns.into_iter().map(|(c, _)| c).collect()
        } else {
            key.into_iter().map(|(_, c)| c).collect()
        };
        keys.insert(table.to_string(), names);
    }
    keys
}
