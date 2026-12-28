//! A small Zabbix over HTTP.

use std::sync::{Arc, Mutex};

use axum::Router;
use serde_json::{Value, json};

/// A Zabbix with one item that collects the value 5 every minute: raw values for 31 days, hourly
/// averages of 7. Answers its URL and the methods it was asked for.
pub async fn serve() -> (String, Arc<Mutex<Vec<String>>>) {
    let asked = Arc::new(Mutex::new(Vec::new()));
    let log = asked.clone();
    let app = Router::new().fallback(move |body: axum::body::Bytes| {
        let log = log.clone();
        async move {
            let body: Value = serde_json::from_slice(&body).unwrap();
            let method = body["method"].as_str().unwrap().to_string();
            let p = &body["params"];
            let rows = |step: i64, field: &str, value: &str| -> Value {
                let (from, till) = (p["time_from"].as_i64().unwrap(), p["time_till"].as_i64().unwrap());
                let limit = p["limit"].as_u64().map_or(usize::MAX, |l| l as usize);
                let clocks = (from.div_euclid(step) + 1..=till.div_euclid(step)).rev().map(|n| n * step);
                let row = |c: i64| json!({ "itemid": "1", "clock": c.to_string(), "ns": "0", field: value });
                Value::Array(clocks.take(limit).map(row).collect())
            };
            let result = match method.as_str() {
                "item.get" => json!([{ "itemid": "1", "name": "Load", "key_": "load", "value_type": "0", "units": "",
                    "delay": "60", "history": "31d", "trends": "365d", "hosts": [{ "host": "web-01" }] }]),
                "history.get" if p["countOutput"] == true => json!("10080"),
                "history.get" => rows(60, "value", "5"),
                "trend.get" => rows(3_600, "value_avg", "7"),
                other => panic!("not asked by a query: {other}"),
            };
            log.lock().unwrap().push(method);
            axum::Json(json!({ "jsonrpc": "2.0", "result": result, "id": body["id"] }))
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, asked)
}
