//! Elasticsearch and OpenSearch, one kind that meets both servers. The cases need the real clusters of
//! the full run, except the one that must not reach any. Each test makes indices of its own.

use base64::Engine as _;
use reqwest::header::{self, HeaderMap, HeaderValue};
use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, documents, http,
};
use crate::shapes::Shape;

pub(super) struct Elasticsearch;

struct Cluster {
    /// Without the login.
    url: String,
    /// User and password; `None` for a cluster without a login.
    login: Option<(String, String)>,
    /// The product by its own motto, not by the field the connection test goes by.
    engine: &'static str,
    /// The start of every index this test makes.
    prefix: String,
    /// Whether there are indices to remove.
    made: bool,
}

const WRONG: &str = "Falsch-0815-geheim";

fn basic(user: &str, password: &str) -> String {
    format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("{user}:{password}")))
}

#[async_trait::async_trait(?Send)]
impl Adapter for Elasticsearch {
    fn kind(&self) -> &'static str {
        "elasticsearch"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        match mode {
            Mode::Gate if case != Case::RefusedTargets => Some("needs a real search cluster"),
            Mode::Real("opensearch") if case == Case::WrongLogin => Some("the cluster of the full run has no login"),
            _ => None,
        }
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let prefix = format!("kalzit-contract-{}", uuid::Uuid::now_v7().simple());
        let Some(mut server) = server else {
            let url = "http://127.0.0.1:9200".to_string();
            return Box::new(Cluster { url, login: None, engine: "Elasticsearch", prefix, made: false });
        };
        let login = (!server.username().is_empty())
            .then(|| (server.username().to_string(), server.password().unwrap_or("").to_string()));
        server.set_username("").unwrap();
        server.set_password(None).unwrap();
        let url = server.as_str().trim_end_matches('/').to_string();
        let mut cluster = Cluster { url, login, engine: "Elasticsearch", prefix, made: true };
        let info = cluster.call(Method::GET, "", None).await;
        if info["tagline"].as_str().unwrap().contains("OpenSearch") {
            cluster.engine = "OpenSearch";
        }
        let places = json!({ "ort": { "type": "keyword" }, "lage": { "properties": {
            "hoehe": { "type": "double" }, "tags": { "type": "keyword" } } } });
        cluster.index("orte", places, documents().as_array().unwrap()).await;
        let numbers: Vec<Value> = (1..=20).map(|n| json!({ "n": n })).collect();
        cluster.index("zahlen", json!({ "n": { "type": "long" } }), &numbers).await;
        Box::new(cluster)
    }
}

