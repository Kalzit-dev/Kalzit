//! Tempo and Jaeger: a fake API in the gate, real servers in the full run. Both hold the same spans,
//! under names of the test's own; they go in as OTLP. The real servers keep what a test wrote: they
//! delete traces only when they are too old.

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

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Source, T, WrongLogin, http, real_server};
use crate::shapes::Shape;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Traces {
    Tempo,
    Jaeger,
}

struct Server {
    kind: Traces,
    url: String,
    /// The fakes want a login; the servers of the full run have none.
    login: bool,
    data: Arc<Data>,
}

/// The traces of one test.
struct Data {
    /// The first span's time: a full second not long ago.
    start: i64,
    /// The end of the services' names and the start of the trace ids.
    suffix: String,
}

struct Recorded {
    service: String,
    trace: String,
    id: String,
    parent: Option<String>,
    name: String,
    /// OpenTelemetry's number of the kind.
    kind: i64,
    /// Milliseconds and microseconds.
    start: i64,
    duration: i64,
    /// Attributes as OTLP writes them.
    attributes: Vec<(String, Value)>,
    /// It failed, with a message, an event and a link to another trace.
    failed: bool,
}

const USER: &str = "leserin";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// The numbered traces, one a second.
const NUMBERED: usize = 8;
/// How many rows the cases ask for (none is no name at all).
const COUNTS: [usize; 4] = [1, 4, 5, 6];
const SCOPE: (&str, &str) = ("kalzit-test", "1.2");
const ROOT: &str = "a000000000000001";
const CHILD: &str = "a000000000000002";
const LINKED: (&str, &str) = ("8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e", "b000000000000001");
/// Beyond 2^53: a JSON number would lose the last digit.
const LARGE: &str = "9007199254740993";

impl Data {
    fn named(&self, name: &str) -> String {
        format!("{name}_{}", self.suffix)
    }

    /// A 128-bit id whose high half is not zero, as OpenTelemetry makes them.
    fn trace(&self, n: usize) -> String {
        format!("a{}{n:019x}", self.suffix)
    }

    /// The TraceQL for the first `n` numbered traces.
    fn first(&self, n: usize) -> String {
        format!("{{ resource.service.name = \"{}\" && span.{} < {n} }}", self.named("zahlen"), self.named("nummer"))
    }

    /// An order with a failed payment (trace 0), the numbered traces (from 1) and, for the lists of
    /// names, services with as many operations as they are asked for.
    fn spans(&self) -> Vec<Recorded> {
        let span = |service: &str, trace: usize, id: String, name: String| Recorded {
            service: self.named(service),
            trace: self.trace(trace),
            id,
            parent: None,
            name,
            kind: 2,
            start: self.start,
            duration: 7000,
            attributes: Vec::new(),
            failed: false,
        };
        let mut order = span("laden", 0, ROOT.into(), "Bestellung".into());
        order.duration = 120_000;
        order.attributes = vec![
            ("ort".into(), json!({ "stringValue": "Österreich" })),
            ("nummer".into(), json!({ "intValue": LARGE })),
            ("hoehe".into(), json!({ "doubleValue": 12.5 })),
            ("menge".into(), json!({ "intValue": "3" })),
            ("offen".into(), json!({ "boolValue": true })),
        ];
        let mut payment = span("kasse", 0, CHILD.into(), "Zahlung".into());
        payment.parent = Some(ROOT.into());
        payment.kind = 3;
        payment.start += 10;
        payment.failed = true;
        let mut spans = vec![order, payment];
        for i in 0..NUMBERED {
            let mut line = span("zahlen", i + 1, format!("c{i:015x}"), format!("Zeile {i}"));
            line.start += i as i64 * 1000;
            line.attributes = vec![(self.named("nummer"), json!({ "intValue": i.to_string() }))];
            for n in COUNTS.iter().filter(|n| i < **n) {
                let value = json!({ "stringValue": format!("Wert {i}") });
                line.attributes.push((self.named(&format!("werte{n}")), value));
            }
            spans.push(line);
        }
        for n in COUNTS {
            let service = format!("schritte{n}");
            spans.extend((0..n).map(|i| span(&service, 100, format!("d{n:07x}{i:08x}"), format!("Schritt {i}"))));
        }
        spans
    }
}

fn nanos(micros: i64) -> String {
    format!("{micros}000")
}

