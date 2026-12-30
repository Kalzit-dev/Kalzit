//! What of a data source an AI function may put into a prompt. Every AI feature that sends a
//! schema or a result goes through here, never around it:
//!
//! - A data source closed to AI (`ai_datasource_access.readable`, off by default) gives nothing:
//!   no schema, no results. Explain and draft then send only the query text the user typed
//!   (`schema_for_model` answers `None`); summarize and the chat refuse the source
//!   (`result_for_model` answers `ai.datasource_not_readable`).
//! - Excluded fields keep their name and lose their value: it becomes `EXCLUDED`, so the model
//!   sees that the field exists but never its content.
//! - A schema loses the values it lists for an excluded field (`redact_schema`).
//! - A result is cut to `ai.max_rows_to_model` rows, documents or nodes, and says so.
//!
//! Matching is deliberately broad, since results do not always name their table: an entry
//! excludes a field whose name or dotted path equals it, or where one is a dotted suffix of the
//! other (`kunden.email` excludes the column `email` of every result of the source, and
//! `email` excludes `kunde.email` inside a document), after NFKC and case folding. An excluded
//! object or array is replaced as a whole, also inside JSON columns. Graph properties match by
//! property name or `Label.property`.
//!
//! Excluding works by name and is best effort, not a security boundary: a query that renames a
//! column (`email AS kontakt`) or computes from it (`lower(email)`) passes its values under
//! another name. The boundary is the opt-in of the source and the rights of the person asking.
//! Values that serve as a graph node's or edge's id, or as a document's `_id`, are not replaced:
//! a node whose id is an e-mail address shows it although the property `email` is excluded.
//!
//! Stored chats are checked again with the rules as they are when read (`restrict_stored`), so
//! a field excluded or a row limit lowered later reaches the results already kept.

use std::collections::BTreeSet;

use axum::http::StatusCode;
use serde_json::{Map, Value, json};

use super::store::{self, DatasourceAccess};
use crate::app::AppState;
use crate::dashboards::model::ValuesFrom;
use crate::datasources::SourceSchema;
use crate::error::{ApiError, ApiResult};
use crate::shapes::QueryResult;

/// What replaces the value of an excluded field.
pub const EXCLUDED: &str = "[excluded]";
/// The most entries one data source may exclude.
pub const MAX_EXCLUDED: usize = 200;
const MAX_ENTRY_CHARS: usize = 256;

/// Field names too common to refuse a query for unless the entry's own table qualifies them.
pub const GENERIC: &[&str] = &[
    "id",
    "name",
    "title",
    "label",
    "type",
    "kind",
    "key",
    "value",
    "status",
    "date",
    "time",
    "count",
    "created_at",
    "updated_at",
];

/// The rules for one data source, loaded once per AI call.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DataPolicy {
    pub readable: bool,
    /// Lower case, trimmed.
    excluded: Vec<String>,
    pub max_rows: usize,
}

impl DataPolicy {
    pub fn new(access: &DatasourceAccess, max_rows: usize) -> Self {
        let excluded = access.excluded_fields.iter().map(|e| fold(e.trim())).filter(|e| !e.is_empty()).collect();
        Self { readable: access.readable, excluded, max_rows }
    }

    /// The rules as text, for the query cache's key of an AI call (`datasources::cache`): an
    /// answer kept under one set of rules is never served under another.
    pub fn fingerprint(&self) -> String {
        let mut excluded = self.excluded.clone();
        excluded.sort();
        serde_json::to_string(&(self.readable, excluded, self.max_rows)).unwrap_or_default()
    }

    /// The rules for a result made from several sources (a panel's steps join or combine their
    /// queries): readable only when every source is, with the excluded fields of all of them and
    /// the smallest row limit.
    pub fn merged<'a>(policies: impl IntoIterator<Item = &'a DataPolicy>) -> Self {
        let mut out = Self { readable: true, excluded: Vec::new(), max_rows: usize::MAX };
        for p in policies {
            out.readable &= p.readable;
            out.max_rows = out.max_rows.min(p.max_rows);
            for e in &p.excluded {
                if !out.excluded.contains(e) {
                    out.excluded.push(e.clone());
                }
            }
        }
        if out.max_rows == usize::MAX {
            out.max_rows = 0;
            out.readable = false;
        }
        out
    }

    /// The first excluded entry a query text names as a word: the entry itself or its last
    /// segment (`kunden.email` is named by `email`), compared after the same folding. A query the
    /// model writes could otherwise read an excluded field under another name (`email AS x`).
    ///
    /// Best effort, like excluding itself: a query can still reach a value without naming its
    /// field (a whole-row cast, `FOR JSON`, `$$ROOT`, `keys(n)`, escapes in identifiers). To keep
    /// false refusals rare without a way around: for an entry with a table (`kunden.email`), a
    /// query that never names that table lets the field through under another qualifier
    /// (`users.email`), and a very generic field name (`GENERIC`) unqualified; a query that names
    /// the table anywhere is refused for any mention of the field. A bare generic entry (`id`)
    /// never refuses a query.
    pub fn excluded_named_in(&self, text: &str) -> Option<String> {
        let text = fold(text);
        let is_word = |c: char| c.is_alphanumeric() || c == '_';
        // Each whole-word mention of `word`, with the word before a dot in front of it, if any.
        let mentions = |word: &str| -> Vec<Option<String>> {
            if word.is_empty() {
                return Vec::new();
            }
            text.match_indices(word)
                .filter(|(at, _)| {
                    let before = text[..*at].chars().next_back();
                    let after = text[at + word.len()..].chars().next();
                    !before.is_some_and(is_word) && !after.is_some_and(is_word)
                })
                .map(|(at, _)| {
                    let head = text[..at].strip_suffix('.')?;
                    let start =
                        head.char_indices().rev().find(|(_, c)| !is_word(*c)).map_or(0, |(i, c)| i + c.len_utf8());
                    Some(head[start..].to_string())
                })
                .collect()
        };
        for entry in &self.excluded {
            let (table, field) = match entry.rsplit_once('.') {
                Some((table, field)) => (Some(table.rsplit('.').next().unwrap_or(table)), field),
                None => (None, entry.as_str()),
            };
            let generic = GENERIC.contains(&field);
            if generic && table.is_none() {
                continue;
            }
            // Where the entry's table is named anywhere in the query, every mention of the field
            // refuses it: an alias, a CTE or a subquery could stand for the table under any name.
            let table_named = table.is_some_and(|t| !mentions(t).is_empty());
            for qualifier in mentions(field) {
                let refused = match table {
                    Some(_) if table_named => true,
                    // The table is not read: another table's field passes, a bare one does not
                    // (unless its name is generic).
                    Some(_) => qualifier.is_none() && !generic,
                    None => true,
                };
                if refused {
                    return Some(entry.clone());
                }
            }
        }
        None
    }

    /// Whether any field is excluded: then no error text of the source goes on either
    /// (`tool_error`).
    pub fn excludes_any(&self) -> bool {
        !self.excluded.is_empty()
    }

    /// The first of `values_from`'s paths that reads an excluded value, or one inside an excluded
    /// object (`adresse.ort` with `adresse` excluded).
    pub fn excluded_in_values_from(&self, values_from: &ValuesFrom) -> Option<String> {
        let inside = |path: &str| path.match_indices('.').any(|(at, _)| self.excludes(&path[..at]));
        [&values_from.value, &values_from.text]
            .into_iter()
            .flatten()
            .find(|path| !path.is_empty() && (self.excludes(path) || inside(path)))
            .cloned()
    }

    /// The excluded field a variable's options would come from: its first column gives the
    /// values, the second the labels, whatever the query calls them (`SELECT *`). A JSON column
    /// counts when it holds an excluded path.
    pub fn excluded_in_options(&self, result: &QueryResult) -> Option<String> {
        let QueryResult::Frame { frame } = result else { return None };
        let holds = |name: &str, value: &Value| {
            let mut hits = 0;
            if value.is_object() || value.is_array() {
                redact_value(self, name, &mut value.clone(), &mut hits);
            }
            hits > 0
        };
        frame
            .fields()
            .iter()
            .take(2)
            .find(|f| self.excludes(&f.name) || f.values.iter().any(|v| holds(&f.name, v)))
            .map(|f| f.name.clone())
    }

    /// Whether the value at `path` (a field name or dotted path) is excluded. Besides the path
    /// itself and dotted suffixes, the last segments are compared: a step that joins frames names
    /// their fields `A.email` and `B.email`, which `kunden.email` must cover too.
    pub fn excludes(&self, path: &str) -> bool {
        let path = fold(path);
        let last = |s: &str| s.rsplit('.').next().unwrap_or(s).to_string();
        let path_last = last(&path);
        self.excluded
            .iter()
            .any(|e| *e == path || ends_with_segment(e, &path) || ends_with_segment(&path, e) || last(e) == path_last)
    }
}

