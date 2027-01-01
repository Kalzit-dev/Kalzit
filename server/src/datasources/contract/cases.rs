//! The cases of the contract. Each goes through the router: saving, testing, asking and the schema
//! answer as they do for the UI.

use std::panic::{AssertUnwindSafe, resume_unwind};

use axum::http::StatusCode;
use futures_util::FutureExt;
use serde_json::{Value, json};

use super::super::api_tests::{LogCapture, Reply};
use super::{ADAPTERS, Asked, Case, Endpoint, Known, Mode, Param, Real, Selected, Source, T, real_server};
use crate::datasources::targets::test_hosts;
use crate::datasources::{Capability, Kind, SettingType};

/// The row limit of the row cases.
const LIMIT: usize = 5;
const BLOCKED: &str = "datasource_target_blocked";

/// Runs `case` for `kind`, against the server `real` where one is given, or says why it does not
/// run there. The last line of a case against a real server is what the full run counts
/// (`.github/scripts/contract-real.sh`): it says that the case came back without a failure.
pub(super) async fn run(kind: &str, case: Case, real: Option<Real>) {
    let listed = ADAPTERS.iter().find(|l| l.adapter.kind() == kind);
    let adapter = listed.unwrap_or_else(|| panic!("no adapter for {kind}")).adapter;
    let mode = real.map_or(Mode::Gate, |r| Mode::Real(r.server));
    if let Some(reason) = adapter.left_out(case, mode) {
        println!("{kind} leaves out {}: {reason}", case.name());
        return;
    }
    let server = real.map(|r| real_server(r.address));
    // From before the app starts, so nothing it writes is missed.
    let logs = LogCapture::default();
    let _logging = (case == Case::WrongLogin).then(|| {
        let subscriber = tracing_subscriber::fmt()
            .with_max_level(tracing::Level::TRACE)
            .with_writer(logs.clone())
            .with_ansi(false)
            .finish();
        tracing::subscriber::set_default(subscriber)
    });
    let app = T::new().await;
    let at = adapter.start(&app, server).await;
    let ran = async {
        let test = Test { app: &app, kind: app.state.datasources.kind(kind).unwrap(), at: at.as_ref() };
        match case {
            Case::Connection => test.connection().await,
            Case::WrongLogin => test.wrong_login(&logs).await,
            Case::RefusedTargets => test.refused_targets().await,
            Case::RowLimit => test.row_limit().await,
            Case::Shapes => test.shapes().await,
            Case::Schema => test.schema().await,
            Case::Selection => test.selection().await,
        }
    };
    // A failed case cleans up too, so it does not fail the ones after it.
    let ran = AssertUnwindSafe(ran).catch_unwind().await;
    at.stop().await;
    drop(at);
    if let Err(panic) = ran {
        resume_unwind(panic);
    }
    app.finish().await;
    if let Some(Real { server, .. }) = real {
        println!("contract: {server} {} ran", case.name());
    }
}

struct Test<'a> {
    app: &'a T,
    kind: std::sync::Arc<Kind>,
    at: &'a dyn Endpoint,
}

