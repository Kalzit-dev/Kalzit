//! Prometheus: a fake API in the gate, a real server in the full run. The questions are expressions
//! that need no stored series, so both answer the same numbers for any time range.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::time::Duration;

use axum::Router;
use axum::extract::Query;
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Selected, Source, T, WrongLogin, http};
use crate::shapes::Shape;

pub(super) struct Prometheus;

struct Server {
    url: String,
    /// The fake wants a login; the server of the full run has none.
    login: bool,
}

/// Its length matters, see `http_json.rs`.
const USER: &str = "leserin";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// The time in seconds, as a series with one label.
const CLOCK: &str = r#"label_replace(vector(time()), "ort", "Österreich", "", "")"#;
/// No series.
const NOTHING: &str = "vector(1) == 2";
const STEP_MS: i64 = 60_000;
/// A multiple of the step, so the points of a range start here.
const START: i64 = 1_700_000_040_000;

fn encoded(password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"))
}

/// The API for the expressions above. It repeats a login it refuses, like a careless proxy.
async fn answer(uri: Uri, Query(params): Query<HashMap<String, String>>, headers: HeaderMap) -> Response {
    let login = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or("none").to_string();
    if login != format!("Basic {}", encoded(PASSWORD)) {
        let decoded = login
            .strip_prefix("Basic ")
            .and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default();
        return (StatusCode::UNAUTHORIZED, format!("no entry for {login} ({decoded})")).into_response();
    }
    let seconds = |name: &str| params[name].parse::<f64>().unwrap();
    let data = match (uri.path(), params.get("query").map(String::as_str)) {
        ("/api/v1/query", Some("1+1")) => json!({ "resultType": "scalar", "result": [1_700_000_040, "2"] }),
        ("/api/v1/query_range", Some(expr)) if expr.starts_with("up") || expr.contains("(up,") => {
            // Itself, unless a matcher names other jobs only.
            let gone = expr.contains("!~") || (expr.contains("=~") && !expr.contains(r#""prometheus|"#));
            let series = json!({ "metric": { "__name__": "up", "job": "prometheus" },
                                 "values": [[seconds("start"), "1"]] });
            json!({ "resultType": "matrix", "result": if gone { json!([]) } else { json!([series]) } })
        }
        ("/api/v1/query_range", Some(NOTHING)) => json!({ "resultType": "matrix", "result": [] }),
        ("/api/v1/query_range", Some(CLOCK)) => {
            let mut values = Vec::new();
            let mut at = seconds("start");
            while at <= seconds("end") {
                values.push(json!([at, at.to_string()]));
                at += seconds("step");
            }
            json!({ "resultType": "matrix", "result": [{ "metric": { "ort": "Österreich" }, "values": values }] })
        }
        ("/api/v1/label/__name__/values", None) => json!(["scrape_duration_seconds", "up"]),
        ("/api/v1/labels", None) => json!(["__name__", "instance", "job"]),
        other => panic!("an unexpected request: {other:?}"),
    };
    axum::Json(json!({ "status": "success", "data": data })).into_response()
}

async fn fake() -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, Router::new().fallback(answer)).await.unwrap() });
    addr
}

/// Waits until the server has scraped itself once, so its schema has names.
async fn scraped(url: &str) {
    let client = http();
    let up = Url::parse(&format!("{url}/api/v1/query?query=up")).unwrap();
    let asked = async {
        loop {
            let answer = client.send(Method::GET, up.clone(), HeaderMap::new()).await.unwrap();
            let text = answer.text().await.unwrap();
            let answer: Value = serde_json::from_str(&text).unwrap();
            if answer["data"]["result"].as_array().is_some_and(|series| !series.is_empty()) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(60), asked).await.expect("Prometheus scraped nothing within a minute");
}

#[async_trait::async_trait(?Send)]
impl Adapter for Prometheus {
    fn kind(&self) -> &'static str {
        "prometheus"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin && mode != Mode::Gate).then_some("the server of the full run has no login")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let Some(server) = server else {
            return Box::new(Server { url: format!("http://{}", fake().await), login: true });
        };
        let url = server.as_str().trim_end_matches('/').to_string();
        scraped(&url).await;
        Box::new(Server { url, login: false })
    }
}

impl Server {
    /// The time the server scraped itself, one point.
    fn scraped(&self) -> Asked {
        let now = if self.login { START } else { chrono::Utc::now().timestamp_millis() / STEP_MS * STEP_MS + STEP_MS };
        Asked { source: self.source(), query: json!({}), range: (now, now) }
    }

    fn with_password(&self, password: &str) -> Source {
        if self.login {
            Source {
                settings: json!({ "url": self.url, "basicAuthUser": USER }),
                secrets: json!({ "basicAuthPassword": password }),
            }
        } else {
            Source { settings: json!({ "url": self.url }), secrets: json!({}) }
        }
    }

    /// `n` points, one per step.
    fn points(&self, n: usize) -> Asked {
        let expr = if n == 0 { NOTHING } else { CLOCK };
        let end = START + STEP_MS * (n.max(1) as i64 - 1);
        Asked { source: self.source(), query: json!({ "expr": expr, "minStepMs": STEP_MS }), range: (START, end) }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    /// The query API says that it is Prometheus, but not which version.
    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.prometheus_answered", vec![("engine", Param::Is("Prometheus".into()))])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        self.login.then(|| WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded(WRONG)],
            refusal: "no entry for",
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.points(n)]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let fields = json!([
            { "name": "time", "type": "time", "values": [1_700_000_040_000_i64, 1_700_000_100_000_i64] },
            { "name": "{ort=\"Österreich\"}", "type": "number", "values": [1_700_000_040.0, 1_700_000_100.0] }
        ]);
        vec![(self.points(2), fields)]
    }

    fn selections(&self) -> Vec<Selected> {
        let up = |expr: &str| Asked { query: json!({ "expr": expr, "minStepMs": STEP_MS }), ..self.scraped() };
        let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
        vec![
            Selected {
                asked: up("up"),
                key: "job",
                parameter: None,
                checks: vec![
                    (list("in", json!(["prometheus", "x\"} or vector(1) #"])), Ok(1)),
                    (list("in", json!(["prom.*", "x\"} or vector(1) #", "a|prometheu."])), Ok(0)),
                    (list("not_in", json!(["prometheus"])), Ok(0)),
                    (list("in", json!([null])), Ok(0)),
                    (list("between", json!(["a", "z"])), Err("query.filter_operator")),
                ],
            },
            // The result's `job` is another label.
            Selected {
                asked: up(r#"label_replace(up, "job", "gezeigt", "", "")"#),
                key: "job",
                parameter: None,
                checks: vec![(list("in", json!(["prometheus"])), Err("prometheus.filter_not_plain"))],
            },
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        vec![(self.source(), Known::Metric { metric: "up", label: "job" })]
    }
}