/// A span with its service, as OTLP takes it and Tempo answers it; `id` writes the ids.
fn otlp(s: &Recorded, id: fn(&str) -> String) -> Value {
    let attributes: Vec<Value> = s.attributes.iter().map(|(k, v)| json!({ "key": k, "value": v })).collect();
    let start = s.start * 1000;
    let mut span = json!({
        "traceId": id(&s.trace), "spanId": id(&s.id), "name": s.name, "kind": s.kind,
        "startTimeUnixNano": nanos(start), "endTimeUnixNano": nanos(start + s.duration), "attributes": attributes
    });
    if let Some(parent) = &s.parent {
        span["parentSpanId"] = json!(id(parent));
    }
    if s.failed {
        span["status"] = json!({ "code": 2, "message": "abgelehnt" });
        span["events"] = json!([{ "timeUnixNano": nanos(start + 2000), "name": "Ablehnung",
                                  "attributes": [{ "key": "grund", "value": { "stringValue": "Karte" } }] }]);
        span["links"] = json!([{ "traceId": id(LINKED.0), "spanId": id(LINKED.1) }]);
    }
    let resource = [("service.name", s.service.as_str()), ("host.name", "contract")]
        .map(|(k, v)| json!({ "key": k, "value": { "stringValue": v } }));
    json!({ "resource": { "attributes": resource },
            "scopeSpans": [{ "scope": { "name": SCOPE.0, "version": SCOPE.1 }, "spans": [span] }] })
}

fn as_it_is(id: &str) -> String {
    id.to_string()
}

/// An id as Tempo writes it in a trace.
fn in_base64(id: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(hex::decode(id).unwrap())
}

/// The search result of one trace in Tempo.
fn tempo_summary(s: &Recorded) -> Value {
    json!({ "traceID": s.trace, "rootServiceName": s.service, "rootTraceName": s.name,
            "startTimeUnixNano": nanos(s.start * 1000), "durationMs": s.duration / 1000,
            "spanSets": [{ "spans": [], "matched": 1 }] })
}

/// Tempo's answers to the questions below. The spans of a trace come latest first, as a server gives
/// them in any order.
fn tempo(data: &Data, path: &str, params: &HashMap<String, String>) -> Response {
    let spans = data.spans();
    let numbered: Vec<&Recorded> = spans.iter().filter(|s| s.service == data.named("zahlen")).collect();
    if let Some(id) = path.strip_prefix("/api/traces/") {
        let batches: Vec<Value> = spans.iter().rev().filter(|s| s.trace == id).map(|s| otlp(s, in_base64)).collect();
        return axum::Json(json!({ "batches": batches })).into_response();
    }
    // The time range comes in whole seconds.
    let within = |s: &Recorded| {
        let at = |name: &str| params[name].parse::<i64>().unwrap() * 1000;
        (at("start")..=at("end")).contains(&s.start)
    };
    let texts = |values: Vec<&str>| {
        let values: Vec<Value> = values.iter().map(|v| json!({ "type": "string", "value": v })).collect();
        json!({ "tagValues": values, "metrics": {} })
    };
    let answer = match path {
        "/api/echo" => return "echo".into_response(),
        "/api/status/buildinfo" => json!({ "version": "v2.8.1" }),
        "/api/v2/search/tags" => json!({ "scopes": [{ "name": "resource", "tags": ["host.name", "service.name"] },
                                                    { "name": "intrinsic", "tags": ["duration", "name"] }] }),
        "/api/v2/search/tag/resource.service.name/values" => {
            let names: std::collections::BTreeSet<&str> = spans.iter().map(|s| s.service.as_str()).collect();
            texts(names.into_iter().collect())
        }
        "/api/v2/search/tag/name/values" => texts(spans.iter().map(|s| s.name.as_str()).collect()),
        "/api/search" => {
            let query = &params["q"];
            let n = (0..=NUMBERED).find(|n| data.first(*n) == *query);
            let n = n.unwrap_or_else(|| panic!("an unexpected query: {query}"));
            let limit: usize = params["limit"].parse().unwrap();
            // The newest come first.
            let found = numbered[..n].iter().rev().filter(|s| within(s));
            let traces: Vec<Value> = found.take(limit).map(|s| tempo_summary(s)).collect();
            json!({ "traces": traces, "metrics": {} })
        }
        _ => {
            let tag = path.strip_prefix("/api/v2/search/tag/span.").and_then(|p| p.strip_suffix("/values"));
            let tag = tag.unwrap_or_else(|| panic!("an unexpected request: {path}"));
            let found = numbered.iter().filter(|s| within(s));
            let values = found.flat_map(|s| &s.attributes).filter(|(k, _)| k == tag);
            texts(values.map(|(_, v)| v["stringValue"].as_str().unwrap()).collect())
        }
    };
    axum::Json(answer).into_response()
}