impl Cluster {
    async fn call(&self, method: Method, path: &str, body: Option<String>) -> Value {
        let mut headers = HeaderMap::new();
        let content = if path.contains("_bulk") { "application/x-ndjson" } else { "application/json" };
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content));
        if let Some((user, password)) = &self.login {
            headers.insert(header::AUTHORIZATION, basic(user, password).parse().unwrap());
        }
        let url = Url::parse(&format!("{}/{path}", self.url)).unwrap();
        let answer = http().send_with_body(method, url, headers, body.map(String::into_bytes)).await.unwrap();
        let status = answer.status();
        let text = answer.text().await.unwrap();
        assert!(status.is_success(), "{path}: {status}: {text}");
        serde_json::from_str(&text).unwrap()
    }

    fn name(&self, index: &str) -> String {
        format!("{}-{index}", self.prefix)
    }

    /// An index with `documents`, which get the ids 1, 2 and so on.
    async fn index(&self, index: &str, properties: Value, documents: &[Value]) {
        let name = self.name(index);
        let mapping = json!({ "mappings": { "properties": properties } }).to_string();
        self.call(Method::PUT, &name, Some(mapping)).await;
        let bulk: String = documents
            .iter()
            .enumerate()
            .map(|(i, d)| format!("{}\n{d}\n", json!({ "index": { "_id": (i + 1).to_string() } })))
            .collect();
        let answer = self.call(Method::POST, &format!("{name}/_bulk?refresh=true"), Some(bulk)).await;
        assert_eq!(answer["errors"], false, "{answer}");
    }

    fn with_password(&self, password: Option<&str>) -> Source {
        let mut source = Source { settings: json!({ "url": self.url }), secrets: json!({}) };
        if let (Some((user, _)), Some(password)) = (&self.login, password) {
            source.settings["basicAuthUser"] = json!(user);
            source.secrets["basicAuthPassword"] = json!(password);
        }
        source
    }

    /// The documents have no time, so the question names no time field.
    fn asked(&self, index: &str, dsl: Value) -> Asked {
        let query = json!({ "index": self.name(index), "timeField": "", "dsl": dsl });
        Asked { source: self.source(), query, range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Cluster {
    fn source(&self) -> Source {
        self.with_password(self.login.as_ref().map(|(_, password)| password.as_str()))
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is(self.engine.into())), ("version", Param::Version)])
    }

    /// With the colon the user of the full run is no multiple of three bytes, so the encoded
    /// password is no part of the encoded login and has to be found as a form of its own.
    fn wrong_login(&self) -> Option<WrongLogin> {
        let (user, _) = self.login.as_ref()?;
        assert_ne!((user.len() + 1) % 3, 0, "the encoded login would hold the encoded password");
        let encoded = basic(user, WRONG).trim_start_matches("Basic ").to_string();
        Some(WrongLogin {
            source: self.with_password(Some(WRONG)),
            forms: vec![WRONG.into(), encoded],
            refusal: "unable to authenticate user",
        })
    }

    /// Hits, and the groups of an aggregation.
    fn rows(&self, n: usize) -> Vec<Asked> {
        let first = json!({ "range": { "n": { "lte": n } } });
        let groups = json!({ "zahl": { "terms": { "field": "n", "size": 100, "order": { "_key": "asc" } } } });
        vec![
            self.asked("zahlen", json!({ "query": first, "sort": [{ "n": "asc" }] })),
            self.asked("zahlen", json!({ "query": first, "aggs": groups })),
        ]
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        if shape == Shape::Frame {
            let highest = json!({ "hoehe": { "max": { "field": "lage.hoehe" } } });
            let groups = json!({ "tag": {
                "terms": { "field": "lage.tags", "order": { "_key": "asc" } }, "aggs": highest } });
            let fields = json!([
                { "name": "tag", "type": "string", "values": ["a", "b"] },
                { "name": "hoehe", "type": "number", "values": [12.5, 12.5] },
                { "name": "doc_count", "type": "number", "values": [1, 1] }
            ]);
            return vec![(self.asked("orte", json!({ "aggs": groups })), fields)];
        }
        let hits: Vec<Value> = documents()
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .map(|(i, d)| {
                json!({ "_index": self.name("orte"), "_id": (i + 1).to_string(), "_score": null, "_source": d,
                        "sort": [d["lage"]["hoehe"]] })
            })
            .collect();
        vec![(self.asked("orte", json!({ "sort": [{ "lage.hoehe": "desc" }] })), json!(hits))]
    }

    fn selections(&self) -> Vec<Selected> {
        let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
        let hits = || self.asked("orte", json!({ "sort": [{ "lage.hoehe": "desc" }] }));
        let highest = json!({ "ort": { "terms": { "field": "ort", "missing": "keiner" },
                                       "aggs": { "hoehe": { "max": { "field": "lage.hoehe" } } } } });
        vec![
            Selected {
                asked: hits(),
                key: "_source.ort",
                parameter: None,
                checks: vec![
                    (json!({ "operator": "=", "value": "Österreich" }), Ok(1)),
                    (list("in", json!(["Österreich", "\"}},{\"match_all\":{}}"])), Ok(1)),
                    (list("in", json!(["*", "Öster*", "x OR *"])), Ok(0)),
                    (list("in", json!([null])), Ok(1)),
                    (list("not_in", json!(["Österreich"])), Ok(1)),
                ],
            },
            Selected {
                asked: hits(),
                key: "_source.lage.hoehe",
                parameter: None,
                checks: vec![
                    (list("between", json!(["7.25", "12.5"])), Ok(1)),
                    (
                        json!({ "operator": "between", "value": "", "values": ["7.25", "12.5"], "upperIncluded": true }),
                        Ok(2),
                    ),
                ],
            },
            // The highest value of a group, and a group for the documents without the field.
            Selected {
                asked: self.asked("orte", json!({ "aggs": highest })),
                key: "hoehe",
                parameter: None,
                checks: vec![(list("between", json!(["1", "9"])), Err("elasticsearch.filter_not_plain"))],
            },
            Selected {
                asked: self.asked("orte", json!({ "aggs": highest })),
                key: "ort",
                parameter: None,
                checks: vec![(list("in", json!(["Österreich"])), Err("elasticsearch.filter_not_plain"))],
            },
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let fields = vec!["lage.hoehe", "lage.tags", "ort"];
        vec![(self.source(), Known::Index { name: self.name("orte"), fields })]
    }

    async fn stop(&self) {
        if self.made {
            for index in ["orte", "zahlen"] {
                self.call(Method::DELETE, &self.name(index), None).await;
            }
        }
    }
}
