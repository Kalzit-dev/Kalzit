//! A Zabbix for tests: items that collect a value every so often, raw values kept as long as the
//! item says, trends for the hours that are over. It answers `item.get`, `history.get` and
//! `trend.get` over HTTP as Zabbix 7.0 documents them (read 2026-12-27): `item.get` names the
//! newest value of the last day only, `history.get` sorts, limits and counts, `trend.get` answers
//! in no promised order. A real server is not behind it: what Zabbix does beyond its
//! documentation is not shown by these tests.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use serde_json::{Value, json};

pub const HOUR: i64 = 3_600;
pub const DAY: i64 = 24 * HOUR;

/// One item and what it collected: a value at `first`, then one `every` seconds until `last`.
#[derive(Clone, Debug)]
pub struct FakeItem {
    pub id: u64,
    pub value_type: u8,
    pub delay: String,
    pub history: String,
    pub trends: String,
    pub first: i64,
    pub every: i64,
    pub last: i64,
}

impl FakeItem {
    /// A float item that collected a value every `every` seconds from `first` to `last`, with
    /// Zabbix's own defaults: raw values for 31 days, trends for 365.
    pub fn new(id: u64, first: i64, every: i64, last: i64) -> Self {
        Self {
            id,
            value_type: 0,
            delay: every.to_string(),
            history: "31d".into(),
            trends: "365d".into(),
            first,
            every,
            last,
        }
    }

    /// The same as a text item, which has no trends.
    pub fn text(mut self) -> Self {
        self.value_type = 4;
        self.trends = "0".into();
        self
    }

    /// The value of the moment `clock`: 0 to 9 in turn.
    pub fn number(&self, clock: i64) -> f64 {
        ((clock - self.first) / self.every).rem_euclid(10) as f64
    }

    pub fn value(&self, clock: i64) -> String {
        if self.value_type == 4 { format!("text {}", self.number(clock)) } else { self.number(clock).to_string() }
    }

    fn at(&self, clock: i64) -> bool {
        clock >= self.first && clock <= self.last && (clock - self.first) % self.every == 0
    }

    /// The moments with a value in `from..=till`, oldest first.
    pub fn clocks(&self, from: i64, till: i64) -> Vec<i64> {
        let steps = (from - self.first).max(0);
        let start = self.first + (steps + self.every - 1) / self.every * self.every;
        let end = till.min(self.last);
        if start > end { Vec::new() } else { (start..=end).step_by(self.every as usize).collect() }
    }

    /// The oldest moment whose raw value is still kept.
    fn kept_from(&self, now: i64) -> i64 {
        let days: i64 = self.history.trim_end_matches('d').parse().unwrap();
        now - days * DAY
    }
}

/// A request as the fake saw it, and how many bytes it answered.
#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    pub params: Value,
    pub bytes: usize,
}