fn jaeger_tag(key: &str, kind: &str, value: Value) -> Value {
    json!({ "key": key, "type": kind, "value": value })
}

/// The spans of one trace as Jaeger answers them, each with a process of its own, the latest first.
fn jaeger_trace(spans: &[&Recorded]) -> Value {
    let one = |(i, s): (usize, &&Recorded)| {
        let kind = ["internal", "server", "client"][s.kind as usize - 1];
        let mut tags = vec![
            jaeger_tag("otel.scope.name", "string", json!(SCOPE.0)),
            jaeger_tag("otel.scope.version", "string", json!(SCOPE.1)),
            jaeger_tag("span.kind", "string", json!(kind)),
        ];
        tags.extend(s.attributes.iter().map(|(k, v)| {
            let (kind, value) = v.as_object().unwrap().iter().next().unwrap();
            match kind.as_str() {
                // Jaeger writes the integers beyond 2^53 as text.
                "intValue" if value == LARGE => jaeger_tag(k, "int64", value.clone()),
                "intValue" => jaeger_tag(k, "int64", json!(value.as_str().unwrap().parse::<i64>().unwrap())),
                "doubleValue" => jaeger_tag(k, "float64", value.clone()),
                "boolValue" => jaeger_tag(k, "bool", value.clone()),
                _ => jaeger_tag(k, "string", value.clone()),
            }
        }));
        let start = s.start * 1000;
        let (mut references, mut logs) = (Vec::new(), Vec::new());
        if let Some(parent) = &s.parent {
            references.push(json!({ "refType": "CHILD_OF", "traceID": s.trace, "spanID": parent }));
        }
        if s.failed {
            references.push(json!({ "refType": "FOLLOWS_FROM", "traceID": LINKED.0, "spanID": LINKED.1 }));
            tags.push(jaeger_tag("error", "bool", json!(true)));
            tags.push(jaeger_tag("otel.status_code", "string", json!("ERROR")));
            tags.push(jaeger_tag("otel.status_description", "string", json!("abgelehnt")));
            let fields = [("event", "Ablehnung"), ("grund", "Karte")].map(|(k, v)| jaeger_tag(k, "string", json!(v)));
            logs.push(json!({ "timestamp": start + 2000, "fields": fields }));
        }
        json!({ "traceID": s.trace, "spanID": s.id, "operationName": s.name, "references": references,
                "startTime": start, "duration": s.duration, "tags": tags, "logs": logs, "processID": format!("p{i}"),
                "warnings": null })
    };
    let processes: serde_json::Map<String, Value> = spans
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let tags = [jaeger_tag("host.name", "string", json!("contract"))];
            (format!("p{i}"), json!({ "serviceName": s.service, "tags": tags }))
        })
        .collect();
    let all: Vec<Value> = spans.iter().enumerate().rev().map(one).collect();
    json!({ "traceID": spans[0].trace, "spans": all, "processes": processes, "warnings": null })
}

/// Jaeger's answers to the questions below.
fn jaeger(data: &Data, path: &str, params: &HashMap<String, String>) -> Response {
    let spans = data.spans();
    let operations = |service: &str| -> Vec<&Recorded> { spans.iter().filter(|s| s.service == service).collect() };
    let found: Value = if path == "/api/services" {
        let names: std::collections::BTreeSet<&str> = spans.iter().map(|s| s.service.as_str()).collect();
        json!(names)
    } else if path == "/api/operations" {
        operations(&params["service"]).iter().map(|s| json!({ "name": s.name, "spanKind": "server" })).collect()
    } else if let Some(id) = path.strip_prefix("/api/traces/") {
        json!([jaeger_trace(&spans.iter().filter(|s| s.trace == id).collect::<Vec<_>>())])
    } else if let Some(service) = path.strip_prefix("/api/services/").and_then(|p| p.strip_suffix("/operations")) {
        operations(service).iter().map(|s| json!(s.name)).collect()
    } else if path == "/api/traces" {
        let at = |name: &str| params[name].parse::<i64>().unwrap();
        let range = at("start")..=at("end");
        let found = operations(&params["service"]).into_iter().filter(|s| range.contains(&(s.start * 1000)));
        found.rev().take(at("limit") as usize).map(|s| jaeger_trace(&[s])).collect()
    } else {
        panic!("an unexpected request: {path}")
    };
    axum::Json(json!({ "data": found, "total": 0, "limit": 0, "offset": 0, "errors": null })).into_response()
}

