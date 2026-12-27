//! HTTP JSON: a fake API that wants a login on every path and, like a careless server, repeats the
//! one it got when it refuses.

use std::net::SocketAddr;

use axum::Router;
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, DOCUMENT_FIELDS, Endpoint, Known, Param, RANGE, Source, T, WrongLogin, documents};
use crate::shapes::Shape;

pub(super) struct HttpJson;

struct Api {
    addr: SocketAddr,
}

/// With the colon no multiple of three bytes, so the encoded password is no part of the encoded
/// login and has to be found as a form of its own.
const USER: &str = "leserin";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

fn encoded(password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"))
}

/// `/api` answers the documents, `/api/zahlen?n=3` three numbers.
async fn answer(uri: Uri, headers: HeaderMap) -> Response {
    let login = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or("none").to_string();
    if login != format!("Basic {}", encoded(PASSWORD)) {
        let decoded = login
            .strip_prefix("Basic ")
            .and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default();
        return (StatusCode::UNAUTHORIZED, format!("no entry for {login} ({decoded})")).into_response();
    }
    match (uri.path(), uri.query().and_then(|q| q.strip_prefix("n="))) {
        ("/api", None) => axum::Json(documents()).into_response(),
        ("/api/zahlen", Some(n)) => {
            let rows: Vec<Value> = (1..=n.parse::<usize>().unwrap()).map(|i| json!({ "n": i })).collect();
            axum::Json(rows).into_response()
        }
        _ => (StatusCode::NOT_FOUND, "nothing here").into_response(),
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for HttpJson {
    fn kind(&self) -> &'static str {
        "http_json"
    }

    async fn start(&self, _app: &T, _server: Option<Url>) -> Box<dyn Endpoint> {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, Router::new().fallback(answer)).await.unwrap() });
        Box::new(Api { addr })
    }
}

impl Api {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "url": format!("http://{}/api", self.addr), "basicAuthUser": USER }),
            secrets: json!({ "basicAuthPassword": password }),
        }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Api {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    /// Any API can answer here, so there is no product to name: the answer names the status.
    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.http_json_answered", vec![("status", Param::Is("200".into()))])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded(WRONG)],
            refusal: "no entry for",
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![Asked { source: self.source(), query: json!({ "path": "zahlen", "params": { "n": n } }), range: RANGE }]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        vec![(Asked { source: self.source(), query: json!({}), range: RANGE }, documents())]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        vec![(self.source(), Known::Fields(DOCUMENT_FIELDS))]
    }
}
