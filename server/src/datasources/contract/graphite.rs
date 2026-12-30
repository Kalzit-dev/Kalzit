//! Graphite: a fake API in the gate, a real server in the full run. The counted points come from a
//! function that needs no stored series. The stored series are the same for every test: Graphite
//! deletes none, and carbon takes only 50 new ones a minute.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::time::Duration;

use axum::Router;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use reqwest::{Method, Url};
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Source, T, WrongLogin, http};
use crate::shapes::Shape;

pub(super) struct Graphite;

struct Server {
    url: String,
    /// The fake wants a login; the server of the full run has none.
    login: bool,
    /// The time in seconds just before the stored points: a full minute not long ago.
    stored: i64,
}

const USER: &str = "leserin";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// The time in seconds, a point a minute.
const CLOCK: &str = r#"alias(time("uhr", 60), "Österreich")"#;
/// No series.
const NOTHING: &str = "kalzit.fehlt.*";
const STEP: i64 = 60;
const START: i64 = 1_700_000_040;
/// The stored series: one named by its path and one with a tag.
const HEIGHT: &str = "kalzit.vertrag.hoehe";
const TAGGED: &str = "kalzit_vertrag;ort=Linz";
/// Seconds between the points carbon keeps of a series.
const KEPT: i64 = 10;
const HEIGHTS: [f64; 2] = [12.5, 7.25];

fn encoded(password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"))
}

/// The API for the targets above. It repeats a login it refuses, like a careless proxy.
async fn answer(
    State(stored): State<i64>,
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
    let (from, until) = match params.get("from") {
        Some(from) => (from.parse::<i64>().unwrap(), params["until"].parse::<i64>().unwrap()),
        None => (0, 0),
    };
    let series = |target: &str, points: Vec<Value>| json!([{ "target": target, "tags": {}, "datapoints": points }]);
    let found = match (uri.path(), params.get("target").map(String::as_str)) {
        ("/version", None) => json!("1.1.10"),
        ("/metrics/find", None) => json!([{ "id": "kalzit", "text": "kalzit", "leaf": 0 }]),
        ("/metrics/index.json", None) => json!([HEIGHT]),
        ("/tags", None) => json!([{ "tag": "name" }, { "tag": "ort" }]),
        ("/render", Some(NOTHING)) => json!([]),
        ("/render", Some(CLOCK)) => {
            series("Österreich", (from..until).step_by(STEP as usize).map(|at| json!([at, at])).collect())
        }
        ("/render", Some(HEIGHT)) => {
            // What was stored after the start of the range, up to its end.
            let points = HEIGHTS.iter().zip(1..).map(|(height, i)| (height, stored + i * KEPT));
            let points = points.filter(|(_, at)| (from + 1..=until).contains(at));
            series(HEIGHT, points.map(|(height, at)| json!([height, at])).collect())
        }
        other => panic!("an unexpected request: {other:?}"),
    };
    axum::Json(found).into_response()
}

async fn fake(stored: i64) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(answer).with_state(stored);
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

/// Sends the stored series to carbon until Graphite has them. Carbon confirms nothing and drops a
/// new series when it took too many in the last minute, so they are sent again; the same value at
/// the same time is stored once.
async fn store(url: &str, stored: i64) {
    let carbon = std::env::var("KALZIT_TEST_GRAPHITE_CARBON").expect("KALZIT_TEST_GRAPHITE_CARBON is not set");
    let mut lines = format!("{TAGGED} 1 {}\n", stored + KEPT);
    for (height, i) in HEIGHTS.iter().zip(1..) {
        lines.push_str(&format!("{HEIGHT} {height} {}\n", stored + i * KEPT));
    }
    let client = http();
    let get = async |path: String| -> Value {
        let url = Url::parse(&format!("{url}/{path}")).unwrap();
        let text = client.send(Method::GET, url, HeaderMap::new()).await.unwrap().text().await.unwrap();
        serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}: {text}"))
    };
    let until = stored + HEIGHTS.len() as i64 * KEPT;
    let ready = async {
        for attempt in 0.. {
            if attempt % 5 == 0 {
                let mut socket = tokio::net::TcpStream::connect(&carbon).await.unwrap();
                socket.write_all(lines.as_bytes()).await.unwrap();
                socket.shutdown().await.unwrap();
            }
            let found = get(format!("render?target={HEIGHT}&from={stored}&until={until}&format=json")).await;
            let points = found[0]["datapoints"].as_array().cloned().unwrap_or_default();
            let points = points.iter().filter(|p| p[0].is_number()).count();
            let index = get("metrics/index.json".into()).await;
            let tags = get("tags".into()).await;
            let named = index.as_array().unwrap().contains(&json!(HEIGHT));
            let tagged = tags.as_array().unwrap().iter().any(|t| t["tag"] == "ort");
            if points == HEIGHTS.len() && named && tagged {
                break;
            }
            println!("Graphite is not ready: {found}, in the index: {named}, tags: {tags}");
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(150), ready).await.expect("Graphite had no stored series in time");
}

#[async_trait::async_trait(?Send)]
impl Adapter for Graphite {
    fn kind(&self) -> &'static str {
        "graphite"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin && mode != Mode::Gate).then_some("the server of the full run has no login")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let stored = (chrono::Utc::now().timestamp() / 60 - 5) * 60;
        let Some(server) = server else {
            return Box::new(Server { url: format!("http://{}", fake(stored).await), login: true, stored });
        };
        let url = server.as_str().trim_end_matches('/').to_string();
        store(&url, stored).await;
        Box::new(Server { url, login: false, stored })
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

    /// `target` over a range given in seconds.
    fn asked(&self, target: &str, from: i64, until: i64) -> Asked {
        Asked { source: self.source(), query: json!({ "target": target }), range: (from * 1000, until * 1000) }
    }

    /// `n` points, one a minute.
    fn points(&self, n: usize) -> Asked {
        self.asked(if n == 0 { NOTHING } else { CLOCK }, START, START + STEP * n.max(1) as i64)
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Graphite".into())), ("version", Param::Version)])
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
        let clock = json!([
            { "name": "time", "type": "time", "values": [START * 1000, (START + STEP) * 1000] },
            { "name": "Österreich", "type": "number", "values": [START as f64, (START + STEP) as f64] }
        ]);
        let at = |i: i64| (self.stored + i * KEPT) * 1000;
        let heights = json!([
            { "name": "time", "type": "time", "values": [at(1), at(2)] },
            { "name": HEIGHT, "type": "number", "values": HEIGHTS }
        ]);
        vec![(self.points(2), clock), (self.asked(HEIGHT, self.stored, self.stored + 2 * KEPT), heights)]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        vec![(self.source(), Known::Metric { metric: HEIGHT, label: "ort" })]
    }
}