impl Test<'_> {
    async fn save(&self, name: &str, source: &Source) -> Reply {
        let body = json!({ "name": name, "kind": self.kind.kind(), "settings": source.settings,
                           "secrets": source.secrets });
        self.app.post("/datasources", body).await
    }

    /// The adapter's questions for `n` rows. None at all would let a case pass without a query.
    fn questions(&self, n: usize) -> Vec<Asked> {
        let questions = self.at.rows(n);
        assert!(!questions.is_empty(), "{} has no question for {n} rows", self.kind.kind());
        questions
    }

    /// A stored source; answers its id.
    async fn stored(&self, name: &str, source: &Source) -> String {
        let r = self.save(name, source).await;
        assert_eq!(r.status, StatusCode::CREATED, "{name}: {}", r.text);
        r.body["id"].as_str().unwrap().to_string()
    }

    /// "Test connection" for settings that are not stored.
    async fn try_out(&self, source: &Source) -> Reply {
        let body = json!({ "kind": self.kind.kind(), "settings": source.settings, "secrets": source.secrets });
        self.app.post("/datasources/test", body).await
    }

    async fn health(&self, id: &str) -> Reply {
        self.app.post(&format!("/datasources/{id}/health"), json!({})).await
    }

    async fn schema_of(&self, id: &str) -> Reply {
        self.app.get(&format!("/datasources/{id}/schema")).await
    }

    /// The answer the source `id` gives to one query, a result or an error, and the whole text sent.
    async fn ask(&self, id: &str, asked: &Asked, limit: Option<usize>) -> (Value, String) {
        let mut item = json!({ "refId": "A", "datasourceId": id, "query": asked.query });
        if let Some(limit) = limit {
            item["limit"] = json!(limit);
        }
        let range = json!({ "from": asked.range.0, "to": asked.range.1 });
        let r = self.app.post("/query", json!({ "queries": [item], "timeRange": range })).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.text);
        (r.body["results"]["A"].clone(), r.text)
    }

    async fn connection(&self) {
        let source = self.at.source();
        let id = self.stored("Quelle", &source).await;
        let (reason, params) = self.at.connected();
        for (r, which) in [(self.try_out(&source).await, "not stored"), (self.health(&id).await, "stored")] {
            assert_eq!((r.status, &r.body["ok"]), (StatusCode::OK, &json!(true)), "{which}: {}", r.text);
            assert_eq!(r.body["reason"], reason, "{which}: {}", r.text);
            for (name, expected) in &params {
                let value = r.body["params"][name].as_str().unwrap_or("");
                match expected {
                    Param::Is(text) => assert_eq!(value, text, "{which}, {name}: {}", r.text),
                    Param::Version => {
                        assert!(value.starts_with(|c: char| c.is_ascii_digit()), "{which}, {name}: {}", r.text);
                    }
                }
            }
        }
    }

    async fn wrong_login(&self, logs: &LogCapture) {
        let wrong = self.at.wrong_login().expect("the kind signs in, so a wrong login can be tried");
        assert!(!wrong.forms.is_empty(), "no form of the secret to look for");
        let mut said = Vec::new();
        let tried = self.try_out(&wrong.source).await;
        let saved = self.save("Falsche Anmeldung", &wrong.source).await;
        assert_eq!(saved.status, StatusCode::CREATED, "{}", saved.text);
        let id = saved.body["id"].as_str().unwrap().to_string();
        let health = self.health(&id).await;
        for r in [&tried, &health] {
            assert_eq!((r.status, &r.body["ok"]), (StatusCode::OK, &json!(false)), "{}", r.text);
            assert_eq!(r.body["reason"], "source.auth_failed", "{}", r.text);
            let message = r.body["message"].as_str().unwrap();
            assert!(message.contains(wrong.refusal), "the server's own words are missing: {message}");
        }
        for asked in self.questions(1) {
            let (answer, text) = self.ask(&id, &asked, None).await;
            assert_eq!(answer["error"]["reason"], "source.auth_failed", "{text}");
            said.push(text);
        }
        let schema = self.schema_of(&id).await;
        assert_eq!(schema.body["error"]["reason"], "source.auth_failed", "{}", schema.text);
        said.extend([tried.text, saved.text, health.text, schema.text]);
        said.push(self.app.get(&format!("/datasources/{id}")).await.text);

        let audit: Vec<(String, String)> =
            sqlx::query_as("SELECT action, summary FROM audit_events").fetch_all(&self.app.state.db).await.unwrap();
        assert!(audit.iter().any(|(action, _)| action == "datasource.created"), "{audit:?}");
        let logs = String::from_utf8_lossy(&logs.0.lock().unwrap()).into_owned();
        assert!(!logs.is_empty(), "the log was not captured");
        for form in &wrong.forms {
            assert!(said.iter().all(|text| !text.contains(form)), "an answer holds the secret");
            assert!(audit.iter().all(|(_, summary)| !summary.contains(form)), "the audit log holds the secret");
            assert!(!logs.contains(form), "the log holds the secret");
        }
    }

    async fn refused_targets(&self) {
        let fields = address_fields(&self.kind);
        assert!(!fields.is_empty(), "{} has no address field", self.kind.kind());
        for field in fields {
            if field == "path" {
                self.refused_paths(field).await;
            } else {
                self.refused_hosts(field).await;
            }
        }
    }

    /// The source with another value in `field`.
    fn with(&self, field: &str, value: &str) -> Source {
        let mut source = self.at.source();
        source.settings[field] = json!(value);
        source
    }

    /// Saving and testing `source` are refused with the same reason, which names `field`.
    async fn refused_at_once(&self, field: &str, source: &Source) -> String {
        let saved = self.save("Verboten", source).await;
        let tried = self.try_out(source).await;
        for r in [&saved, &tried] {
            assert_eq!((r.status, r.code()), (StatusCode::UNPROCESSABLE_ENTITY, BLOCKED), "{field}: {}", r.text);
            assert_eq!(r.body["error"]["field"], field, "{}", r.text);
        }
        for part in ["reason", "message", "params"] {
            assert_eq!(saved.body["error"][part], tried.body["error"][part], "saving and testing disagree");
        }
        saved.body["error"]["reason"].as_str().unwrap().to_string()
    }

    /// A stored source is refused with `reason` when it is tested, asked and read for its schema.
    async fn refused_in_use(&self, id: &str, reason: &str) {
        let health = self.health(id).await;
        assert_eq!(health.body["ok"], false, "{}", health.text);
        assert_eq!(
            (&health.body["code"], &health.body["reason"]),
            (&json!(BLOCKED), &json!(reason)),
            "{}",
            health.text
        );
        for asked in self.questions(1) {
            let (answer, text) = self.ask(id, &asked, None).await;
            assert_eq!(
                (&answer["error"]["code"], &answer["error"]["reason"]),
                (&json!(BLOCKED), &json!(reason)),
                "{text}"
            );
        }
        let schema = self.schema_of(id).await;
        assert_eq!((schema.code(), &schema.body["error"]["reason"]), (BLOCKED, &json!(reason)), "{}", schema.text);
    }

    async fn refused_paths(&self, field: &str) {
        let id = self.stored("Erlaubt", &self.at.source()).await;
        assert_eq!(self.health(&id).await.body["ok"], true);
        // Kalzit's own database stays closed even where its directory is allowed, and a file that
        // is not there gets the same answer.
        let everything = json!([self.app.dir.path().to_string_lossy()]);
        for key in ["datasources.sqlite_dirs", "datasources.file_dirs"] {
            self.app.set(key, everything.clone());
        }
        let data = self.app.dir.path().join("data");
        assert!(data.join("kalzit.db").is_file());
        let mut reasons = Vec::new();
        for file in ["kalzit.db", "fehlt.db"] {
            let source = self.with(field, &data.join(file).to_string_lossy());
            reasons.push(self.refused_at_once(field, &source).await);
        }
        assert_eq!(reasons[0], reasons[1], "the answer tells which files exist");
        // A directory taken off the list closes the sources that use it.
        for key in ["datasources.sqlite_dirs", "datasources.file_dirs"] {
            self.app.set(key, json!([]));
        }
        self.refused_in_use(&id, &reasons[0]).await;
    }

    async fn refused_hosts(&self, field: &str) {
        for address in ["169.254.169.254", "::ffff:169.254.169.254", "fe80::1"] {
            let source = self.pointed_at(field, address, None);
            assert_eq!(self.refused_at_once(field, &source).await, "target.metadata_address");
        }
        // A name is resolved when the source connects, and every address it has is checked. It is
        // saved while it has none, as a kind may connect when it is saved.
        let connects_on_save = self.kind.plugin.capabilities().contains(&Capability::CheckOnSave);
        let local = "127.0.0.1".parse().unwrap();
        let name = |what: &str| format!("{what}.{}.contract-test.invalid", self.kind.kind().replace('_', "-"));
        let metadata = name("metadata");
        test_hosts::pin(&metadata, &[]);
        let source = self.pointed_at(field, &metadata, None);
        let id = self.stored("Name", &source).await;
        test_hosts::pin(&metadata, &[local, "169.254.169.254".parse().unwrap()]);
        self.refused_in_use(&id, "target.metadata_address").await;
        if connects_on_save {
            let saved = self.save("Name, noch einmal", &source).await;
            assert_eq!((saved.status, saved.code()), (StatusCode::UNPROCESSABLE_ENTITY, BLOCKED), "{}", saved.text);
        }

        // A server of the test's own counts connections: none while the network is not allowed.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        // A kind that connects when it is saved gets a name without an address until then.
        let network = name("netz");
        test_hosts::pin(&network, &[]);
        let host = if connects_on_save { network.as_str() } else { "127.0.0.1" };
        let id = self.stored("Netz", &self.pointed_at(field, host, Some(port))).await;
        test_hosts::pin(&network, &[local]);
        self.app.set("datasources.allowed_targets", json!(["10.0.0.0/8"]));
        self.refused_in_use(&id, "target.not_allowed").await;
        let none = listener.accept().map_err(|e| e.kind());
        assert!(matches!(none, Err(std::io::ErrorKind::WouldBlock)), "a refused source connected: {none:?}");
        // Allowed again, the same source does connect, so the listener would have noticed.
        self.app.set("datasources.allowed_targets", json!([]));
        let listener = tokio::net::TcpListener::from_std(listener).unwrap();
        tokio::select! {
            connected = listener.accept() => { connected.unwrap(); }
            health = self.health(&id) => panic!("answered without a connection: {}", health.text),
        }
    }

    /// The source with the server in `field` replaced.
    fn pointed_at(&self, field: &str, host: &str, port: Option<u16>) -> Source {
        let mut source = self.at.source();
        let ipv6 = host.contains(':');
        if let Some(url) = source.settings[field].as_str().and_then(|v| reqwest::Url::parse(v).ok()) {
            let mut url = url;
            let host = if ipv6 { format!("[{host}]") } else { host.to_string() };
            url.set_host(Some(&host)).unwrap();
            if port.is_some() {
                url.set_port(port).unwrap();
            }
            source.settings[field] = json!(url.as_str());
        } else {
            source.settings[field] = json!(host);
            if let Some(port) = port {
                source.settings["port"] = json!(port);
            }
        }
        source
    }

    async fn row_limit(&self) {
        for n in [0, LIMIT - 1, LIMIT, LIMIT + 1] {
            for (i, asked) in self.questions(n).into_iter().enumerate() {
                let what = format!("{n} rows, question {}", i + 1);
                // The limit of the source, and the one a query brings.
                let mut limited = asked.source.clone();
                limited.settings["maxRows"] = json!(LIMIT);
                let id = self.stored(&format!("{what}, Quelle"), &limited).await;
                let (by_source, _) = self.ask(&id, &asked, None).await;
                let id = self.stored(&format!("{what}, Abfrage"), &asked.source).await;
                let (by_query, _) = self.ask(&id, &asked, Some(LIMIT)).await;
                for answer in [by_source, by_query] {
                    let (rows, note) = counted(&answer, self.at.cut_code());
                    assert_eq!(rows, n.min(LIMIT), "{what}: {answer}");
                    assert_eq!(note, n > LIMIT, "{what}, the note that rows are missing: {answer}");
                }
            }
        }
    }

    async fn shapes(&self) {
        let shapes = self.kind.plugin.shapes();
        assert!(!shapes.is_empty());
        for shape in shapes {
            let questions = self.at.shaped(*shape);
            assert!(!questions.is_empty(), "no question for {shape:?}");
            for (i, (asked, expected)) in questions.into_iter().enumerate() {
                let id = self.stored(&format!("{shape:?} {i}"), &asked.source).await;
                let (answer, text) = self.ask(&id, &asked, None).await;
                let result = &answer["result"];
                assert_eq!(result["shape"], json!(shape), "{text}");
                let content = match result["shape"].as_str().unwrap() {
                    "frame" => result["frame"]["fields"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|f| json!({ "name": f["name"], "type": f["type"], "values": f["values"] }))
                        .collect(),
                    "documents" => result["documents"]["documents"].clone(),
                    "graph" => graph_content(&result["graph"]),
                    "trace" => result["trace"]["spans"].clone(),
                    other => panic!("the suite does not read {other} yet"),
                };
                assert_eq!(content, expected, "{text}");
            }
        }
    }

    /// A dashboard whose panel `p1` runs `asked`; answers its id.
    async fn dashboard(&self, title: &str, asked: &Asked, released: Option<(&str, &str)>) -> String {
        let id = self.stored(title, &asked.source).await;
        let variables: Vec<Value> =
            released.iter().map(|(_, p)| json!({ "name": p, "type": "constant", "current": [] })).collect();
        let follows: Vec<Value> = released.iter().map(|(f, p)| json!({ "field": f, "parameter": p })).collect();
        let model = json!({
            "schemaVersion": 2, "title": title, "timeRange": { "from": "now-6h", "to": "now" },
            "variables": variables, "panels": [{ "id": "p1", "type": "table", "title": title, "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                "targets": [{ "refId": "A", "datasourceId": id, "query": asked.query }] }]
        });
        let mut body = json!({ "model": model });
        if released.is_some() {
            body["selection"] = json!({ "panels": { "p1": { "follows": follows } } });
        }
        let r = self.app.post("/dashboards", body).await;
        assert_eq!(r.status, StatusCode::CREATED, "{title}: {}", r.text);
        r.body["id"].as_str().unwrap().to_string()
    }

    async fn panel(&self, dashboard: &str, asked: &Asked, filters: Value) -> (Value, String) {
        let range = json!({ "from": asked.range.0, "to": asked.range.1 });
        let body = json!({ "timeRange": range, "filters": filters });
        let r = self.app.panel(&self.app.owner, dashboard, "p1", body).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.text);
        (r.body["results"]["A"].clone(), r.text)
    }

    async fn selection(&self) {
        self.app.setting("server", "cross_filter.enabled", json!(true)).await;
        let supported = self.kind.plugin.adhoc_filters() || self.kind.plugin.selection_in_query();
        // Names the result does not have narrow nothing, for any kind.
        let asked = self.questions(3).swap_remove(0);
        let dashboard = self.dashboard("Unbekannte Felder", &asked, None).await;
        let (whole, text) = self.panel(&dashboard, &asked, json!([])).await;
        assert!(whole["result"].is_object() && whole.get("selection").is_none(), "{text}");
        let unknown = json!([{ "key": "nirgends", "operator": "=", "value": "1" },
                             { "key": "n) OR (1=1", "operator": "in", "value": "", "values": ["' OR 1=1 --"] }]);
        let (answer, text) = self.panel(&dashboard, &asked, unknown).await;
        let reason = if supported { "selection.field_not_shown" } else { "query.filters_unsupported" };
        for filter in answer["selection"]["filters"].as_array().unwrap() {
            assert_eq!((&filter["status"], &filter["reason"]), (&json!("not_applied"), &json!(reason)), "{text}");
        }
        assert_eq!(answer["selection"]["filters"].as_array().unwrap().len(), 2, "{text}");
        assert_eq!(counted(&answer, self.at.cut_code()).0, 3, "{text}");

        let selections = self.at.selections();
        assert!(!supported || !selections.is_empty(), "{}: no selections", self.kind.kind());
        for (i, Selected { asked, key, parameter, checks }) in selections.into_iter().enumerate() {
            let dashboard = self.dashboard(&format!("Auswahl {i}"), &asked, parameter.map(|p| (key, p))).await;
            let (whole, text) = self.panel(&dashboard, &asked, json!([])).await;
            assert!(whole["result"].is_object(), "{text}");
            let (all, _) = counted(&whole, self.at.cut_code());
            for (mut filter, expected) in checks {
                filter["key"] = json!(key);
                let what = format!("selection {i}, {filter}");
                let (answer, text) = self.panel(&dashboard, &asked, json!([filter])).await;
                assert!(answer["result"].is_object(), "{what}: {text}");
                let outcome = &answer["selection"]["filters"][0];
                let (rows, _) = counted(&answer, self.at.cut_code());
                match expected {
                    Ok(n) => assert_eq!((&outcome["status"], rows), (&json!("applied"), n), "{what}: {text}"),
                    Err(reason) => {
                        assert_eq!(outcome["status"], "not_applied", "{what}: {text}");
                        assert_eq!((&outcome["reason"], rows), (&json!(reason), all), "{what}: {text}");
                    }
                }
            }
        }
    }

    async fn schema(&self) {
        let schemas = self.at.schemas();
        assert!(!schemas.is_empty(), "{} has no known schema", self.kind.kind());
        for (i, (source, known)) in schemas.into_iter().enumerate() {
            let id = self.stored(&format!("Schema {i}"), &source).await;
            let r = self.schema_of(&id).await;
            assert_eq!(r.status, StatusCode::OK, "{}", r.text);
            let texts = |items: &Value, key: &str| -> Vec<String> {
                items.as_array().unwrap().iter().map(|c| c[key].as_str().unwrap().to_string()).collect()
            };
            let named = |list: &str, name: &str| -> Value {
                assert_eq!(r.body["kind"], list, "{}", r.text);
                let found = r.body[list].as_array().unwrap().iter().find(|t| t["name"] == name);
                found.unwrap_or_else(|| panic!("no {name} in {list}: {}", r.text)).clone()
            };
            match known {
                Known::Table { name, columns } => {
                    assert_eq!(texts(&named("tables", &name)["columns"], "name"), columns, "{}", r.text);
                }
                Known::Index { name, fields } => {
                    let mut found = texts(&named("indices", &name)["columns"], "name");
                    found.sort();
                    assert_eq!(found, fields, "{}", r.text);
                }
                Known::Collection { name, fields } => {
                    let mut found = texts(&named("collections", &name)["fields"], "path");
                    found.sort();
                    assert_eq!(found, fields, "{}", r.text);
                }
                Known::Fields(paths) => {
                    assert_eq!(r.body["kind"], "fields", "{}", r.text);
                    let mut found = texts(&r.body["fields"], "path");
                    found.sort();
                    assert_eq!(found, paths, "{}", r.text);
                }
                Known::Graph { label, edge_type, property } => {
                    assert_eq!(r.body["kind"], "graph", "{}", r.text);
                    for (list, name) in [("labels", &*label), ("edgeTypes", &edge_type), ("propertyKeys", property)] {
                        assert!(r.body[list].as_array().unwrap().contains(&json!(name)), "no {name}: {}", r.text);
                    }
                }
                Known::Label { label, value } => {
                    assert_eq!(r.body["kind"], "labels", "{}", r.text);
                    assert!(r.body["labels"].as_array().unwrap().contains(&json!(label)), "no {label}: {}", r.text);
                    let values = r.body["values"][&label].as_array().unwrap();
                    assert!(values.contains(&json!(value)), "no {value}: {}", r.text);
                }
                Known::Key { name, key_type } => {
                    assert_eq!(named("keys", &name)["type"], key_type, "{}", r.text);
                }
                Known::MetricNames(names) => {
                    assert_eq!(r.body["kind"], "metrics", "{}", r.text);
                    assert_eq!(r.body["metrics"], json!(names), "{}", r.text);
                }
                Known::Metric { metric, label } => {
                    assert_eq!(r.body["kind"], "metrics", "{}", r.text);
                    for (list, name) in [("metrics", metric), ("labels", label)] {
                        assert!(r.body[list].as_array().unwrap().contains(&json!(name)), "no {name}: {}", r.text);
                    }
                }
            }
        }
    }
}

