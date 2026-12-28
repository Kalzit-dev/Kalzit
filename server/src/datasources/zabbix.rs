//! Zabbix, read through its JSON-RPC API: the history of items as time series, in the `frame`
//! shape. This is the light first step of the full Zabbix source of M11 (docs/PLAN.md), which adds
//! problems, events, hosts and maps on the same client (`rpc`).
//!
//! Read-only by construction: the client sends only the reading methods it allows
//! (`rpc::READ_METHODS`: `apiinfo.version`, `item.get`, `history.get`, `trend.get`) and refuses any
//! other name before a request leaves the server; the query form has no method field at all. Give
//! the API token a user role with read access only.

pub mod rpc;
pub mod trends;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use futures_util::{StreamExt as _, TryStreamExt as _};
use serde::Deserialize;
use serde_json::{Value, json};

use self::trends::{TrendValue, Values};
use super::frame::{Charge, Column, FrameBuilder};
use super::{
    Connection, DataSourcePlugin, Detail, FieldError, Health, Kind, SettingField, SettingType, SourceError,
    SourceQuery, SourceSchema,
};
use crate::shapes::{FieldType, NoticeSeverity, QueryResult, Shape};

const SETTINGS: &[SettingField] = &[
    SettingField::new("url", "datasources.settings.zabbixUrl", SettingType::String).target().required(),
    SettingField::new("apiToken", "datasources.settings.token", SettingType::String).secret(),
    SettingField::new("caCert", "datasources.settings.caCert", SettingType::Text).target(),
    super::tls::SKIP_VERIFY_FIELD,
];
/// Item lists and health answers are small; this keeps a misbehaving server from filling memory.
const MAX_SMALL_RESPONSE: usize = 16 * 1024 * 1024;
/// Items one query reads; more are cut off with a notice.
pub const MAX_ITEMS: usize = 100;
/// Item keys the schema lists for completion.
const MAX_SCHEMA_KEYS: usize = 10_000;
/// Integers above this lose digits in JavaScript.
const MAX_SAFE_INT: u64 = (1 << 53) - 1;
/// The highest history type (`4`, text); `5` (binary) is not read.
const MAX_HISTORY: u8 = 4;
/// Requests one query sends at the same time, for items without a value in the last day.
const PARALLEL: usize = 4;

pub fn kind() -> Kind {
    Kind { name: "Zabbix", hint_key: "datasources.kinds.zabbix.hint", settings: SETTINGS, plugin: Arc::new(Zabbix) }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settings {
    url: String,
    ca_cert: Option<String>,
    tls_skip_verify: Option<bool>,
}

/// `{"itemid": "23296"}` or `{"key": "system.cpu.load[all,avg1]", "host": "web-01"}`, with an
/// optional history type (`0` float, `1` character, `2` log, `3` unsigned, `4` text; default: the
/// item's own) and `latest` for only the newest value of each item. `values` chooses between raw
/// values and trends, `trend` which value of the hour a trend gives.
#[derive(Deserialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ZabbixQuery {
    #[serde(default)]
    pub itemid: Option<String>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub host: Option<String>,
    #[serde(default)]
    pub history: Option<u8>,
    #[serde(default)]
    pub latest: bool,
    #[serde(default)]
    pub values: Values,
    #[serde(default)]
    pub trend: TrendValue,
}

/// A query with its variables replaced: which items, and how to read them.
#[derive(Debug, PartialEq)]
pub struct Prepared {
    pub items: ItemFilter,
    pub host: Option<String>,
    pub history: Option<u8>,
    pub latest: bool,
    pub values: Values,
    pub trend: TrendValue,
}

#[derive(Debug, PartialEq)]
pub enum ItemFilter {
    Ids(Vec<String>),
    Keys(Vec<String>),
}

pub struct Zabbix;

async fn client(conn: &Connection) -> Result<Arc<rpc::Client>, SourceError> {
    conn.shared(|| async {
        let s: Settings = conn.settings_as()?;
        rpc::Client::open(conn, &s.url, s.ca_cert, s.tls_skip_verify == Some(true))
    })
    .await
}