/// A name as it is compared: NFKC, lower case, and the case foldings `to_lowercase` leaves out
/// (`ß` as `ss`, final `ς` as `σ`), NFKC again; so `Straße`, `STRASSE` and `ｓｔｒａｓｓｅ` are one.
fn fold(s: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    let lower: String = s.nfkc().collect::<String>().to_lowercase().replace('ß', "ss").replace('ς', "σ");
    lower.nfkc().collect()
}

/// `long` ends with `.short`.
fn ends_with_segment(long: &str, short: &str) -> bool {
    long.len() > short.len() && long.ends_with(short) && long.as_bytes()[long.len() - short.len() - 1] == b'.'
}

/// The policy of a data source as stored now.
pub async fn policy(state: &AppState, datasource_id: &str) -> ApiResult<DataPolicy> {
    let access = store::datasource_access(&state.db, datasource_id).await?;
    Ok(DataPolicy::new(&access, super::service::max_rows_to_model(state).await?))
}

/// Checks a list of excluded fields as an admin enters it; returns it trimmed, without
/// duplicates, in the order given.
pub fn clean_excluded(entries: &[String]) -> ApiResult<Vec<String>> {
    if entries.len() > MAX_EXCLUDED {
        return Err(ApiError::validation(format!("excludedFields takes at most {MAX_EXCLUDED} entries"))
            .with_field("excludedFields")
            .because("ai.excluded_fields_invalid")
            .param("max", MAX_EXCLUDED));
    }
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.trim();
        let ok = !entry.is_empty()
            && entry.chars().count() <= MAX_ENTRY_CHARS
            && !entry.chars().any(char::is_control)
            && entry.split('.').all(|s| !s.trim().is_empty());
        if !ok {
            return Err(ApiError::validation(format!(
                "excludedFields entries are names or dotted paths of 1 to {MAX_ENTRY_CHARS} characters"
            ))
            .with_field("excludedFields")
            .because("ai.excluded_fields_invalid")
            .param("max", MAX_EXCLUDED));
        }
        if seen.insert(fold(entry)) {
            out.push(entry.to_string());
        }
    }
    Ok(out)
}

/// The schema of a source of `kind` for a prompt, or `None` when the source is closed to AI: then
/// explain and draft send only the query text. Field names stay, as excluded fields keep their
/// names; values a schema lists are redacted (`redact_schema`).
pub fn schema_for_model(policy: &DataPolicy, kind: &str, schema: &SourceSchema) -> Option<Value> {
    if !policy.readable {
        return None;
    }
    let mut value = serde_json::to_value(schema).unwrap_or(Value::Null);
    redact_schema(policy, kind, &mut value);
    Some(value)
}

/// The fields of the results whose values a schema lists as names, by the kind of the source and
/// where in its schema they are: a member, or a tag of a trace source. An entry of its own is
/// needed for every kind whose schema has the form `labels`, `metrics`, `keys` or `jira`
/// (`every_kind_says_which_values_its_schema_lists`).
const LISTED: &[(&str, &str, &[&str])] = &[
    ("prometheus", "metrics", &["__name__"]),
    ("graphite", "metrics", &["name"]),
    ("zabbix", "metrics", &["key"]),
    ("redis", "keys", &["key"]),
    ("jira", "projects", &["project"]),
    ("jira", "boards", &["board"]),
    // The values of a label belong to the field of the label's name.
    ("loki", "values", &[]),
    ("tempo", "resource.service.name", SERVICE),
    ("tempo", "name", OPERATION),
    ("jaeger", "labels", SERVICE),
    ("jaeger", "values", OPERATION),
];
/// A service and an operation as spans and as the list of a trace search name them.
const SERVICE: &[&str] = &["service", "rootService"];
const OPERATION: &[&str] = &["operation", "rootOperation"];

/// Whether what the schema of `kind` lists at `place` are values of an excluded field.
fn lists_excluded(policy: &DataPolicy, kind: &str, place: &str) -> bool {
    LISTED.iter().any(|(k, p, fields)| *k == kind && *p == place && fields.iter().any(|f| policy.excludes(f)))
}

/// Takes the values of excluded fields out of the schema of a source of `kind`, in place, and
/// answers whether that changed it. Most schemas hold only names; values are in
///
/// - the label values of log and trace sources, and with Jaeger the services themselves,
/// - the lists where a name is the value of a field of the results (metric names, item keys, keys),
/// - a column type or an index expression that spells out its values (`Enum8('a' = 1)`),
/// - the paths below an excluded object, whose keys can be data (`besuche.<address>.am`).
///
/// Of a plugin's schema, which the plugin writes freely, only the members Kalzit knows go on.
/// Without excluded fields nothing changes.
pub fn redact_schema(policy: &DataPolicy, kind: &str, schema: &mut Value) -> bool {
    if !policy.excludes_any() || schema.is_null() {
        return false;
    }
    let before = schema.clone();
    let form = schema.get("kind").and_then(Value::as_str).unwrap_or_default().to_string();
    match form.as_str() {
        "labels" => {
            only(schema, &["kind", "labels", "values"]);
            redact_labels(policy, kind, schema);
        }
        "tables" | "indices" => {
            only(schema, &["kind", form.as_str()]);
            for table in list(schema, &form) {
                only(table, &["schema", "name", "columns"]);
                keep(table, "columns", |column| !below_excluded(policy, text(column, "name")));
                for column in list(table, "columns") {
                    only(column, &["name", "type"]);
                    redact_column_type(policy, column);
                }
            }
        }
        "metrics" => {
            only(schema, &["kind", "metrics", "labels"]);
            if lists_excluded(policy, kind, "metrics") {
                hide(schema.get_mut("metrics"));
            }
        }
        "keys" => {
            only(schema, &["kind", "keys", "complete"]);
            if lists_excluded(policy, kind, "keys") {
                hide(schema.get_mut("keys"));
            }
        }
        "jira" => {
            only(schema, &["kind", "fields", "boards", "projects"]);
            for listed in ["projects", "boards"] {
                if lists_excluded(policy, kind, listed) {
                    hide(schema.get_mut(listed));
                }
            }
        }
        "fields" => {
            only(schema, &["kind", "fields"]);
            known_fields(policy, schema);
        }
        "collections" => {
            only(schema, &["kind", "database", "collections"]);
            for collection in list(schema, "collections") {
                only(collection, &["name", "type", "indexes", "fields", "sampled"]);
                known_fields(policy, collection);
                keep(collection, "indexes", |index| {
                    let keys = index.get("keys").and_then(Value::as_array).into_iter().flatten();
                    !keys.map(|key| text(key, "field")).any(|field| index_names_values(policy, field))
                });
                for index in list(collection, "indexes") {
                    only(index, &["name", "keys", "unique"]);
                    list(index, "keys").for_each(|key| only(key, &["field", "kind"]));
                }
            }
        }
        "graph" => {
            let known = ["kind", "labels", "edgeTypes", "propertyKeys", "queries", "queryParams", "gsql"];
            // What a GSQL editor completes comes from Kalzit's own TigerGraph source only.
            only(schema, if kind == "tigergraph" { &known[..] } else { &known[..6] });
            for params in schema.get_mut("queryParams").and_then(Value::as_object_mut).into_iter().flatten() {
                for param in params.1.as_array_mut().into_iter().flatten() {
                    only(param, &["name", "type"]);
                }
            }
        }
        // A form without rules here: nothing of it goes on.
        _ => *schema = Value::Null,
    }
    *schema != before
}

