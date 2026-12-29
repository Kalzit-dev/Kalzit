//! ArangoDB. The fake server of the kind's own tests answers what a test tells it, so these cases
//! need the real server of the full run, except the one that must not reach any. Each test makes a
//! database with a login of its own, which may only read.

use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{
    Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Source, T, WrongLogin, as_admin, documents,
    encoded_login, without_login,
};
use crate::shapes::Shape;

pub(super) struct ArangoDb;

struct Database {
    /// The address with the administrator's login; `None` where no server is needed.
    admin: Option<Url>,
    url: String,
    name: String,
    user: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

async fn call(admin: &Url, method: Method, path: &str, body: Value) {
    let (status, answer) = as_admin(admin, method, path, &body).await;
    assert!(status.is_success() && answer["error"] != true, "{path}: {status}: {answer}");
}

#[async_trait::async_trait(?Send)]
impl Adapter for ArangoDb {
    fn kind(&self) -> &'static str {
        "arangodb"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real ArangoDB")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        let (name, user) = (format!("kalzit_contract_{id}"), format!("leser_{id}"));
        let Some(admin) = server else {
            return Box::new(Database { admin: None, url: "http://127.0.0.1:8529".into(), name, user });
        };
        call(&admin, Method::POST, "_api/database", json!({ "name": name })).await;
        let api = format!("_db/{name}/_api");
        let numbers: Vec<Value> = (1..=20).map(|n| json!({ "n": n })).collect();
        let countries = json!([
            { "_key": "at", "name": "Österreich", "hoehe": 12.5, "einwohner": 9_007_199_254_740_993_i64 },
            { "_key": "ch", "name": "Schweiz", "hoehe": 7.25 }
        ]);
        let beside = json!([{ "_key": "1", "_from": "laender/at", "_to": "laender/ch", "km": 3 }]);
        // Type 2 holds documents, type 3 edges.
        for (collection, kind, content) in
            [("orte", 2, documents()), ("zahlen", 2, json!(numbers)), ("laender", 2, countries), ("neben", 3, beside)]
        {
            call(&admin, Method::POST, &format!("{api}/collection"), json!({ "name": collection, "type": kind })).await;
            // An array of documents is answered with success even when one of them was refused.
            let path = format!("{api}/document/{collection}");
            let (status, answer) = as_admin(&admin, Method::POST, &path, &content).await;
            let stored = answer.as_array().is_some_and(|a| a.iter().all(|d| d["_id"].is_string()));
            assert!(status.is_success() && stored, "{collection}: {status}: {answer}");
        }
        call(&admin, Method::POST, "_api/user", json!({ "user": user, "passwd": PASSWORD })).await;
        call(&admin, Method::PUT, &format!("_api/user/{user}/database/{name}"), json!({ "grant": "ro" })).await;
        Box::new(Database { url: without_login(&admin), admin: Some(admin), name, user })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "url": self.url, "database": self.name, "user": self.user }),
            secrets: json!({ "password": password }),
        }
    }

    fn asked(&self, aql: String) -> Asked {
        Asked { source: self.source(), query: json!({ "aql": aql }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("ArangoDB".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded_login(&self.user, WRONG)],
            refusal: "not authorized",
        })
    }

    /// Whole documents, and single values.
    fn rows(&self, n: usize) -> Vec<Asked> {
        ["z", "z.n"].map(|what| self.asked(format!("FOR z IN zahlen FILTER z.n <= {n} SORT z.n RETURN {what}"))).into()
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        if shape == Shape::Documents {
            let aql = "FOR o IN orte SORT o.lage.hoehe DESC RETURN UNSET(o, '_id', '_key', '_rev')";
            return vec![(self.asked(aql.into()), documents())];
        }
        let graph = json!({
            "nodes": [
                { "labels": ["laender"], "properties": { "_key": "at", "name": "Österreich", "hoehe": 12.5,
                    "einwohner": { "$type": "int64", "value": "9007199254740993" } } },
                { "labels": ["laender"], "properties": { "_key": "ch", "name": "Schweiz", "hoehe": 7.25 } }
            ],
            "edges": [{ "type": "neben", "from": 0, "to": 1, "properties": { "_key": "1", "km": 3 } }]
        });
        // A path, and the same edge with its ends.
        let path = "FOR v, e, p IN 1..1 OUTBOUND 'laender/at' neben RETURN p";
        let edge = "FOR e IN neben RETURN [DOCUMENT(e._from), DOCUMENT(e._to), e]";
        [path, edge].map(|aql| (self.asked(aql.into()), graph.clone())).into()
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let (label, edge_type) = ("laender".into(), "neben".into());
        vec![(self.source(), Known::Graph { label, edge_type, property: "einwohner" })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        call(admin, Method::DELETE, &format!("_api/user/{}", self.user), Value::Null).await;
        call(admin, Method::DELETE, &format!("_api/database/{}", self.name), Value::Null).await;
    }
}