#[async_trait::async_trait]
impl DataSourcePlugin for Zabbix {
    fn kind(&self) -> &'static str {
        "zabbix"
    }

    fn shapes(&self) -> &'static [Shape] {
        &[Shape::Frame]
    }

    fn check_settings(&self, settings: &Value) -> Result<(), FieldError> {
        let s = Settings::deserialize(settings)
            .map_err(|e| FieldError::new("settings", "settings.invalid", e.to_string()).with("detail", e))?;
        rpc::endpoint(&s.url).map_err(|d| FieldError { field: "url", detail: d.with("field", "url") })?;
        super::check_pem("caCert", s.ca_cert.as_deref())?;
        Ok(())
    }

    /// The version (`apiinfo.version`, without the token), then one item read with the token, so
    /// a refused token fails the test.
    async fn health(&self, conn: &Connection) -> Health {
        let check = async {
            let c = client(conn).await?;
            let version = c.call("apiinfo.version", json!([]), MAX_SMALL_RESPONSE, None).await?;
            let version = version.as_str().ok_or_else(rpc::not_zabbix)?.to_string();
            c.call("item.get", json!({ "output": ["itemid"], "limit": 1 }), MAX_SMALL_RESPONSE, None).await?;
            Ok::<_, SourceError>(version)
        };
        match check.await {
            Ok(version) => Health::connected("Zabbix", &version, false),
            Err(e) => Health::failed(&e),
        }
    }

    /// The item keys the token may read, for completion.
    async fn schema(&self, conn: &Connection) -> Result<SourceSchema, SourceError> {
        let c = client(conn).await?;
        let items = c
            .call("item.get", json!({ "output": ["key_"], "limit": MAX_SCHEMA_KEYS }), MAX_SMALL_RESPONSE, None)
            .await?;
        let keys: BTreeSet<String> =
            items.as_array().into_iter().flatten().filter_map(|i| i["key_"].as_str().map(String::from)).collect();
        Ok(SourceSchema::Metrics { metrics: keys.into_iter().collect(), labels: Vec::new() })
    }

    async fn query(&self, conn: &Connection, req: SourceQuery) -> Result<QueryResult, SourceError> {
        let q: ZabbixQuery = req.parse()?;
        let mut prepared = prepare(&q, &req)?;
        // An alert rule measures averages only when its query says so.
        if prepared.values == Values::Auto && super::is_alert_rule() {
            prepared.values = Values::History;
        }
        let c = client(conn).await?;
        let timeout = req.limits.timeout;
        match tokio::time::timeout(timeout, run(&c, &prepared, &req)).await {
            Ok(result) => result,
            Err(_) => Err(SourceError::Timeout(timeout.as_secs())),
        }
    }
}

/// Checks the query and puts the variables in.
pub fn prepare(q: &ZabbixQuery, req: &SourceQuery) -> Result<Prepared, SourceError> {
    let filled = |text: &Option<String>| -> Result<Vec<String>, SourceError> {
        match text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            Some(t) => expand(t, req),
            None => Ok(Vec::new()),
        }
    };
    let ids = filled(&q.itemid)?;
    let keys = filled(&q.key)?;
    let items = match (ids.is_empty(), keys.is_empty()) {
        (false, true) => {
            if let Some(bad) = ids.iter().find(|id| id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit())) {
                return Err(SourceError::rejected(
                    "zabbix.itemid_invalid",
                    format!("an item ID is a number, not {bad}"),
                )
                .with("value", bad));
            }
            ItemFilter::Ids(ids)
        }
        (true, false) => ItemFilter::Keys(keys),
        (true, true) => {
            return Err(SourceError::rejected("zabbix.no_item", "enter an item key or an item ID"));
        }
        (false, false) => {
            return Err(SourceError::rejected("zabbix.item_ambiguous", "enter an item key or an item ID, not both"));
        }
    };
    let hosts = filled(&q.host)?;
    if hosts.len() > 1 {
        return Err(SourceError::rejected("zabbix.host_list", "the host takes one name, not a list"));
    }
    if let Some(h) = q.history.filter(|h| *h > MAX_HISTORY) {
        return Err(SourceError::rejected(
            "zabbix.history_invalid",
            format!("the history type is 0 to {MAX_HISTORY}, not {h}"),
        )
        .with("value", h));
    }
    Ok(Prepared {
        items,
        host: hosts.into_iter().next(),
        history: q.history,
        latest: q.latest,
        values: q.values,
        trend: q.trend,
    })
}

