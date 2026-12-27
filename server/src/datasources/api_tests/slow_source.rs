//! A fake Prometheus that takes its time: an expression `slow_<ms>` answers after that many
//! milliseconds, one with `kaputt` with an error. It counts what reaches it, so tests see which queries were sent, which run and
//! which were given up.

use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};

use axum::extract::RawQuery;

use super::*;

#[derive(Default)]
pub(super) struct Asked {
    /// Queries that reached the source.
    pub requests: AtomicUsize,
    /// Queries it is working on now; one whose client went away is not.
    pub running: AtomicUsize,
}

struct Running(Arc<Asked>);

impl Drop for Running {
    fn drop(&mut self) {
        self.0.running.fetch_sub(1, SeqCst);
    }
}

/// The milliseconds after `slow_` in the query string.
fn delay(query: &str) -> Duration {
    let digits = query.split("slow_").nth(1).unwrap_or("");
    let end = digits.find(|c: char| !c.is_ascii_digit()).unwrap_or(digits.len());
    Duration::from_millis(digits[..end].parse().unwrap_or(0))
}

#[expect(clippy::disallowed_methods, reason = "a fake Prometheus, not an API route")]
pub(super) async fn slow_prometheus() -> (SocketAddr, Arc<Asked>) {
    let asked = Arc::new(Asked::default());
    let seen = asked.clone();
    let app = Router::new().route(
        "/api/v1/query_range",
        axum::routing::get(move |RawQuery(q): RawQuery| {
            let seen = seen.clone();
            async move {
                let n = seen.requests.fetch_add(1, SeqCst) + 1;
                seen.running.fetch_add(1, SeqCst);
                let _running = Running(seen);
                let q = q.unwrap_or_default();
                tokio::time::sleep(delay(&q)).await;
                if q.contains("kaputt") {
                    let body =
                        json!({ "status": "error", "errorType": "bad_data", "error": format!("run {n} failed") });
                    return (StatusCode::BAD_REQUEST, axum::Json(body));
                }
                let body = json!({ "status": "success", "data": { "resultType": "matrix", "result": [
                    { "metric": { "__name__": "asked" }, "values": [[1_700_000_000, n.to_string()]] }
                ] } });
                (StatusCode::OK, axum::Json(body))
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (addr, asked)
}

impl T {
    pub(super) async fn create_slow(&self, name: &str, addr: SocketAddr) -> String {
        let r = self
            .post(
                "/datasources",
                json!({ "name": name, "kind": "prometheus", "settings": { "url": format!("http://{addr}") } }),
            )
            .await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
        r.body["id"].as_str().unwrap().to_string()
    }

    /// One panel's request: the query `A` with `expr`.
    pub(super) async fn ask(&self, cookie: &str, ds: &str, expr: &str) -> Reply {
        self.query(cookie, json!([{ "refId": "A", "datasourceId": ds, "query": { "expr": expr } }])).await
    }
}
