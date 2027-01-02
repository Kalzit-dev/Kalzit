//! Loki: a fake API in the gate, a real server in the full run. Both hold the same log lines under
//! labels of the test's own; a metric query needs no stored lines. The real server keeps what a test
//! wrote: it deletes lines only with a compactor set up for it.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Selected, Source, T, WrongLogin, http};
use crate::shapes::Shape;

pub(super) struct Loki;

struct Server {
    url: String,
    /// The fake wants a login; the server of the full run has none.
    login: bool,
    lines: Arc<Lines>,
}

/// The log lines of one test.
struct Lines {
    /// The first line's time: a full minute not long ago, as Loki takes no old lines.
    start: i64,
    /// The end of the streams' names.
    suffix: String,
}

const USER: &str = "leserin";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
const STEP_MS: i64 = 60_000;
/// The numbered lines, one a second.
const NUMBERED: i64 = 20;
/// A number as a series with one label, and no series.
const SEVEN: &str = r#"label_replace(vector(7.25), "ort", "Österreich", "", "")"#;
const NOTHING: &str = "vector(1) > 2";

impl Lines {
    /// The streams as Loki takes and answers them: their labels and their lines with the time in ms.
    fn streams(&self) -> Vec<(Value, Vec<(i64, String)>)> {
        let labels = |name: &str| json!({ "service_name": format!("{name}_{}", self.suffix), "level": "info" });
        vec![
            (labels("zahlen"), (0..NUMBERED).map(|i| (self.start + i * 1000, format!("Zeile {i}"))).collect()),
            (
                labels("orte"),
                vec![(self.start, "Österreich \"hoch\"".to_string()), (self.start + 1500, "Schweiz".to_string())],
            ),
        ]
    }

    fn selector(&self, name: &str) -> String {
        format!("{{service_name=\"{name}_{}\"}}", self.suffix)
    }
}

fn nanos(ms: i64) -> String {
    format!("{ms}000000")
}

fn encoded(password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"))
}

/// The API for the questions below. It repeats a login it refuses, like a careless proxy.
async fn answer(
    State(lines): State<Arc<Lines>>,
    uri: Uri,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let login = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or("none").to_string();
    if login != format!("Basic {}", encoded(PASSWORD)) {
        let decoded = login
            .strip_prefix("Basic ")
            .and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default();
        return (StatusCode::UNAUTHORIZED, format!("no entry for {login} ({decoded})")).into_response();
    }
    let data = match uri.path() {
        "/loki/api/v1/status/buildinfo" => return axum::Json(json!({ "version": "3.5.0" })).into_response(),
        "/loki/api/v1/labels" => json!(["level", "service_name"]),
        "/loki/api/v1/label/level/values" => json!(["info"]),
        "/loki/api/v1/label/service_name/values" => {
            lines.streams().iter().map(|(labels, _)| labels["service_name"].clone()).collect()
        }
        "/loki/api/v1/query_range" => queried(&lines, &params),
        other => panic!("an unexpected request: {other}"),
    };
    axum::Json(json!({ "status": "success", "data": data })).into_response()
}

fn queried(lines: &Lines, params: &HashMap<String, String>) -> Value {
    let query = params["query"].as_str();
    if query == NOTHING {
        return json!({ "resultType": "matrix", "result": [] });
    }
    // Times are nanoseconds, the step is in seconds.
    let ms = |name: &str| params[name].parse::<i64>().unwrap() / 1_000_000;
    let (start, end) = (ms("start"), ms("end"));
    if query == SEVEN {
        let step = params["step"].parse::<f64>().unwrap() as usize * 1000;
        let values: Vec<Value> = (start..=end).step_by(step).map(|at| json!([at / 1000, "7.25"])).collect();
        return json!({ "resultType": "matrix", "result": [{ "metric": { "ort": "Österreich" }, "values": values }] });
    }
    let names = ["zahlen", "orte"];
    let query = query.strip_suffix(" | logfmt").unwrap_or(query);
    let open = |name: &str| lines.selector(name).trim_end_matches('}').to_string();
    let at = names.iter().position(|n| query.starts_with(&open(n))).unwrap_or_else(|| panic!("unexpected: {query}"));
    let (mut labels, mut found) = lines.streams().swap_remove(at);
    // A matcher of a selection, after the query's own.
    let added = &query[open(names[at]).len()..];
    if added != "}" && (added.contains("!~") || !added.contains(labels["service_name"].as_str().unwrap())) {
        found.clear();
    }
    // Loki adds the level it found in a line.
    labels["detected_level"] = json!("info");
    let limit: usize = params["limit"].parse().unwrap();
    let values: Vec<Value> = found
        .iter()
        .rev()
        .filter(|(at, _)| (start..end).contains(at))
        .take(limit)
        .map(|(at, line)| json!([nanos(*at), line]))
        .collect();
    let streams = if values.is_empty() { json!([]) } else { json!([{ "stream": labels, "values": values }]) };
    json!({ "resultType": "streams", "result": streams })
}

async fn fake(lines: Arc<Lines>) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(answer).with_state(lines);
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