/// The text with `$name` and `${name}` replaced by the variable's value. A field that is one
/// variable alone may take a list (several items); inside other text a variable takes one value.
fn expand(text: &str, req: &SourceQuery) -> Result<Vec<String>, SourceError> {
    let whole = text
        .strip_prefix("${")
        .and_then(|t| t.strip_suffix('}'))
        .or_else(|| text.strip_prefix('$'))
        .filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'));
    if let Some(name) = whole {
        return Ok(values(name, req)?.into_iter().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).collect());
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('$') {
        out.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let (name, used) = match after.strip_prefix('{') {
            Some(inner) => match inner.find('}') {
                Some(close) => (&inner[..close], close + 2),
                None => ("", 0),
            },
            None => {
                let len = after.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(after.len());
                (&after[..len], len)
            }
        };
        // `$` that starts no name stays as written (item keys may hold one, as in `vfs.fs.size[$1]`).
        if name.is_empty() || name.starts_with(|c: char| c.is_ascii_digit()) {
            out.push('$');
            rest = after;
            continue;
        }
        let mut v = values(name, req)?;
        if v.len() != 1 {
            return Err(SourceError::rejected(
                "zabbix.variable_list",
                format!("variable {name} holds a list; inside other text it may hold only one value"),
            )
            .with("name", name));
        }
        out.push_str(&v.remove(0));
        rest = &after[used..];
    }
    out.push_str(rest);
    Ok(vec![out])
}

fn values(name: &str, req: &SourceQuery) -> Result<Vec<String>, SourceError> {
    let value = req.variables.get(name).ok_or_else(|| {
        SourceError::rejected("zabbix.variable_missing", format!("variable {name} has no value")).with("name", name)
    })?;
    let one = |v: &Value| match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    };
    let list = match value {
        Value::Array(items) => items.iter().map(one).collect::<Option<Vec<_>>>(),
        other => one(other).map(|v| vec![v]),
    };
    list.ok_or_else(|| {
        SourceError::rejected(
            "zabbix.variable_type",
            format!("variable {name} must be text, a number or a list of them"),
        )
        .with("name", name)
    })
}

/// An item as `item.get` answers it.
#[derive(Deserialize, Debug, Clone)]
pub struct Item {
    pub itemid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, rename = "key_")]
    pub key: String,
    #[serde(default)]
    pub value_type: String,
    #[serde(default)]
    pub units: String,
    #[serde(default)]
    pub hosts: Vec<ItemHost>,
    /// How often it is read, and how long its raw values and trends are kept; may hold macros.
    #[serde(default)]
    pub delay: Value,
    #[serde(default)]
    pub history: Value,
    #[serde(default)]
    pub trends: Value,
    /// The newest value of the last day (Zabbix's "Max history display period"); `lastclock` is
    /// `0` when it has none.
    #[serde(default)]
    pub lastvalue: Value,
    #[serde(default)]
    pub lastclock: Value,
    #[serde(default)]
    pub lastns: Value,
}

impl Item {
    /// The newest value as a history row, when Zabbix named one.
    fn last(&self) -> Option<Value> {
        let row = json!({ "itemid": self.itemid, "clock": self.lastclock, "ns": self.lastns, "value": self.lastvalue });
        (!self.lastvalue.is_null() && time_of(&row).is_some_and(|t| t > 0)).then_some(row)
    }
}