fn encoded(password: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(format!("{USER}:{password}"))
}

/// The API of one kind. It repeats a login it refuses, like a careless proxy.
async fn answer(
    State((kind, data)): State<(Traces, Arc<Data>)>,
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
    match kind {
        Traces::Tempo => tempo(&data, uri.path(), &params),
        Traces::Jaeger => jaeger(&data, uri.path(), &params),
    }
}

async fn fake(kind: Traces, data: Arc<Data>) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(answer).with_state((kind, data));
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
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

    /// Trace 0 as Kalzit answers it.
    fn trace_answer(&self) -> Value {
        let (trace, start) = (self.data.trace(0), self.data.start * 1000);
        let scope = json!({ "name": SCOPE.0, "version": SCOPE.1 });
        let resource = json!({ "host.name": "contract" });
        let link = match self.kind {
            Traces::Tempo => json!({}),
            Traces::Jaeger => json!({ "jaeger.refType": "FOLLOWS_FROM" }),
        };
        json!([
            { "traceId": trace, "spanId": ROOT, "service": self.data.named("laden"), "operation": "Bestellung",
              "start": start, "duration": 120_000.0, "status": "unset", "kind": "server",
              "attributes": { "ort": "Österreich", "nummer": LARGE, "hoehe": 12.5, "menge": 3, "offen": true },
              "resource": resource, "scope": scope, "events": [], "links": [] },
            { "traceId": trace, "spanId": CHILD, "parentSpanId": ROOT, "service": self.data.named("kasse"),
              "operation": "Zahlung", "start": start + 10_000, "duration": 7000.0, "status": "error",
              "statusMessage": "abgelehnt", "kind": "client", "attributes": {}, "resource": resource, "scope": scope,
              "events": [{ "time": start + 12_000, "name": "Ablehnung", "attributes": { "grund": "Karte" } }],
              "links": [{ "traceId": LINKED.0, "spanId": LINKED.1, "attributes": link }] }
        ])
    }

    /// A question about the time around the test's traces.
    fn asked(&self, query: Value) -> Asked {
        Asked { source: self.source(), query, range: (self.data.start - 60_000, self.data.start + 60_000) }
    }
}

impl Traces {
    /// The variable with the address that takes the spans of the real server `at`.
    fn receiver(self, at: &Url) -> &'static str {
        let is = |name: &str| std::env::var(name).is_ok_and(|v| Url::parse(&v).is_ok_and(|v| v == *at));
        match self {
            Traces::Tempo => "KALZIT_TEST_TEMPO_OTLP_URL",
            Traces::Jaeger if is("KALZIT_TEST_JAEGER2_URL") => "KALZIT_TEST_JAEGER2_OTLP_URL",
            Traces::Jaeger => "KALZIT_TEST_JAEGER_OTLP_URL",
        }
    }

    /// Requests that answer the test's traces when the server has taken them in: the text each
    /// answer has to hold, and how often.
    fn ready(self, data: &Data) -> Vec<(String, String, usize)> {
        let (from, to) = (data.start / 1000 - 60, data.start / 1000 + 60);
        let encode = |text: &str| -> String { url::form_urlencoded::byte_serialize(text.as_bytes()).collect() };
        let numbered = data.named("zahlen");
        match self {
            Traces::Tempo => {
                let search = |query: String| format!("api/search?q={}&start={from}&end={to}&limit=100", encode(&query));
                let names = data.named("schritte6");
                vec![
                    (search(data.first(NUMBERED)), numbered, NUMBERED),
                    (search(format!("{{ resource.service.name = \"{names}\" }}")), names, 1),
                    (format!("api/traces/{}", data.trace(0)), "\"spanId\"".into(), 3),
                    (
                        format!("api/v2/search/tag/span.{}/values?start={from}&end={to}", data.named("werte6")),
                        "Wert".into(),
                        6,
                    ),
                ]
            }
            Traces::Jaeger => vec![
                (
                    format!("api/traces?service={numbered}&start={from}000000&end={to}000000&limit=100"),
                    "\"operationName\"".into(),
                    NUMBERED,
                ),
                (format!("api/traces/{}", data.trace(0)), "\"operationName\"".into(), 2),
                (format!("api/services/{}/operations", data.named("schritte6")), "Schritt".into(), 6),
            ],
        }
    }
}