/// Sends the lines to a real server and waits until it answers all of them.
async fn push(url: &str, lines: &Lines) {
    let client = http();
    let streams = lines.streams();
    let sent: Vec<Value> = streams
        .iter()
        .map(|(labels, lines)| {
            let values: Vec<Value> = lines.iter().map(|(at, line)| json!([nanos(*at), line])).collect();
            json!({ "stream": labels, "values": values })
        })
        .collect();
    let headers = HeaderMap::from_iter([(header::CONTENT_TYPE, HeaderValue::from_static("application/json"))]);
    let to = Url::parse(&format!("{url}/loki/api/v1/push")).unwrap();
    let body = json!({ "streams": sent }).to_string().into_bytes();
    let answer = client.send_with_body(Method::POST, to, headers, Some(body)).await.unwrap();
    let ok = answer.status().is_success();
    let text = answer.text().await.unwrap();
    assert!(ok, "Loki took no lines: {text}");
    let mut from = Url::parse(&format!("{url}/loki/api/v1/query_range")).unwrap();
    from.query_pairs_mut()
        .append_pair("query", &format!("{{service_name=~\"(zahlen|orte)_{}\"}}", lines.suffix))
        .append_pair("start", &nanos(lines.start))
        .append_pair("end", &nanos(lines.start + STEP_MS));
    let expected: usize = streams.iter().map(|(_, lines)| lines.len()).sum();
    let asked = async {
        loop {
            let answer = client.send(Method::GET, from.clone(), HeaderMap::new()).await.unwrap();
            let answer: Value = serde_json::from_str(&answer.text().await.unwrap()).unwrap();
            let result = answer["data"]["result"].as_array().cloned().unwrap_or_default();
            if result.iter().map(|s| s["values"].as_array().unwrap().len()).sum::<usize>() == expected {
                break;
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(60), asked).await.expect("Loki did not answer the lines within a minute");
}

#[async_trait::async_trait(?Send)]
impl Adapter for Loki {
    fn kind(&self) -> &'static str {
        "loki"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin && mode != Mode::Gate).then_some("the server of the full run has no login")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        let start = (chrono::Utc::now().timestamp_millis() / STEP_MS - 5) * STEP_MS;
        let lines = Arc::new(Lines { start, suffix });
        let Some(server) = server else {
            return Box::new(Server { url: format!("http://{}", fake(lines.clone()).await), login: true, lines });
        };
        let url = server.as_str().trim_end_matches('/').to_string();
        push(&url, &lines).await;
        Box::new(Server { url, login: false, lines })
    }
}

impl Server {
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

    fn asked(&self, logql: &str, range: (i64, i64)) -> Asked {
        Asked { source: self.source(), query: json!({ "logql": logql, "minStepMs": STEP_MS }), range }
    }

    /// `n` points of a metric query, one per step.
    fn points(&self, n: usize) -> Asked {
        let from = self.lines.start;
        let to = from + STEP_MS * (n.max(1) as i64 - 1);
        self.asked(if n == 0 { NOTHING } else { SEVEN }, (from, to))
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Loki".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        self.login.then(|| WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded(WRONG)],
            refusal: "no entry for",
        })
    }

    /// The first `n` numbered lines, by the time range, and `n` points.
    fn rows(&self, n: usize) -> Vec<Asked> {
        let start = self.lines.start;
        let range = (start - STEP_MS, start + n as i64 * 1000 - 500);
        vec![self.asked(&self.lines.selector("zahlen"), range), self.points(n)]
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        let start = self.lines.start;
        if shape == Shape::Frame {
            let fields = json!([
                { "name": "time", "type": "time", "values": [start, start + STEP_MS] },
                { "name": "{ort=\"Österreich\"}", "type": "number", "values": [7.25, 7.25] }
            ]);
            return vec![(self.points(2), fields)];
        }
        let (mut labels, lines) = self.lines.streams().swap_remove(1);
        labels["detected_level"] = json!("info");
        let documents = lines.iter().rev().map(|(at, line)| {
            json!({ "time": { "$type": "date", "value": at.to_string() }, "timestampNs": nanos(*at),
                    "line": line, "labels": labels })
        });
        vec![(self.asked(&self.lines.selector("orte"), (start, start + STEP_MS)), documents.collect())]
    }

    fn selections(&self) -> Vec<Selected> {
        let start = self.lines.start;
        let asked =
            |stages: &str| self.asked(&format!("{}{stages}", self.lines.selector("orte")), (start, start + STEP_MS));
        let own = format!("orte_{}", self.lines.suffix);
        let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
        vec![
            Selected {
                asked: asked(""),
                key: "labels.service_name",
                parameter: None,
                checks: vec![
                    (list("in", json!([own, "x\"} or {a=\"b"])), Ok(2)),
                    (list("in", json!(["x\"} or {service_name=~\".+", "orte_.*"])), Ok(0)),
                    (list("not_in", json!([own])), Ok(0)),
                    (list("between", json!(["a", "z"])), Err("query.filter_operator")),
                ],
            },
            // Loki adds it to the lines; no stream has it.
            Selected {
                asked: asked(""),
                key: "labels.detected_level",
                parameter: None,
                checks: vec![(list("in", json!(["info"])), Err("loki.filter_no_stream_label"))],
            },
            // A parser makes labels out of the line.
            Selected {
                asked: asked(" | logfmt"),
                key: "labels.service_name",
                parameter: None,
                checks: vec![(list("in", json!([own])), Err("loki.filter_not_plain"))],
            },
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let value = format!("orte_{}", self.lines.suffix);
        vec![(self.source(), Known::Label { label: "service_name".into(), value })]
    }
}