#[derive(Deserialize, Debug, Clone)]
pub struct ItemHost {
    #[serde(default)]
    pub host: String,
}

/// The `item.get` parameters of a query.
pub fn item_params(p: &Prepared) -> Value {
    let mut output = vec!["itemid", "name", "key_", "value_type", "units"];
    if p.latest {
        output.extend(["lastvalue", "lastclock", "lastns"]);
    } else if p.values != Values::History {
        output.extend(["delay", "history", "trends"]);
    }
    let mut params = json!({
        "output": output,
        "selectHosts": ["host"],
        "webitems": true,
        "sortfield": "name",
        "limit": MAX_ITEMS + 1,
    });
    match &p.items {
        ItemFilter::Ids(ids) => params["itemids"] = json!(ids),
        ItemFilter::Keys(keys) => params["filter"] = json!({ "key_": keys }),
    }
    if let Some(host) = &p.host {
        params["host"] = json!(host);
    }
    params
}

/// The query's range in Unix seconds, both ends included.
fn range(req: &SourceQuery) -> (i64, i64) {
    (req.range.from.div_euclid(1000), (req.range.to + 999).div_euclid(1000))
}

/// The `history.get` parameters for items of one history type: newest first, so a cut leaves out
/// the oldest values.
pub fn history_params(history: u8, itemids: &[&str], req: &SourceQuery, latest: bool) -> Value {
    if latest {
        return json!({
            "output": "extend",
            "history": history,
            "itemids": itemids,
            "sortfield": "clock",
            "sortorder": "DESC",
            "limit": 1,
        });
    }
    let (from, till) = range(req);
    json!({
        "output": "extend",
        "history": history,
        "itemids": itemids,
        "time_from": from,
        "time_till": till,
        "sortfield": "clock",
        "sortorder": "DESC",
        // One more than the frame takes, so a cut is noticed.
        "limit": req.limits.max_rows + 1,
    })
}

/// The items a query reads, by history type.
type ByType<'a> = BTreeMap<u8, Vec<&'a str>>;

/// The requests of one query: what was sent, and the memory its answers hold.
struct Reader<'a> {
    client: &'a rpc::Client,
    req: &'a SourceQuery,
    executed: Vec<String>,
    charges: Vec<Charge>,
}

