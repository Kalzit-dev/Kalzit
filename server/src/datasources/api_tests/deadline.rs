//! Prometheus is told how long Kalzit waits, so it gives up on a query nobody reads any more.

use std::collections::HashMap;

use axum::extract::Query;
use axum::http::Uri;

use super::*;

/// The path and the `timeout` of every request, in the order they came.
type Asked = Arc<std::sync::Mutex<Vec<(String, Option<String>)>>>;

async fn listening_prometheus() -> (SocketAddr, Asked) {
    let asked = Asked::default();
    let seen = asked.clone();
    let app = Router::new().fallback(move |uri: Uri, Query(params): Query<HashMap<String, String>>| {
        seen.lock().unwrap().push((uri.path().to_string(), params.get("timeout").cloned()));
        let data = match uri.path() {
            "/api/v1/query_range" => json!({ "resultType": "matrix", "result": [] }),
            "/api/v1/query" => json!({ "resultType": "vector", "result": [] }),
            _ => json!(["up"]),
        };
        async move { axum::Json(json!({ "status": "success", "data": data })) }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (addr, asked)
}

#[tokio::test]
async fn prometheus_is_told_when_kalzit_gives_up() {
    let t = T::new().await;
    let (addr, asked) = listening_prometheus().await;
    let settings = json!({ "url": format!("http://{addr}"), "queryTimeoutSecs": 7 });
    let r = t.post("/datasources", json!({ "name": "P", "kind": "prometheus", "settings": settings })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let id = r.body["id"].as_str().unwrap().to_string();

    // One second more than the source's 7: Kalzit's own message about the time limit comes first.
    let eight = Some("8.000");
    for (query, path, timeout) in [
        (json!({ "expr": "up" }), "/api/v1/query_range", eight),
        (json!({ "expr": "up", "instant": true }), "/api/v1/query", eight),
        (json!({ "helper": "queryResult", "expr": "up" }), "/api/v1/query", eight),
        // The label endpoints have no such parameter.
        (json!({ "helper": "labelNames" }), "/api/v1/labels", None),
    ] {
        asked.lock().unwrap().clear();
        let r = t.query(&t.owner, json!([{ "refId": "A", "datasourceId": id, "query": query }])).await;
        assert!(r.body["results"]["A"]["error"].is_null(), "{}", r.text);
        assert_eq!(*asked.lock().unwrap(), [(path.to_string(), timeout.map(String::from))], "{query}");
    }
    t.finish().await;
}