fn redact_labels(policy: &DataPolicy, kind: &str, schema: &mut Value) {
    // Jaeger lists its services as labels and their operations as values.
    if kind == "jaeger" && lists_excluded(policy, kind, "labels") {
        hide(schema.get_mut("labels"));
        schema["values"] = json!({});
    }
    for (label, values) in schema.get_mut("values").and_then(Value::as_object_mut).into_iter().flatten() {
        let excluded = if kind == "jaeger" {
            lists_excluded(policy, kind, "values")
        } else {
            // Spans carry two of Tempo's tags as fields of their own.
            policy.excludes(label) || lists_excluded(policy, kind, label)
        };
        if excluded {
            hide(Some(values));
        }
    }
}

/// A type that spells out values (`Enum8('a' = 1)`), of an excluded column or with an excluded
/// field inside (`Tuple(email Enum8(...))`).
fn redact_column_type(policy: &DataPolicy, column: &mut Value) {
    let data_type = text(column, "type");
    let excluded = policy.excludes(text(column, "name")) || names_excluded(policy, data_type);
    if data_type.contains(['\'', '"']) && excluded {
        column["type"] = json!(EXCLUDED);
    }
}

/// Whether a word of `expression` is the name of an excluded field.
fn names_excluded(policy: &DataPolicy, expression: &str) -> bool {
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    expression.split(|c| !is_word(c)).any(|word| !word.is_empty() && policy.excludes(word))
}

/// Whether the field of an index names a path below an excluded object, or is an expression that
/// spells out values and names an excluded field (Couchbase: ``(`kontakt`).`art` = "privat"``).
fn index_names_values(policy: &DataPolicy, field: &str) -> bool {
    below_excluded(policy, &field.replace(['(', ')', '`'], ""))
        || (field.contains(['\'', '"']) && names_excluded(policy, field))
}

/// Whether `path` lies below an excluded one (`besuche.ana` and `besuche[].ana` below `besuche`).
fn below_excluded(policy: &DataPolicy, path: &str) -> bool {
    path.match_indices('.').any(|(at, _)| policy.excludes(&path[..at].replace("[]", "")))
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default()
}

/// Keeps the entries of the list `key` of `value` that pass `test`.
fn keep(value: &mut Value, key: &str, test: impl Fn(&Value) -> bool) {
    if let Some(entries) = value.get_mut(key).and_then(Value::as_array_mut) {
        entries.retain(test);
    }
}

fn known_fields(policy: &DataPolicy, schema: &mut Value) {
    keep(schema, "fields", |field| !below_excluded(policy, text(field, "path")));
    for field in list(schema, "fields") {
        only(field, &["path", "coverage", "types"]);
        list(field, "types").for_each(|share| only(share, &["name", "share"]));
    }
}

/// The entries of the list `key` of `value`.
fn list<'a>(value: &'a mut Value, key: &str) -> impl Iterator<Item = &'a mut Value> {
    value.get_mut(key).and_then(Value::as_array_mut).into_iter().flatten()
}

/// Keeps only `members` of an object.
fn only(value: &mut Value, members: &[&str]) {
    if let Value::Object(map) = value {
        map.retain(|key, _| members.contains(&key.as_str()));
    }
}

/// Replaces a list of values that is not empty by one marker, so their number is not told either.
fn hide(values: Option<&mut Value>) {
    if let Some(values) = values
        && values.as_array().is_none_or(|v| !v.is_empty())
    {
        *values = json!([EXCLUDED]);
    }
}

/// A result for a prompt: excluded values replaced, cut to the row limit.
#[derive(Clone, Debug, PartialEq)]
pub struct ForModel {
    pub value: Value,
    /// Rows, documents or nodes that went in.
    pub rows: usize,
    /// More were there and were left out.
    pub truncated: bool,
    /// Values that were replaced.
    pub excluded_values: usize,
}

fn not_readable() -> ApiError {
    ApiError::new(StatusCode::CONFLICT, "ai_unavailable", "this data source is not open to AI")
        .because("ai.datasource_not_readable")
}

/// The result of a query on a source, as AI may receive it; refused for a source closed to AI.
pub fn result_for_model(policy: &DataPolicy, result: &QueryResult) -> ApiResult<ForModel> {
    if !policy.readable {
        return Err(not_readable());
    }
    let mut hits = 0;
    let (value, rows, truncated) = match result {
        QueryResult::Frame { frame } => {
            let total = frame.rows();
            let rows = total.min(policy.max_rows);
            let fields: Vec<Value> = frame
                .fields()
                .iter()
                .map(|f| {
                    let excluded = policy.excludes(&f.name);
                    let values: Vec<Value> = f
                        .values
                        .iter()
                        .take(rows)
                        .map(|v| {
                            if excluded && !v.is_null() {
                                count_replaced(v, &mut hits);
                                json!(EXCLUDED)
                            } else {
                                // A JSON column holds objects whose paths can be excluded too.
                                let mut v = v.clone();
                                redact_value(policy, &f.name, &mut v, &mut hits);
                                v
                            }
                        })
                        .collect();
                    json!({ "name": f.name, "type": f.field_type, "values": values })
                })
                .collect();
            (json!({ "shape": "frame", "fields": fields }), rows, total > rows)
        }
        QueryResult::Documents { documents } => {
            let total = documents.documents.len();
            let docs: Vec<Value> = documents
                .documents
                .iter()
                .take(policy.max_rows)
                .map(|d| {
                    let mut value: Value = serde_json::from_str(d.get()).unwrap_or(Value::Null);
                    redact_value(policy, "", &mut value, &mut hits);
                    value
                })
                .collect();
            let rows = docs.len();
            (json!({ "shape": "documents", "documents": docs }), rows, total > rows)
        }
        QueryResult::Graph { graph } => {
            let total = graph.nodes.len();
            let kept: BTreeSet<&str> = graph.nodes.iter().take(policy.max_rows).map(|n| n.id.as_str()).collect();
            let nodes: Vec<Value> = graph
                .nodes
                .iter()
                .take(policy.max_rows)
                .map(|n| {
                    let props = redact_properties(policy, &n.labels, &n.properties, &mut hits);
                    json!({ "id": n.id, "labels": n.labels, "properties": props })
                })
                .collect();
            let edges: Vec<Value> = graph
                .edges
                .iter()
                .filter(|e| kept.contains(e.from.as_str()) && kept.contains(e.to.as_str()))
                .map(|e| {
                    let props = redact_properties(policy, std::slice::from_ref(&e.edge_type), &e.properties, &mut hits);
                    json!({ "id": e.id, "type": e.edge_type, "from": e.from, "to": e.to, "properties": props })
                })
                .collect();
            let rows = nodes.len();
            (json!({ "shape": "graph", "nodes": nodes, "edges": edges }), rows, total > rows)
        }
        // Each span is redacted as a document: an excluded `http.url` reaches
        // `attributes.http.url`, in events and links too.
        QueryResult::Trace { trace } => {
            let total = trace.spans.len();
            let spans: Vec<Value> = trace
                .spans
                .iter()
                .take(policy.max_rows)
                .map(|s| {
                    let mut value = serde_json::to_value(s).unwrap_or(Value::Null);
                    redact_value(policy, "", &mut value, &mut hits);
                    value
                })
                .collect();
            let rows = spans.len();
            (json!({ "shape": "trace", "spans": spans }), rows, total > rows)
        }
    };
    Ok(ForModel { value, rows, truncated, excluded_values: hits })
}