impl Reader<'_> {
    async fn call(&mut self, method: &str, params: Value) -> Result<Value, SourceError> {
        self.executed.push(format!("{method} {params}"));
        let mut charge = self.req.limits.budget.charge();
        let max = self.req.limits.budget.remaining();
        let answer = self.client.call(method, params, max, Some(&mut charge)).await?;
        self.charges.push(charge);
        Ok(answer)
    }

    async fn rows(&mut self, method: &str, params: Value) -> Result<Vec<Value>, SourceError> {
        match self.call(method, params).await? {
            Value::Array(list) => Ok(list),
            _ => Err(rpc::not_zabbix()),
        }
    }

    /// The raw values of the range, and whether the row limit cut them.
    async fn history(&mut self, ids: &ByType<'_>) -> Result<(Vec<Value>, bool), SourceError> {
        let (mut rows, mut cut) = (Vec::new(), false);
        for (history, ids) in ids {
            let list = self.rows("history.get", history_params(*history, ids, self.req, false)).await?;
            cut |= list.len() > self.req.limits.max_rows;
            rows.extend(list);
        }
        Ok((rows, cut))
    }

    /// How many raw values the range holds, counted by Zabbix.
    async fn count(&mut self, ids: &ByType<'_>) -> Result<usize, SourceError> {
        let (from, till) = range(self.req);
        let mut sum = 0usize;
        for (history, ids) in ids {
            let params = json!({ "countOutput": true, "history": history, "itemids": ids,
                "time_from": from, "time_till": till });
            let answer = self.call("history.get", params).await?;
            let n = answer.as_str().and_then(|t| t.parse().ok()).or_else(|| answer.as_u64());
            sum = sum.saturating_add(n.ok_or_else(rpc::not_zabbix)? as usize);
        }
        Ok(sum)
    }

    /// The trends of the range as history rows, at most the newest `hours`, and whether older
    /// ones were left out. An hour that is not over has none, also where Zabbix already wrote
    /// what it has of it.
    async fn trends(
        &mut self,
        ids: &[&str],
        value: TrendValue,
        hours: usize,
        now: i64,
    ) -> Result<(Vec<Value>, bool), SourceError> {
        let (from, till) = range(self.req);
        let (first, last) = trends::full_hours(from, till, now);
        let start = first.max(last - (hours.max(1) as i64 - 1) * trends::HOUR);
        if start > last {
            return Ok((Vec::new(), false));
        }
        let mut rows = self.rows("trend.get", trends::params(ids, value, start, last)).await?;
        for row in rows.iter_mut().filter(|r| r.is_object()) {
            let v = row[value.property()].take();
            row["value"] = v;
        }
        Ok((rows, start > first))
    }

    /// The newest value of each item, whatever its age: from the item list, and for items
    /// without a value in the last day one request each.
    async fn latest(&mut self, items: &[Item], by_type: &ByType<'_>) -> Result<Vec<Value>, SourceError> {
        let mut rows = Vec::new();
        let mut rest = Vec::new();
        for (history, ids) in by_type {
            for item in items.iter().filter(|i| ids.contains(&i.itemid.as_str())) {
                // The item list answers from the item's own history type.
                match item.last().filter(|_| item.value_type.parse() == Ok(*history)) {
                    Some(row) => rows.push(row),
                    None => rest.push(history_params(*history, &[&item.itemid], self.req, true)),
                }
            }
        }
        self.executed.extend(rest.iter().map(|params| format!("history.get {params}")));
        let (client, budget) = (self.client, &self.req.limits.budget);
        let mut answers = futures_util::stream::iter(rest.into_iter().map(|params| async move {
            let mut charge = budget.charge();
            let answer = client.call("history.get", params, budget.remaining(), Some(&mut charge)).await?;
            Ok::<_, SourceError>((answer, charge))
        }))
        .buffered(PARALLEL);
        while let Some((answer, charge)) = answers.try_next().await? {
            self.charges.push(charge);
            match answer {
                Value::Array(list) => rows.extend(list),
                _ => return Err(rpc::not_zabbix()),
            }
        }
        Ok(rows)
    }
}

/// The items of `by_type` that `keep` names.
fn only<'a>(by_type: &ByType<'a>, keep: impl Fn(&str) -> bool) -> ByType<'a> {
    by_type
        .iter()
        .map(|(t, ids)| (*t, ids.iter().copied().filter(|id| keep(id)).collect::<Vec<_>>()))
        .filter(|(_, ids)| !ids.is_empty())
        .collect()
}

/// What a range read.
#[derive(Default)]
struct Read {
    rows: Vec<Value>,
    /// Older values were left out.
    cut: bool,
    /// The items whose values are trends.
    trended: BTreeSet<String>,
    notices: Vec<(NoticeSeverity, Detail)>,
}