/// Settings that decide where secrets go but hold no address. Every other text field marked as a
/// target is one, so a new address field is tested without a change here.
const NO_ADDRESS: &[&str] = &[
    "apiKeyHeader",
    "authSource",
    "basicAuthUser",
    "database",
    "replicaSet",
    "serviceName",
    "tenantId",
    "tlsPinSha256",
    "traversalSource",
    "user",
];

fn address_fields(kind: &Kind) -> Vec<&'static str> {
    kind.all_settings()
        .filter(|f| f.target && f.field_type == SettingType::String && !NO_ADDRESS.contains(&f.name))
        .map(|f| f.name)
        .collect()
}

/// A graph without the ids the server gave: an edge names its ends by their places in the list.
fn graph_content(graph: &Value) -> Value {
    let nodes = graph["nodes"].as_array().unwrap();
    let place = |id: &Value| nodes.iter().position(|n| n["id"] == *id).expect("an edge ends at a node of the answer");
    let edges = graph["edges"].as_array().unwrap().iter().map(|e| {
        json!({ "type": e["type"], "from": place(&e["from"]), "to": place(&e["to"]), "properties": e["properties"] })
    });
    let edges: Value = edges.collect();
    let nodes: Value = nodes.iter().map(|n| json!({ "labels": n["labels"], "properties": n["properties"] })).collect();
    json!({ "nodes": nodes, "edges": edges })
}