#[derive(Clone, Default)]
pub struct Fake {
    pub items: Vec<FakeItem>,
    /// Methods the token's role does not allow.
    pub refused: Vec<&'static str>,
    /// `history.get` of this type fails.
    pub broken_type: Option<u64>,
    /// The fake's clock in Unix seconds; it stands still, so an answer does not depend on when a
    /// test runs.
    pub now: i64,
    /// What every request takes before it is answered.
    pub latency: Duration,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl Fake {
    pub fn new(items: Vec<FakeItem>, now: i64) -> Self {
        Self { items, now, ..Self::default() }
    }

    pub fn methods(&self) -> Vec<String> {
        self.seen.lock().unwrap().iter().map(|s| s.method.clone()).collect()
    }

    pub fn bytes(&self) -> usize {
        self.seen.lock().unwrap().iter().map(|s| s.bytes).sum()
    }

    fn picked(&self, params: &Value) -> Vec<&FakeItem> {
        let ids: Option<Vec<&str>> = params["itemids"].as_array().map(|l| l.iter().filter_map(Value::as_str).collect());
        self.items.iter().filter(|i| ids.as_ref().is_none_or(|l| l.contains(&i.id.to_string().as_str()))).collect()
    }

    fn answer(&self, method: &str, params: &Value) -> Result<Value, String> {
        if self.refused.contains(&method) {
            return Err(format!("No permissions to call \"{method}\"."));
        }
        let now = self.now;
        match method {
            "item.get" => Ok(self.item_get(params, now)),
            "history.get" if self.broken_type.is_some() && params["history"].as_u64() == self.broken_type => {
                Err("Database error.".into())
            }
            "history.get" => Ok(self.history_get(params, now)),
            "trend.get" => Ok(self.trend_get(params, now)),
            other => Err(format!("Method not found: {other}")),
        }
    }

    fn item_get(&self, params: &Value, now: i64) -> Value {
        let asked: Vec<&str> = params["output"].as_array().unwrap().iter().map(|o| o.as_str().unwrap()).collect();
        let limit = params["limit"].as_u64().map_or(usize::MAX, |l| l as usize);
        let list = self.picked(params).into_iter().take(limit).map(|i| {
            let newest = i.clocks(now - DAY, now).last().copied();
            let all = json!({
                "itemid": i.id.to_string(), "name": format!("Item {}", i.id), "key_": format!("key[{}]", i.id),
                "value_type": i.value_type.to_string(), "units": "", "delay": i.delay, "history": i.history,
                "trends": i.trends, "lastclock": newest.unwrap_or(0).to_string(), "lastns": "0",
                "lastvalue": newest.map_or("0".to_string(), |c| i.value(c)),
            });
            let mut item: serde_json::Map<String, Value> =
                asked.iter().map(|name| (name.to_string(), all[*name].clone())).collect();
            item.insert("hosts".into(), json!([{ "hostid": "1", "host": "web-01" }]));
            Value::Object(item)
        });
        list.collect()
    }

    fn history_get(&self, params: &Value, now: i64) -> Value {
        let asked = params["history"].as_u64();
        let items: Vec<&FakeItem> =
            self.picked(params).into_iter().filter(|i| Some(u64::from(i.value_type)) == asked).collect();
        let from = params["time_from"].as_i64().unwrap_or(0);
        let till = params["time_till"].as_i64().unwrap_or(now).min(now);
        if params["countOutput"] == true {
            let n: usize = items.iter().map(|i| i.clocks(from.max(i.kept_from(now)), till).len()).sum();
            return json!(n.to_string());
        }
        let limit = params["limit"].as_u64().map_or(usize::MAX, |l| l as usize);
        // The moments are walked in the asked order until the limit, so a cut answer stays cheap.
        let start = items.iter().map(|i| from.max(i.kept_from(now)).max(i.first)).min().unwrap_or(1);
        let end = items.iter().map(|i| till.min(i.last)).max().unwrap_or(0);
        let mut rows = Vec::new();
        let mut take = |clock: i64| {
            for i in &items {
                if rows.len() < limit && i.at(clock) && clock >= i.kept_from(now) {
                    rows.push(json!({ "itemid": i.id.to_string(), "clock": clock.to_string(),
                        "value": i.value(clock), "ns": "0" }));
                }
            }
            rows.len() < limit
        };
        if params["sortorder"] == "DESC" {
            let _ = (start..=end).rev().all(&mut take);
        } else {
            let _ = (start..=end).all(&mut take);
        }
        json!(rows)
    }

    fn trend_get(&self, params: &Value, now: i64) -> Value {
        let asked: Vec<&str> = params["output"].as_array().unwrap().iter().map(|o| o.as_str().unwrap()).collect();
        assert!(params.get("sortfield").is_none() && params.get("limit").is_none(), "no order is promised: {params}");
        let (from, till) = (params["time_from"].as_i64().unwrap(), params["time_till"].as_i64().unwrap());
        let mut rows = Vec::new();
        for i in self.picked(params).into_iter().filter(|i| matches!(i.value_type, 0 | 3) && i.trends != "0") {
            let mut hours: BTreeMap<i64, Vec<f64>> = BTreeMap::new();
            for clock in i.clocks(from, till + HOUR) {
                hours.entry(clock.div_euclid(HOUR) * HOUR).or_default().push(i.number(clock));
            }
            for (hour, values) in hours.into_iter().rev() {
                // The running hour is not written yet.
                if hour < from || hour > till || hour + HOUR > now {
                    continue;
                }
                let all = json!({
                    "itemid": i.id.to_string(), "clock": hour.to_string(), "num": values.len().to_string(),
                    "value_min": values.iter().copied().fold(f64::MAX, f64::min).to_string(),
                    "value_avg": (values.iter().sum::<f64>() / values.len() as f64).to_string(),
                    "value_max": values.iter().copied().fold(f64::MIN, f64::max).to_string(),
                });
                rows.push(Value::Object(asked.iter().map(|n| (n.to_string(), all[*n].clone())).collect()));
            }
        }
        json!(rows)
    }
}

/// Serves the fake on 127.0.0.1 and answers its URL.
#[expect(clippy::disallowed_methods, reason = "a fake Zabbix API, not an API route")]
pub async fn serve(fake: Fake) -> String {
    let app = Router::new().route(
        "/api_jsonrpc.php",
        axum::routing::post(move |body: Bytes| {
            let fake = fake.clone();
            async move {
                tokio::time::sleep(fake.latency).await;
                let body: Value = serde_json::from_slice(&body).unwrap();
                let method = body["method"].as_str().unwrap().to_string();
                let answer = match fake.answer(&method, &body["params"]) {
                    Ok(result) => json!({ "jsonrpc": "2.0", "result": result, "id": body["id"] }),
                    Err(data) => json!({ "jsonrpc": "2.0", "id": body["id"],
                        "error": { "code": -32500, "message": "Application error.", "data": data } }),
                }
                .to_string();
                let seen = Seen { method, params: body["params"].clone(), bytes: answer.len() };
                fake.seen.lock().unwrap().push(seen);
                ([("content-type", "application/json")], answer)
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    url
}