/// Reads the values of the range: raw, or trends for the items and reasons `Values` names. An
/// item is read one way or the other, never both.
async fn read_range(
    r: &mut Reader<'_>,
    items: &[Item],
    by_type: &ByType<'_>,
    p: &Prepared,
) -> Result<Read, SourceError> {
    let max_rows = r.req.limits.max_rows;
    let total: usize = by_type.values().map(Vec::len).sum();
    let hours = max_rows / total.max(1);
    let (from, till) = range(r.req);
    let now = chrono::Utc::now().timestamp();
    let by_id: BTreeMap<&str, &Item> = items.iter().map(|i| (i.itemid.as_str(), i)).collect();
    let able: BTreeSet<&str> =
        by_type.iter().flat_map(|(t, ids)| ids.iter().copied().filter(|id| trends::available(by_id[id], *t))).collect();
    let mut out = Read::default();
    let auto = p.values == Values::Auto;
    let gone: BTreeSet<&str> = match p.values {
        Values::History => BTreeSet::new(),
        Values::Trends => able.clone(),
        Values::Auto => able.iter().copied().filter(|id| trends::raw_is_gone(by_id[id], from, till, now)).collect(),
    };
    let mut trended: Vec<&str> = gone.iter().copied().collect();
    // Too many raw values for the row limit: asked of Zabbix only where the intervals say so.
    let mut full = false;
    let may_switch = auto && trends::long_enough(from, till);
    if may_switch && able.len() > gone.len() {
        let raw = only(by_type, |id| !gone.contains(id));
        let expected = trends::expected_rows(raw.values().flatten().map(|id| by_id[id]), from, till, now);
        if expected > max_rows as i64 && r.count(&raw).await? > max_rows {
            full = true;
            trended = able.iter().copied().collect();
        }
    }
    let mut refused = false;
    loop {
        let mut rows = Vec::new();
        let mut cut = false;
        if !trended.is_empty() {
            match r.trends(&trended, p.trend, hours, now).await {
                Ok((list, short)) => {
                    // An item without a trend yet (new, or its first hour) keeps its raw values.
                    if auto {
                        let found: BTreeSet<&str> = list.iter().filter_map(|row| row["itemid"].as_str()).collect();
                        trended.retain(|id| found.contains(id));
                    }
                    cut = short && !trended.is_empty();
                    rows = list;
                }
                // A token whose role leaves out `trend.get` still reads raw values.
                Err(SourceError::Failed(d)) if auto && d.reason == "zabbix.error" => {
                    refused = true;
                    trended.clear();
                    out.notices.push((
                        NoticeSeverity::Warning,
                        Detail::new(
                            "zabbix.trends_refused",
                            "Zabbix did not give the hourly trends; raw values are shown as far as they go",
                        )
                        .with("detail", d.params.get("detail").cloned().unwrap_or_default()),
                    ));
                }
                Err(e) => return Err(e),
            }
        }
        let raw = only(by_type, |id| !trended.contains(&id));
        let (list, short) = r.history(&raw).await?;
        rows.extend(list);
        cut |= short;
        // Only the values themselves show whether they fit when the intervals did not say so.
        if may_switch && !full && !refused && trended.len() < able.len() && (short || cells(&rows, total) > max_rows) {
            full = true;
            trended = able.iter().copied().collect();
            r.charges.clear();
            continue;
        }
        out.rows = rows;
        out.cut = cut;
        break;
    }
    if !trended.is_empty() {
        let n = trended.len();
        let (reason, what) = match p.trend {
            TrendValue::Avg => ("values.hourly_avg", "averages"),
            TrendValue::Min => ("values.hourly_min", "minimums"),
            TrendValue::Max => ("values.hourly_max", "maximums"),
        };
        // Said on the panel too, also on public pages: it names no source.
        let message = format!("hourly {what}, not raw values, for the full hours of the range");
        let severity = if auto { NoticeSeverity::Warning } else { NoticeSeverity::Info };
        out.notices.push((severity, Detail::new(reason, message)));
        out.notices.push((
            NoticeSeverity::Info,
            Detail::new("zabbix.trends_items", format!("{n} of {total} items are read from Zabbix's trends"))
                .with("items", n)
                .with("total", total),
        ));
        if auto {
            out.notices.push((
                NoticeSeverity::Info,
                if full {
                    Detail::new("zabbix.trends_rows", format!("the raw values are more than {max_rows} (row limit)"))
                        .with("rows", max_rows)
                } else {
                    Detail::new("zabbix.trends_age", "Zabbix no longer keeps the raw values of the whole range")
                },
            ));
        }
    }
    if p.values == Values::Trends && able.len() < total {
        let without: Vec<&str> = by_type.values().flatten().copied().filter(|id| !able.contains(id)).collect();
        out.notices.push((
            NoticeSeverity::Info,
            Detail::new("zabbix.no_trends", "items without trends show their raw values")
                .with("items", without.join(", ")),
        ));
    }
    out.trended = trended.into_iter().map(String::from).collect();
    Ok(out)
}