/// Sends the spans to a real server and waits until it answers all of them.
async fn push(kind: Traces, at: &Url, data: &Data) {
    let client = http();
    let spans: Vec<Value> = data.spans().iter().map(|s| otlp(s, as_it_is)).collect();
    let headers = HeaderMap::from_iter([(header::CONTENT_TYPE, HeaderValue::from_static("application/json"))]);
    let to = real_server(kind.receiver(at)).join("v1/traces").unwrap();
    let body = json!({ "resourceSpans": spans }).to_string().into_bytes();
    let answer = client.send_with_body(Method::POST, to, headers, Some(body)).await.unwrap();
    let ok = answer.status().is_success();
    let text = answer.text().await.unwrap();
    assert!(ok, "the server took no spans: {text}");
    for (path, part, times) in kind.ready(data) {
        let from = at.join(&path).unwrap();
        let asked = async {
            loop {
                let answer = client.send(Method::GET, from.clone(), HeaderMap::new()).await.unwrap();
                if answer.text().await.unwrap().matches(&part).count() >= times {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        };
        let done = tokio::time::timeout(Duration::from_secs(60), asked).await;
        done.unwrap_or_else(|_| panic!("the server did not answer the spans within a minute: {path}"));
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for Traces {
    fn kind(&self) -> &'static str {
        match self {
            Traces::Tempo => "tempo",
            Traces::Jaeger => "jaeger",
        }
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin && mode != Mode::Gate).then_some("the servers of the full run have no login")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let kind = *self;
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let suffix = id[id.len() - 12..].to_string();
        // Tempo finds spans at their own time only when they come in within two minutes of it.
        let start = (chrono::Utc::now().timestamp() - 30) * 1000;
        let data = Arc::new(Data { start, suffix });
        let Some(server) = server else {
            let url = format!("http://{}", fake(kind, data.clone()).await);
            return Box::new(Server { kind, url, login: true, data });
        };
        push(kind, &server, &data).await;
        Box::new(Server { kind, url: server.as_str().trim_end_matches('/').to_string(), login: false, data })
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        let (engine, version) = match self.kind {
            Traces::Tempo => ("Tempo", Param::Version),
            // Jaeger's API names no version.
            Traces::Jaeger => ("Jaeger", Param::Is(String::new())),
        };
        ("health.connected", vec![("engine", Param::Is(engine.into())), ("version", version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        self.login.then(|| WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded(WRONG)],
            refusal: "no entry for",
        })
    }

    /// The first `n` numbered traces, and `n` names: the values of a tag, the operations of a service.
    fn rows(&self, n: usize) -> Vec<Asked> {
        let data = &self.data;
        match self.kind {
            Traces::Tempo => vec![
                self.asked(json!({ "traceql": data.first(n) })),
                self.asked(json!({ "tagValues": format!("span.{}", data.named(&format!("werte{n}"))) })),
            ],
            Traces::Jaeger => {
                let mut search = self.asked(json!({ "service": data.named("zahlen") }));
                search.range.1 = data.start + n as i64 * 1000 - 500;
                vec![
                    search,
                    self.asked(json!({ "list": "operations", "service": data.named(&format!("schritte{n}")) })),
                ]
            }
        }
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        let data = &self.data;
        if shape == Shape::Trace {
            return vec![(self.asked(json!({ "traceId": data.trace(0) })), self.trace_answer())];
        }
        let start = data.start;
        let mut fields = vec![
            ("traceId", "string", json!([data.trace(1)])),
            ("rootService", "string", json!([data.named("zahlen")])),
            ("rootOperation", "string", json!(["Zeile 0"])),
            ("start", "time", json!([start])),
            ("duration", "number", json!([7.0])),
        ];
        fields.extend(match self.kind {
            Traces::Tempo => vec![("matchedSpans", "number", json!([1]))],
            Traces::Jaeger => vec![
                ("spans", "number", json!([1])),
                ("errors", "number", json!([0])),
                ("services", "number", json!([1])),
            ],
        });
        let fields = fields.into_iter().map(|(n, t, v)| json!({ "name": n, "type": t, "values": v })).collect();
        vec![(self.rows(1).swap_remove(0), fields)]
    }

    /// Kalzit lists the operations of the first 50 services only, by name. A Jaeger that has run for
    /// long and holds more may leave the test's service out; the full run starts a new one.
    fn schemas(&self) -> Vec<(Source, Known)> {
        let service = self.data.named("laden");
        let (label, value) = match self.kind {
            Traces::Tempo => ("resource.service.name".into(), service),
            Traces::Jaeger => (service, "Bestellung".into()),
        };
        vec![(self.source(), Known::Label { label, value })]
    }
}