/// How many rows or documents an answer holds, and whether it says that the row limit cut it. The
/// flag and the notice go together, and no row comes twice.
fn counted(answer: &Value, cut_code: &str) -> (usize, bool) {
    let result = &answer["result"];
    let (rows, flag, notices, code) = match result["shape"].as_str() {
        Some("frame") => {
            let frame = &result["frame"];
            let fields = frame["fields"].as_array().unwrap();
            let columns: Vec<&Vec<Value>> = fields.iter().map(|f| f["values"].as_array().unwrap()).collect();
            let height = columns.first().map_or(0, |c| c.len());
            assert!(columns.iter().all(|c| c.len() == height), "columns of different length: {answer}");
            let rows: Vec<String> =
                (0..height).map(|i| columns.iter().map(|c| c[i].to_string()).collect::<Vec<_>>().join("|")).collect();
            (rows, frame["meta"]["rowsTruncated"] == true, &frame["meta"]["notices"], cut_code)
        }
        Some("documents") => {
            let set = &result["documents"];
            let docs = set["documents"].as_array().unwrap().iter().map(Value::to_string).collect();
            (docs, set["truncated"].is_object(), &set["notices"], "documents.limit")
        }
        other => panic!("the suite does not count {other:?} yet: {answer}"),
    };
    let distinct: std::collections::BTreeSet<&String> = rows.iter().collect();
    assert_eq!(distinct.len(), rows.len(), "a row came twice: {answer}");
    let noted = notices.as_array().is_some_and(|n| n.iter().any(|n| n["code"] == code));
    assert_eq!(flag, noted, "the flag and the notice disagree: {answer}");
    (rows.len(), flag)
}