fn redact_properties(
    policy: &DataPolicy,
    labels: &[String],
    properties: &std::collections::BTreeMap<String, Value>,
    hits: &mut usize,
) -> Map<String, Value> {
    properties
        .iter()
        .map(|(k, v)| {
            let excluded = policy.excludes(k) || labels.iter().any(|l| policy.excludes(&format!("{l}.{k}")));
            if excluded {
                count_replaced(v, hits);
                (k.clone(), json!(EXCLUDED))
            } else {
                let mut v = v.clone();
                redact_value(policy, k, &mut v, hits);
                (k.clone(), v)
            }
        })
        .collect()
}

/// Counts a value about to be replaced, unless it holds nothing (null) or was replaced before.
fn count_replaced(value: &Value, hits: &mut usize) {
    if !value.is_null() && value.as_str() != Some(EXCLUDED) {
        *hits += 1;
    }
}

/// Cuts `value` (as `result_for_model` made it) to its first rows, documents, nodes or spans that
/// fit into `max_bytes` as JSON. Answers how many are left when any had to go.
pub fn cut_to_bytes(value: &mut Value, max_bytes: usize) -> Option<usize> {
    let bytes = |v: &Value| v.to_string().len() + 1;
    let total = bytes(value);
    if total <= max_bytes {
        return None;
    }
    let shape = value.get("shape").and_then(Value::as_str).unwrap_or_default().to_string();
    let list = |key: &str| value.get(key).and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
    // What each row holds, all its fields together; a node with the edges that need it, those to
    // an earlier node included.
    let mut sizes: Vec<usize> = Vec::new();
    let items = match shape.as_str() {
        "frame" => {
            for values in list("fields").iter().filter_map(|f| f.get("values").and_then(Value::as_array)) {
                sizes.resize(sizes.len().max(values.len()), 0);
                for (size, v) in sizes.iter_mut().zip(values) {
                    *size += bytes(v);
                }
            }
            "fields"
        }
        "graph" => {
            sizes = list("nodes").iter().map(bytes).collect();
            let ids = list("nodes").iter().enumerate();
            let place: std::collections::HashMap<&str, usize> =
                ids.filter_map(|(at, n)| Some((n.get("id")?.as_str()?, at))).collect();
            let end = |edge: &Value, key: &str| place.get(edge.get(key)?.as_str()?).copied();
            for edge in list("edges") {
                if let (Some(from), Some(to)) = (end(edge, "from"), end(edge, "to")) {
                    sizes[from.max(to)] += bytes(edge);
                }
            }
            "nodes"
        }
        "trace" => {
            sizes = list("spans").iter().map(bytes).collect();
            "spans"
        }
        _ => {
            sizes = list("documents").iter().map(bytes).collect();
            "documents"
        }
    };
    let mut used = total.saturating_sub(sizes.iter().sum());
    let mut kept = 0;
    for size in &sizes {
        used += size;
        if used > max_bytes {
            break;
        }
        kept += 1;
    }
    let mut left = BTreeSet::new();
    if let Some(all) = value.get_mut(items).and_then(Value::as_array_mut) {
        if shape == "frame" {
            for values in all.iter_mut().filter_map(|f| f.get_mut("values").and_then(Value::as_array_mut)) {
                values.truncate(kept);
            }
        } else {
            all.truncate(kept);
            left.extend(all.iter().filter_map(|n| n.get("id")?.as_str().map(String::from)));
        }
    }
    if let Some(edges) = value.get_mut("edges").and_then(Value::as_array_mut) {
        edges.retain(|e| {
            ["from", "to"].iter().all(|key| e.get(key).and_then(Value::as_str).is_some_and(|id| left.contains(id)))
        });
    }
    Some(kept)
}

/// A result as a chat stored it (`{shape, ...}` as `result_for_model` made it), checked again
/// with the rules as they are now.
#[derive(Clone, Debug, PartialEq)]
pub struct Restricted {
    /// `None` when the stored value has no shape this knows: nothing of it is shown.
    pub value: Option<Value>,
    /// Values replaced now that were not before.
    pub replaced: usize,
    /// Rows, documents or nodes left out now for a lower row limit.
    pub cut: bool,
}

impl Restricted {
    /// Whether the result shows less than when it was stored.
    pub fn changed(&self) -> bool {
        self.value.is_none() || self.replaced > 0 || self.cut
    }
}

/// A stored result under the rules as they are now: fields excluded since lose their values and
/// a row limit lowered since cuts it again, so tightening the rules reaches stored chats too.
/// Values replaced before stay replaced; nothing comes back that was not stored.
pub fn restrict_stored(policy: &DataPolicy, stored: &Value) -> Restricted {
    let mut value = stored.clone();
    let mut hits = 0;
    let mut cut = false;
    let max = policy.max_rows;
    let mut truncate = |items: &mut Vec<Value>| {
        if items.len() > max {
            items.truncate(max);
            cut = true;
        }
    };
    match stored.get("shape").and_then(Value::as_str) {
        Some("frame") => {
            for field in value.get_mut("fields").and_then(Value::as_array_mut).into_iter().flatten() {
                let name = field.get("name").and_then(Value::as_str).unwrap_or_default().to_string();
                let excluded = policy.excludes(&name);
                let Some(values) = field.get_mut("values").and_then(Value::as_array_mut) else { continue };
                truncate(values);
                for v in values.iter_mut() {
                    if excluded {
                        if !v.is_null() {
                            count_replaced(v, &mut hits);
                            *v = json!(EXCLUDED);
                        }
                    } else {
                        redact_value(policy, &name, v, &mut hits);
                    }
                }
            }
        }
        Some("documents") => {
            if let Some(documents) = value.get_mut("documents").and_then(Value::as_array_mut) {
                truncate(documents);
                for d in documents.iter_mut() {
                    redact_value(policy, "", d, &mut hits);
                }
            }
        }
        Some("graph") => {
            let mut kept = BTreeSet::new();
            if let Some(nodes) = value.get_mut("nodes").and_then(Value::as_array_mut) {
                truncate(nodes);
                for node in nodes.iter_mut() {
                    kept.insert(node.get("id").map(Value::to_string).unwrap_or_default());
                    let labels = string_list(node.get("labels"));
                    restrict_properties(policy, &labels, node.get_mut("properties"), &mut hits);
                }
            }
            if let Some(edges) = value.get_mut("edges").and_then(Value::as_array_mut) {
                edges.retain(|e| {
                    let end = |key: &str| e.get(key).map(Value::to_string).unwrap_or_default();
                    kept.contains(&end("from")) && kept.contains(&end("to"))
                });
                for edge in edges.iter_mut() {
                    let labels = string_list(edge.get("type").map(|t| json!([t])).as_ref());
                    restrict_properties(policy, &labels, edge.get_mut("properties"), &mut hits);
                }
            }
        }
        Some("trace") => {
            if let Some(spans) = value.get_mut("spans").and_then(Value::as_array_mut) {
                truncate(spans);
                for s in spans.iter_mut() {
                    redact_value(policy, "", s, &mut hits);
                }
            }
        }
        _ => return Restricted { value: None, replaced: 0, cut: false },
    }
    Restricted { value: Some(value), replaced: hits, cut }
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    value.and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect()
}