/// The cells a frame of these rows would have: its times by its items, as the row limit counts.
fn cells(rows: &[Value], items: usize) -> usize {
    rows.iter().filter_map(time_of).collect::<BTreeSet<_>>().len() * items
}

async fn run(c: &rpc::Client, p: &Prepared, req: &SourceQuery) -> Result<QueryResult, SourceError> {
    let mut reader = Reader { client: c, req, executed: Vec::new(), charges: Vec::new() };
    let item_params = item_params(p);
    let found = if p.latest {
        // With their newest values, which may be long texts.
        reader.call("item.get", item_params).await?
    } else {
        reader.executed.push(format!("item.get {item_params}"));
        c.call("item.get", item_params, MAX_SMALL_RESPONSE, None).await?
    };
    let mut items: Vec<Item> = serde_json::from_value(found).map_err(|_| rpc::not_zabbix())?;
    let capped = items.len() > MAX_ITEMS;
    items.truncate(MAX_ITEMS);
    let mut skipped = Vec::new();
    let mut by_type: ByType<'_> = BTreeMap::new();
    for item in &items {
        match p.history.or_else(|| item.value_type.parse().ok().filter(|t| *t <= MAX_HISTORY)) {
            Some(t) => by_type.entry(t).or_default().push(&item.itemid),
            None => skipped.push(item.itemid.clone()),
        }
    }
    let read = if p.latest {
        Read { rows: reader.latest(&items, &by_type).await?, ..Read::default() }
    } else {
        read_range(&mut reader, &items, &by_type, p).await?
    };
    let trend = (p.trend, &read.trended);
    let mut frame = to_frame(&items, &by_type, read.rows, read.cut, trend, req);
    frame.executed_query(reader.executed.join("\n"));
    for (severity, detail) in read.notices {
        frame.notice(severity, detail);
    }
    if items.is_empty() {
        frame.notice(NoticeSeverity::Info, Detail::new("zabbix.no_items", "no item matched the query"));
    }
    if capped {
        frame.notice(
            NoticeSeverity::Warning,
            Detail::new("zabbix.items_capped", format!("only the first {MAX_ITEMS} items are read"))
                .with("items", MAX_ITEMS),
        );
    }
    if !skipped.is_empty() {
        frame.notice(
            NoticeSeverity::Info,
            Detail::new("zabbix.binary_skipped", "items of the binary type are not read")
                .with("items", skipped.join(", ")),
        );
    }
    drop(reader);
    Ok(QueryResult::Frame { frame: frame.finish() })
}

/// Unix milliseconds of a history row: `clock` seconds plus `ns`.
fn time_of(row: &Value) -> Option<i64> {
    let text = |v: &Value| v.as_str().map(String::from).or_else(|| v.as_i64().map(|n| n.to_string()));
    let clock: i64 = text(&row["clock"])?.parse().ok()?;
    let ns: i64 = text(&row["ns"]).and_then(|n| n.parse().ok()).unwrap_or(0);
    clock.checked_mul(1000)?.checked_add(ns / 1_000_000)
}