/// `redact_properties` on stored properties, in place.
fn restrict_properties(policy: &DataPolicy, labels: &[String], properties: Option<&mut Value>, hits: &mut usize) {
    let Some(Value::Object(map)) = properties else { return };
    let current: std::collections::BTreeMap<String, Value> = std::mem::take(map).into_iter().collect();
    *map = redact_properties(policy, labels, &current, hits);
}

/// Replaces excluded paths below `path` in place; array elements share their array's path.
fn redact_value(policy: &DataPolicy, path: &str, value: &mut Value, hits: &mut usize) {
    match value {
        Value::Object(map) => {
            for (key, child) in map.iter_mut() {
                let child_path = if path.is_empty() { key.clone() } else { format!("{path}.{key}") };
                if policy.excludes(&child_path) {
                    count_replaced(child, hits);
                    *child = json!(EXCLUDED);
                } else {
                    redact_value(policy, &child_path, child, hits);
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                redact_value(policy, path, item, hits);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::{DocumentSet, Edge, Field, FieldType, Frame, GraphSchema, GraphSet, Node, OrderedJson};

    fn policy(excluded: &[&str], max_rows: usize) -> DataPolicy {
        let access =
            DatasourceAccess { readable: true, excluded_fields: excluded.iter().map(|s| s.to_string()).collect() };
        DataPolicy::new(&access, max_rows)
    }

    #[test]
    fn a_result_is_cut_to_the_rows_that_fit_its_bytes() {
        let long = "x".repeat(100);
        let mut frame = json!({ "shape": "frame", "fields": [
            { "name": "a", "type": "string", "values": [long, long, long] },
            { "name": "b", "type": "number", "values": [1, 2, 3] },
        ] });
        let whole = frame.clone();
        assert_eq!(cut_to_bytes(&mut frame, 1000), None);
        assert_eq!(frame, whole);
        assert_eq!(cut_to_bytes(&mut frame, 350), Some(2));
        assert_eq!(frame["fields"][0]["values"], json!([long, long]));
        assert_eq!(frame["fields"][1]["values"], json!([1, 2]));
        assert!(frame.to_string().len() <= 350);

        let mut documents = json!({ "shape": "documents", "documents": [{ "a": 1 }, { "a": long }, { "a": 2 }] });
        assert_eq!(cut_to_bytes(&mut documents, 100), Some(1), "the first ones, not those that happen to fit");
        assert_eq!(documents["documents"], json!([{ "a": 1 }]));
        assert_eq!(cut_to_bytes(&mut documents, 10), Some(0));

        // An edge goes with the later of its two nodes.
        let edge = |from: &str, to: &str| json!({ "id": format!("{from}{to}"), "from": from, "to": to, "p": long });
        let mut graph = json!({ "shape": "graph", "nodes": [{ "id": "a" }, { "id": "b" }, { "id": "c" }],
                                "edges": [edge("b", "a"), edge("c", "a"), edge("b", "c")] });
        assert_eq!(cut_to_bytes(&mut graph, 300), Some(2));
        assert_eq!(graph["nodes"], json!([{ "id": "a" }, { "id": "b" }]));
        assert_eq!(graph["edges"], json!([edge("b", "a")]));
        assert!(graph.to_string().len() <= 300);

        let mut trace = json!({ "shape": "trace", "spans": [{ "spanId": long }, { "spanId": long }] });
        assert_eq!(cut_to_bytes(&mut trace, 200), Some(1));
        assert_eq!(trace["spans"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn matching_is_broad_on_purpose() {
        let p = policy(&["kunden.email", "IBAN", "adresse"], 10);
        assert!(p.excludes("email"), "a qualified entry excludes the bare column");
        assert!(p.excludes("kunden.email") && p.excludes("Kunden.Email"));
        assert!(p.excludes("iban") && p.excludes("konto.iban"), "a bare entry excludes nested paths");
        assert!(p.excludes("adresse"));
        assert!(!p.excludes("emails") && !p.excludes("xemail") && !p.excludes("name"));
        assert!(p.excludes("A.email") && p.excludes("B.Email"), "a joined frame's fields are covered");
        assert!(!p.excludes("A.emails"));
    }

    /// The schemas that list values, by the kind of their source: the fields to exclude, and the
    /// schema with the values gone.
    #[test]
    fn a_schema_loses_the_values_of_excluded_fields() {
        let labels = |labels: Value, values: Value| json!({ "kind": "labels", "labels": labels, "values": values });
        let hidden = json!([EXCLUDED]);
        let tempo = json!({ "resource.service.name": ["shop"], "name": ["GET /"] });
        let cases = [
            (
                "loki",
                "kunden.email",
                labels(json!(["app", "email"]), json!({ "app": ["shop"], "email": ["a@b", "c@d"] })),
                labels(json!(["app", "email"]), json!({ "app": ["shop"], "email": hidden })),
            ),
            (
                "tempo",
                "service",
                labels(json!(["name"]), tempo.clone()),
                labels(json!(["name"]), json!({ "resource.service.name": hidden, "name": ["GET /"] })),
            ),
            (
                "tempo",
                "operation",
                labels(json!(["name"]), tempo),
                labels(json!(["name"]), json!({ "resource.service.name": ["shop"], "name": hidden })),
            ),
            (
                "jaeger",
                "operation",
                labels(json!(["shop"]), json!({ "shop": ["GET /"] })),
                labels(json!(["shop"]), json!({ "shop": hidden })),
            ),
            (
                "jaeger",
                "service",
                labels(json!(["shop"]), json!({ "shop": ["GET /"] })),
                labels(hidden.clone(), json!({})),
            ),
            (
                "clickhouse",
                "email",
                json!({ "kind": "tables", "tables": [{ "name": "kunden", "columns": [
                    { "name": "email", "type": "Enum8('a@b' = 1)" }, { "name": "art", "type": "Enum8('neu' = 1)" },
                    { "name": "person", "type": "Tuple(email Enum8('a@b' = 1))" }] }] }),
                json!({ "kind": "tables", "tables": [{ "name": "kunden", "columns": [
                    { "name": "email", "type": EXCLUDED }, { "name": "art", "type": "Enum8('neu' = 1)" },
                    { "name": "person", "type": EXCLUDED }] }] }),
            ),
            (
                "zabbix",
                "key",
                json!({ "kind": "metrics", "metrics": ["system.cpu.idle"], "labels": [] }),
                json!({ "kind": "metrics", "metrics": hidden, "labels": [] }),
            ),
            (
                "tempo",
                "rootOperation",
                labels(json!(["name"]), json!({ "resource.service.name": ["shop"], "name": ["GET /"] })),
                labels(json!(["name"]), json!({ "resource.service.name": ["shop"], "name": hidden })),
            ),
            (
                "tempo",
                "rootService",
                labels(json!(["name"]), json!({ "resource.service.name": ["shop"], "name": ["GET /"] })),
                labels(json!(["name"]), json!({ "resource.service.name": hidden, "name": ["GET /"] })),
            ),
            (
                "jaeger",
                "rootOperation",
                labels(json!(["shop"]), json!({ "shop": ["GET /"] })),
                labels(json!(["shop"]), json!({ "shop": hidden })),
            ),
            (
                "jaeger",
                "rootService",
                labels(json!(["shop"]), json!({ "shop": ["GET /"] })),
                labels(hidden.clone(), json!({})),
            ),
            (
                "file",
                "besuche",
                json!({ "kind": "fields", "fields": [
                    { "path": "besuche" }, { "path": "besuche.a@b" }, { "path": "kunde.besuche[].a@b.am" },
                    { "path": "besucher.name" }] }),
                json!({ "kind": "fields", "fields": [{ "path": "besuche" }, { "path": "besucher.name" }] }),
            ),
            (
                "elasticsearch",
                "besuche",
                json!({ "kind": "indices", "indices": [{ "name": "shop", "columns": [
                    { "name": "besuche", "type": "object" }, { "name": "besuche.a@b", "type": "date" }] }] }),
                json!({ "kind": "indices", "indices": [{ "name": "shop", "columns": [
                    { "name": "besuche", "type": "object" }] }] }),
            ),
            (
                "couchbase",
                "besuche",
                json!({ "kind": "collections", "database": "shop", "collections": [{
                    "name": "kunden", "fields": [{ "path": "name" }, { "path": "besuche.a@b" }],
                    "indexes": [
                        { "name": "nach_name", "keys": [{ "field": "name" }] },
                        { "name": "nach_ana", "keys": [{ "field": "(`besuche`).`a@b`" }] },
                        { "name": "nach_art", "keys": [{ "field": "(`besuche` = \"a@b\")" }] }] }] }),
                json!({ "kind": "collections", "database": "shop", "collections": [{
                    "name": "kunden", "fields": [{ "path": "name" }],
                    "indexes": [{ "name": "nach_name", "keys": [{ "field": "name" }] }] }] }),
            ),
            (
                "prometheus",
                "__name__",
                json!({ "kind": "metrics", "metrics": ["up"], "labels": ["job"] }),
                json!({ "kind": "metrics", "metrics": hidden, "labels": ["job"] }),
            ),
            (
                "graphite",
                "name",
                json!({ "kind": "metrics", "metrics": ["a.b"], "labels": [] }),
                json!({ "kind": "metrics", "metrics": hidden, "labels": [] }),
            ),
            (
                "redis",
                "key",
                json!({ "kind": "keys", "keys": [{ "name": "kunde:ana", "type": "hash" }], "complete": true }),
                json!({ "kind": "keys", "keys": hidden, "complete": true }),
            ),
            (
                "jira",
                "project",
                json!({ "kind": "jira", "fields": [], "boards": [{ "id": 1 }], "projects": [{ "key": "SHOP" }] }),
                json!({ "kind": "jira", "fields": [], "boards": [{ "id": 1 }], "projects": hidden }),
            ),
            // A plugin writes its schema itself: members Kalzit does not know are left out.
            (
                "dev.example.rest",
                "email",
                json!({ "kind": "tables", "examples": ["a@b"], "tables": [{ "name": "kunden", "columns": [
                    { "name": "email", "type": "text", "values": ["a@b"] }] }] }),
                json!({ "kind": "tables", "tables": [{ "name": "kunden", "columns": [
                    { "name": "email", "type": "text" }] }] }),
            ),
            ("dev.example.rest", "email", json!({ "kind": "neu", "values": ["a@b"] }), Value::Null),
        ];
        for (kind, excluded, schema, expected) in cases {
            let mut unchanged = schema.clone();
            assert!(!redact_schema(&policy(&[], 10), kind, &mut unchanged));
            assert_eq!(unchanged, schema, "{kind}: unchanged without excluded fields");
            let mut now = schema;
            assert!(redact_schema(&policy(&[excluded], 10), kind, &mut now), "{kind}");
            assert_eq!(now, expected, "{kind}");
            assert!(!redact_schema(&policy(&[excluded], 10), kind, &mut now), "{kind}: once is enough");
        }
    }

    /// A built-in kind either has its entry in `LISTED` or stands here, as one whose schema holds
    /// names only (a column type that spells out values is covered for every kind).
    const NAMES_ONLY: &[&str] = &[
        "postgres",
        "mysql",
        "sqlite",
        "mssql",
        "clickhouse",
        "bigquery",
        "snowflake",
        "databricks",
        "influxdb",
        "elasticsearch",
        "file",
        "http_json",
        "mongodb",
        "neo4j",
        "memgraph",
        "tigergraph",
        "oracle",
        "clickhouse_native",
        "arangodb",
        "gremlin",
        "couchbase",
    ];

    /// A new kind needs a decision, and one whose schema has a form that lists values needs its
    /// entry: the source files say which forms a kind answers with.
    #[test]
    fn every_kind_says_which_values_its_schema_lists() {
        let listed = |kind: &str| LISTED.iter().any(|(k, _, _)| *k == kind);
        for kind in crate::datasources::registry::KindRegistry::built_in().all() {
            let kind = kind.kind();
            assert!(
                listed(kind) != NAMES_ONLY.contains(&kind),
                "{kind}: say in LISTED which fields' values its schema lists, or in NAMES_ONLY that it lists none"
            );
        }
        let mut files = vec![std::path::PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/src/datasources"))];
        let mut found = 0;
        while let Some(path) = files.pop() {
            if path.is_dir() {
                files.extend(std::fs::read_dir(&path).unwrap().map(|entry| entry.unwrap().path()));
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap_or_default().replace("\r\n", "\n");
            let source = source.split("\n#[cfg(test)]\nmod tests").next().unwrap_or_default();
            // `Labels`, `Metrics`, `Keys` and `Jira` are the forms that list values.
            let answers = |form: &str| source.contains(&format!("Ok(SourceSchema::{form} {{"));
            if !["Labels", "Metrics", "Keys", "Jira"].into_iter().any(answers) {
                continue;
            }
            found += 1;
            let kind = source.split("fn kind(&self) -> &'static str {").nth(1).and_then(|s| s.split('"').nth(1));
            let kind = kind.unwrap_or_else(|| panic!("{}: its kind as a literal", path.display()));
            assert!(listed(kind), "{kind}: its schema lists values, so it needs an entry in LISTED");
        }
        assert!(found >= 8, "only {found} files with such a schema: the search no longer finds them");
    }

    /// Schemas of Kalzit's own sources keep every member, whatever is excluded elsewhere.
    #[test]
    fn a_schema_without_excluded_values_stays_whole() {
        use crate::datasources::{QueryParam, Table, TableColumn, jira, mongodb, redis};
        use crate::shapes::{FieldSchema, GsqlSchema, TypeShare};
        let field = || FieldSchema {
            path: "adresse.ort".into(),
            coverage: 1.0,
            types: vec![TypeShare { name: "string".into(), share: 1.0 }],
        };
        let table = || Table {
            schema: Some("public".into()),
            name: "kunden".into(),
            columns: vec![TableColumn { name: "art".into(), data_type: "Enum8('neu' = 1)".into() }],
        };
        let collection = mongodb::CollectionSchema {
            name: "kunden".into(),
            collection_type: "collection",
            indexes: vec![mongodb::IndexSchema {
                name: "ort".into(),
                keys: vec![mongodb::IndexKey { field: "ort".into(), kind: json!(1) }],
                unique: true,
            }],
            fields: vec![field()],
            sampled: 3,
        };
        let schemas = [
            ("postgres", SourceSchema::Tables { tables: vec![table()] }),
            ("elasticsearch", SourceSchema::Indices { indices: vec![table()] }),
            ("prometheus", SourceSchema::Metrics { metrics: vec!["up".into()], labels: vec!["job".into()] }),
            (
                "loki",
                SourceSchema::Labels {
                    labels: vec!["app".into()],
                    values: [("app".to_string(), vec!["shop".to_string()])].into(),
                },
            ),
            ("file", SourceSchema::Fields { fields: vec![field()] }),
            ("mongodb", SourceSchema::Collections { database: "shop".into(), collections: vec![collection] }),
            (
                "tigergraph",
                SourceSchema::Graph {
                    labels: vec!["Person".into()],
                    edge_types: vec!["KNOWS".into()],
                    property_keys: vec!["name".into()],
                    queries: vec!["freunde".into()],
                    query_params: [("freunde".to_string(), vec![QueryParam { name: "p".into(), ty: "INT".into() }])]
                        .into(),
                    gsql: Some(Box::new(GsqlSchema::default())),
                },
            ),
            (
                "jira",
                SourceSchema::Jira {
                    fields: vec![],
                    boards: vec![jira::JiraBoard { id: 1, name: "Shop".into(), ty: "scrum".into() }],
                    projects: vec![jira::JiraProject { key: "SHOP".into(), name: "Shop".into() }],
                },
            ),
            (
                "redis",
                SourceSchema::Keys {
                    keys: vec![redis::KeyInfo { name: "kunde:1".into(), key_type: "hash".into() }],
                    complete: true,
                },
            ),
        ];
        for (kind, schema) in schemas {
            let whole = serde_json::to_value(&schema).unwrap();
            assert_eq!(schema_for_model(&policy(&["iban"], 10), kind, &schema), Some(whole), "{kind}");
        }
    }

    #[test]
    fn a_closed_source_gives_nothing() {
        let closed = DataPolicy::new(&DatasourceAccess::default(), 10);
        let schema = SourceSchema::Metrics { metrics: vec!["up".into()], labels: vec![] };
        assert_eq!(schema_for_model(&closed, "prometheus", &schema), None);
        assert!(schema_for_model(&policy(&[], 10), "prometheus", &schema).is_some());
        let frame = QueryResult::Frame { frame: Frame::new(vec![]).unwrap() };
        let e = result_for_model(&closed, &frame).unwrap_err();
        assert_eq!(e.reason.unwrap().code, "ai.datasource_not_readable");
    }

    #[test]
    fn frames_lose_excluded_values_and_extra_rows() {
        let field = |name: &str, values: Vec<Value>| Field {
            name: name.into(),
            field_type: FieldType::String,
            unit: None,
            values,
            labels: None,
        };
        let frame = Frame::new(vec![
            field("name", vec![json!("Ada"), json!("Bob"), json!("Cem")]),
            field("email", vec![json!("ada@example.de"), Value::Null, json!("cem@example.de")]),
        ])
        .unwrap();
        let out = result_for_model(&policy(&["kunden.email"], 2), &QueryResult::Frame { frame }).unwrap();
        assert_eq!((out.rows, out.truncated, out.excluded_values), (2, true, 1));
        assert_eq!(out.value["fields"][0]["values"], json!(["Ada", "Bob"]));
        assert_eq!(out.value["fields"][1]["values"], json!([EXCLUDED, null]));
        assert!(!out.value.to_string().contains("example.de"));
    }

    #[test]
    fn documents_lose_excluded_paths_inside_arrays_and_objects() {
        let doc = json!({ "name": "Ada", "konto": { "iban": "DE89", "bank": "X" },
                          "kontakte": [{ "email": "a@b.de" }, { "email": "c@d.de" }] });
        let documents = DocumentSet { documents: vec![OrderedJson::new(&doc).unwrap()], ..Default::default() };
        let out =
            result_for_model(&policy(&["iban", "kontakte.email"], 10), &QueryResult::Documents { documents }).unwrap();
        let d = &out.value["documents"][0];
        assert_eq!(d["konto"], json!({ "iban": EXCLUDED, "bank": "X" }));
        assert_eq!(d["kontakte"], json!([{ "email": EXCLUDED }, { "email": EXCLUDED }]));
        assert_eq!(out.excluded_values, 3);
    }

    #[test]
    fn graphs_keep_edges_between_kept_nodes_only() {
        let node = |id: &str, email: &str| Node {
            id: id.into(),
            labels: vec!["Person".into()],
            properties: [("email".to_string(), json!(email)), ("name".to_string(), json!(id))].into(),
        };
        let graph = GraphSet {
            nodes: vec![node("a", "a@x.de"), node("b", "b@x.de"), node("c", "c@x.de")],
            edges: vec![
                Edge {
                    id: "e1".into(),
                    edge_type: "KNOWS".into(),
                    from: "a".into(),
                    to: "b".into(),
                    properties: Default::default(),
                },
                Edge {
                    id: "e2".into(),
                    edge_type: "KNOWS".into(),
                    from: "b".into(),
                    to: "c".into(),
                    properties: Default::default(),
                },
            ],
            paths: None,
            schema: GraphSchema { labels: vec![], edge_types: vec![], property_keys: Default::default() },
            truncated: None,
            notices: None,
            suggested: None,
        };
        let out = result_for_model(&policy(&["Person.email"], 2), &QueryResult::Graph { graph }).unwrap();
        assert_eq!(out.value["nodes"].as_array().unwrap().len(), 2);
        assert_eq!(out.value["edges"].as_array().unwrap().len(), 1);
        assert_eq!(out.value["nodes"][0]["properties"]["email"], EXCLUDED);
        assert!(out.truncated);
    }

    #[test]
    fn queries_naming_an_excluded_field_are_found() {
        let p = policy(&["kunden.email", "IBAN"], 10);
        assert_eq!(p.excluded_named_in("SELECT name, Email AS kontakt FROM kunden").as_deref(), Some("kunden.email"));
        assert_eq!(p.excluded_named_in("select k.iban from k").as_deref(), Some("iban"));
        assert_eq!(p.excluded_named_in("SELECT emails, xemail, iban_count FROM k"), None);
        assert_eq!(policy(&[], 10).excluded_named_in("SELECT email"), None);
        // Another table's field passes while the entry's table is not named in the query.
        assert_eq!(p.excluded_named_in("SELECT users.email FROM users"), None);
        assert_eq!(p.excluded_named_in("SELECT u.email FROM users u JOIN orders o ON true"), None);
        // Once the table is named anywhere, every mention refuses: aliases, subqueries, CTEs.
        for aliased in [
            "SELECT k.email AS kontakt FROM kunden k",
            "SELECT k.email FROM kunden AS k",
            "SELECT x.email FROM (SELECT * FROM kunden) x",
            "WITH k AS (SELECT * FROM kunden) SELECT k.email AS kontakt FROM k",
            "SELECT u.email FROM kunden k JOIN users u ON true",
            "SELECT kunden.email FROM kunden",
        ] {
            assert_eq!(p.excluded_named_in(aliased).as_deref(), Some("kunden.email"), "{aliased}");
        }
        let generic = policy(&["id", "kunden.name"], 10);
        assert_eq!(generic.excluded_named_in("SELECT id, name FROM users"), None, "generic names stay usable");
        assert_eq!(generic.excluded_named_in("SELECT id, name FROM kunden").as_deref(), Some("kunden.name"));
        assert_eq!(generic.excluded_named_in("SELECT k.name FROM KUNDEN k").as_deref(), Some("kunden.name"));
    }

    #[test]
    fn options_from_excluded_fields_are_found() {
        let from = |value: &str, text: &str| -> ValuesFrom {
            serde_json::from_value(json!({ "from": "documents", "value": value, "text": text })).unwrap()
        };
        let p = policy(&["kunden.email", "adresse"], 10);
        assert_eq!(p.excluded_in_values_from(&from("email", "")).as_deref(), Some("email"));
        assert_eq!(p.excluded_in_values_from(&from("kontakte.0.email", "")).as_deref(), Some("kontakte.0.email"));
        assert_eq!(p.excluded_in_values_from(&from("name", "email")).as_deref(), Some("email"));
        assert_eq!(p.excluded_in_values_from(&from("adresse.ort", "")).as_deref(), Some("adresse.ort"));
        assert_eq!(p.excluded_in_values_from(&from("name", "")), None);

        let column = |name: &str, value: Value| Field {
            name: name.into(),
            field_type: FieldType::Json,
            unit: None,
            values: vec![value],
            labels: None,
        };
        let frame = |fields: Vec<Field>| QueryResult::Frame { frame: Frame::new(fields).unwrap() };
        let named = frame(vec![column("name", json!("Ana")), column("Email", json!("x"))]);
        assert_eq!(p.excluded_in_options(&named).as_deref(), Some("Email"));
        let inside = frame(vec![column("daten", json!({ "email": "x" }))]);
        assert_eq!(p.excluded_in_options(&inside).as_deref(), Some("daten"));
        let third = frame(vec![column("name", json!("Ana")), column("umsatz", json!(1)), column("email", json!("x"))]);
        assert_eq!(p.excluded_in_options(&third), None, "a third column gives no options");
    }

    #[test]
    fn names_match_across_case_and_unicode_forms() {
        let p = policy(&["Kunden.Straße"], 10);
        assert!(p.excludes("STRASSE") && p.excludes("strasse") && p.excludes("ｓｔｒａｓｓｅ"));
        assert!(!p.excludes("strassen"));
    }

    #[test]
    fn json_columns_lose_excluded_paths_inside() {
        let frame = Frame::new(vec![Field {
            name: "daten".into(),
            field_type: FieldType::Json,
            unit: None,
            values: vec![json!({ "iban": "DE89", "name": "Ada" }), json!([{ "iban": "DE12" }])],
            labels: None,
        }])
        .unwrap();
        let out = result_for_model(&policy(&["iban"], 10), &QueryResult::Frame { frame }).unwrap();
        assert_eq!(
            out.value["fields"][0]["values"],
            json!([{ "iban": EXCLUDED, "name": "Ada" }, [{ "iban": EXCLUDED }]])
        );
        assert_eq!(out.excluded_values, 2);
    }

    #[test]
    fn stored_results_follow_rules_tightened_since() {
        let field = |name: &str, values: Vec<Value>| Field {
            name: name.into(),
            field_type: FieldType::String,
            unit: None,
            values,
            labels: None,
        };
        let frame = Frame::new(vec![
            field("name", vec![json!("Ada"), json!("Bob"), json!("Cem")]),
            field("email", vec![json!("ada@example.de"), Value::Null, json!("cem@example.de")]),
        ])
        .unwrap();
        let stored = result_for_model(&policy(&[], 10), &QueryResult::Frame { frame }).unwrap().value;
        // The same rules: nothing changes.
        let same = restrict_stored(&policy(&[], 10), &stored);
        assert!(!same.changed() && same.value.as_ref() == Some(&stored), "{same:?}");
        // A field excluded since, and a lower row limit.
        let now = restrict_stored(&policy(&["kunden.email"], 2), &stored);
        assert!(now.changed() && now.cut);
        assert_eq!(now.replaced, 1);
        let value = now.value.unwrap();
        assert_eq!(value["fields"][1]["values"], json!([EXCLUDED, null]));
        assert_eq!(value["fields"][0]["values"], json!(["Ada", "Bob"]));
        // Stored after excluding: checking it again under the same rules changes nothing.
        assert!(!restrict_stored(&policy(&["kunden.email"], 2), &value).changed());

        let doc = json!({ "name": "Ada", "konto": { "iban": "DE89" } });
        let documents = DocumentSet { documents: vec![OrderedJson::new(&doc).unwrap()], ..Default::default() };
        let stored = result_for_model(&policy(&[], 10), &QueryResult::Documents { documents }).unwrap().value;
        let now = restrict_stored(&policy(&["iban"], 10), &stored);
        assert_eq!((now.replaced, now.cut), (1, false));
        assert_eq!(now.value.unwrap()["documents"][0]["konto"]["iban"], EXCLUDED);

        let graph = json!({ "shape": "graph",
            "nodes": [{ "id": "a", "labels": ["Person"], "properties": { "email": "a@x.de" } },
                      { "id": "b", "labels": ["Person"], "properties": { "email": "b@x.de" } }],
            "edges": [{ "id": "e", "type": "KNOWS", "from": "a", "to": "b", "properties": { "seit": 2020 } }] });
        let now = restrict_stored(&policy(&["Person.email", "KNOWS.seit"], 1), &graph);
        let value = now.value.clone().unwrap();
        assert_eq!(value["nodes"].as_array().unwrap().len(), 1);
        assert_eq!(value["nodes"][0]["properties"]["email"], EXCLUDED);
        assert_eq!(value["edges"], json!([]), "an edge to a node cut away goes too");
        assert!(now.cut && now.replaced == 1);
        assert!(restrict_stored(&policy(&[], 10), &json!({ "shape": "other" })).changed(), "unknown shapes go");
    }

    /// Spans are redacted as documents: an excluded attribute goes from the span, its events and
    /// its links, and a stored trace follows rules tightened since.
    #[test]
    fn spans_lose_excluded_attributes_everywhere() {
        let mut trace = crate::analysis::trace::fixture();
        trace.spans[0].attributes.insert("http.url".into(), json!("https://shop/?karte=4111"));
        trace.spans[3].events[0].attributes.insert("http.url".into(), json!("https://shop/?karte=4111"));
        let out = result_for_model(&policy(&["http.url"], 3), &QueryResult::Trace { trace: trace.clone() }).unwrap();
        assert_eq!(out.value["shape"], "trace");
        assert_eq!(out.value["spans"].as_array().unwrap().len(), 3);
        assert!(out.truncated && out.rows == 3);
        assert_eq!(out.value["spans"][0]["attributes"]["http.url"], EXCLUDED);
        assert_eq!(out.value["spans"][0]["service"], "frontend");
        assert_eq!(out.excluded_values, 1);
        let all = result_for_model(&policy(&[], 10), &QueryResult::Trace { trace }).unwrap().value;
        assert_eq!(all["spans"][3]["events"][0]["attributes"]["http.url"], "https://shop/?karte=4111");
        let now = restrict_stored(&policy(&["http.url"], 2), &all);
        assert!(now.cut);
        let value = now.value.unwrap();
        assert_eq!(value["spans"].as_array().unwrap().len(), 2);
        assert_eq!(value["spans"][0]["attributes"]["http.url"], EXCLUDED);
    }

    #[test]
    fn entries_are_checked() {
        let ok = clean_excluded(&[" kunden.email ".into(), "KUNDEN.EMAIL".into(), "iban".into()]).unwrap();
        assert_eq!(ok, ["kunden.email", "iban"]);
        for bad in ["", "a..b", ".a", "a\nb"] {
            assert!(clean_excluded(&[bad.to_string()]).is_err(), "{bad:?}");
        }
        assert!(clean_excluded(&vec!["x".to_string(); MAX_EXCLUDED + 1]).is_err());
    }
}