/// The history as one wide frame: a time field and one value field per item, named by the item,
/// with host, key and item ID as labels and the unit when the item has one. Numbers (`0`, `3`) are
/// numbers, unsigned integers beyond 2^53 make the field `int64` text and beyond 2^63 - 1 plain
/// `string` text (an int64 field cannot hold them); the other types are text.
/// Items read as trends carry the label `trend` (`avg`, `min` or `max`).
/// The row limit counts points: rows times items; the newest rows stay. `cut` says that older
/// values were left out before.
fn to_frame(
    items: &[Item],
    by_type: &ByType<'_>,
    rows: Vec<Value>,
    cut: bool,
    (trend, trended): (TrendValue, &BTreeSet<String>),
    req: &SourceQuery,
) -> FrameBuilder {
    let type_of: BTreeMap<&str, u8> = by_type.iter().flat_map(|(t, ids)| ids.iter().map(move |id| (*id, *t))).collect();
    let read: Vec<&Item> = items.iter().filter(|i| type_of.contains_key(i.itemid.as_str())).collect();
    let mut points: Vec<BTreeMap<i64, Value>> = vec![BTreeMap::new(); read.len()];
    let at: BTreeMap<&str, usize> = read.iter().enumerate().map(|(n, i)| (i.itemid.as_str(), n)).collect();
    // 0: numbers, 1: int64 text, 2: string text; the largest value of the field decides.
    let mut wide = vec![0u8; read.len()];
    let mut times = BTreeSet::new();
    for row in rows {
        let Some(id) = row["itemid"].as_str() else { continue };
        let (Some(&n), Some(t)) = (at.get(id), time_of(&row)) else { continue };
        let raw = row["value"].as_str().map(String::from).unwrap_or_else(|| row["value"].to_string());
        let value = match type_of[id] {
            0 => raw.trim().parse::<f64>().map_or(Value::Null, super::graph::float_value),
            3 => match raw.trim().parse::<u64>() {
                Ok(u) => {
                    let need = if i64::try_from(u).is_err() { 2 } else { u8::from(u > MAX_SAFE_INT) };
                    wide[n] = wide[n].max(need);
                    json!(u)
                }
                Err(_) => Value::Null,
            },
            _ => Value::String(raw),
        };
        times.insert(t);
        points[n].insert(t, value);
    }
    let mut columns = vec![Column::new("time", Some(FieldType::Time))];
    for (n, item) in read.iter().enumerate() {
        let field_type = match type_of[item.itemid.as_str()] {
            0 => FieldType::Number,
            3 if wide[n] == 2 => FieldType::String,
            3 if wide[n] == 1 => FieldType::Int64,
            3 => FieldType::Number,
            _ => FieldType::String,
        };
        let name = if item.name.is_empty() { item.key.clone() } else { item.name.clone() };
        let mut column = Column::new(name, Some(field_type));
        let mut labels = BTreeMap::new();
        if let Some(h) = item.hosts.first().filter(|h| !h.host.is_empty()) {
            labels.insert("host".to_string(), h.host.clone());
        }
        labels.insert("key".to_string(), item.key.clone());
        labels.insert("itemid".to_string(), item.itemid.clone());
        if !item.units.is_empty() {
            labels.insert("unit".to_string(), item.units.clone());
        }
        if trended.contains(&item.itemid) {
            labels.insert("trend".to_string(), trend.name().to_string());
        }
        column.labels = Some(labels);
        columns.push(column);
        if wide[n] > 0 {
            for v in points[n].values_mut() {
                if let Value::Number(num) = v {
                    *v = Value::String(num.to_string());
                }
            }
        }
    }
    let max_rows = (req.limits.max_rows / read.len().max(1)).max(1);
    let mut frame = FrameBuilder::new(columns, max_rows, req.limits.budget.clone());
    let over = times.len().saturating_sub(max_rows);
    let shown = times.len() - over;
    for t in times.into_iter().skip(over) {
        let mut row = vec![json!(t)];
        row.extend(points.iter().map(|p| p.get(&t).cloned().unwrap_or(Value::Null)));
        if !frame.push_row(row) {
            break;
        }
    }
    if cut || over > 0 {
        frame.mark_truncated(
            Detail::new("zabbix.newest_rows", format!("only the newest {shown} rows are shown (row limit)"))
                .with("rows", shown),
        );
    }
    frame
}

#[cfg(test)]
pub mod fake;
#[cfg(test)]
mod range_tests;
#[cfg(test)]
mod tests;
