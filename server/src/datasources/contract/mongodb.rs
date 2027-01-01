//! MongoDB. The small server of its router tests answers what a test tells it, so these cases need the
//! real server of the full run, except the one that must not reach any. Each test makes a database
//! with a login of its own.

use mongodb::Client;
use mongodb::bson::{Document, doc};
use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Selected, Source, T, WrongLogin, documents};
use crate::shapes::Shape;

pub(super) struct MongoDb;

struct Database {
    /// `None` where no server is needed.
    admin: Option<Client>,
    host: String,
    port: u16,
    name: String,
}

const USER: &str = "leser";
const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";

#[async_trait::async_trait(?Send)]
impl Adapter for MongoDb {
    fn kind(&self) -> &'static str {
        "mongodb"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real MongoDB")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let name = format!("kalzit_contract_{}", uuid::Uuid::now_v7().simple());
        let Some(url) = server else {
            return Box::new(Database { admin: None, host: "127.0.0.1".into(), port: 27017, name });
        };
        crate::http::ensure_crypto_provider();
        let admin = Client::with_uri_str(url.as_str()).await.unwrap();
        let db = admin.database(&name);
        let places: Vec<Document> = serde_json::from_value(documents()).unwrap();
        db.collection("orte").insert_many(places).await.unwrap();
        db.collection("zahlen").insert_many((1..=20).map(|n| doc! { "n": n })).await.unwrap();
        db.run_command(doc! { "createUser": USER, "pwd": PASSWORD, "roles": [{ "role": "read", "db": &name }] })
            .await
            .unwrap();
        Box::new(Database {
            admin: Some(admin),
            host: url.host_str().unwrap().to_string(),
            port: url.port().unwrap_or(27017),
            name,
        })
    }
}

impl Database {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "hosts": self.host, "port": self.port, "database": self.name, "user": USER }),
            secrets: json!({ "password": password }),
        }
    }

    fn asked(&self, query: Value) -> Asked {
        Asked { source: self.source(), query, range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("MongoDB".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into()],
            refusal: "Authentication failed",
        })
    }

    /// A find, and the same as a pipeline.
    fn rows(&self, n: usize) -> Vec<Asked> {
        let filter = json!({ "n": { "$lte": n } });
        let pipeline = json!([{ "$match": filter }, { "$sort": { "n": 1 } }]).to_string();
        vec![
            self.asked(json!({ "collection": "zahlen", "filter": filter.to_string(), "sort": "{\"n\": 1}" })),
            self.asked(json!({ "collection": "zahlen", "pipeline": pipeline })),
        ]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let find = json!({ "collection": "orte", "projection": "{\"_id\": 0}", "sort": "{\"lage.hoehe\": -1}" });
        vec![(self.asked(find), documents())]
    }

    fn selections(&self) -> Vec<Selected> {
        let list = |operator: &str, values: Value| json!({ "operator": operator, "value": "", "values": values });
        let piped = |stages: Value| self.asked(json!({ "collection": "orte", "pipeline": stages.to_string() }));
        let by_name = || {
            vec![
                (json!({ "operator": "=", "value": "Österreich" }), Ok(1)),
                (list("in", json!(["Österreich", "{\"$gt\": \"\"}"])), Ok(1)),
                (list("in", json!(["{\"$gt\": \"\"}", "$ort", "$$ROOT", "' || '1'=='1"])), Ok(0)),
                (list("in", json!([null])), Ok(1)),
                (list("not_in", json!(["Österreich"])), Ok(1)),
                (list("not_in", json!([null, "Österreich"])), Ok(0)),
                (json!({ "operator": "=~", "value": ".*" }), Err("query.filter_operator")),
            ]
        };
        vec![
            Selected {
                asked: self.asked(json!({ "collection": "orte", "filter": "{\"lage.hoehe\": {\"$gt\": 1}}" })),
                key: "ort",
                parameter: None,
                checks: by_name(),
            },
            Selected {
                asked: piped(json!([{ "$sort": { "ort": 1 } }, { "$project": { "ort": 1, "lage.hoehe": 1 } }])),
                key: "ort",
                parameter: None,
                checks: by_name(),
            },
            Selected {
                asked: piped(json!([{ "$sort": { "ort": 1 } }])),
                key: "lage.hoehe",
                parameter: None,
                checks: vec![
                    (list("between", json!(["7.25", "12.5"])), Ok(1)),
                    (
                        json!({ "operator": "between", "value": "", "values": ["7.25", "12.5"], "upperIncluded": true }),
                        Ok(2),
                    ),
                    (list("in", json!(["7.25"])), Ok(1)),
                ],
            },
            // Another field under this name.
            Selected {
                asked: piped(json!([{ "$project": { "ort": "gezeigt" } }])),
                key: "ort",
                parameter: None,
                checks: vec![(list("in", json!(["Österreich"])), Err("mongodb.filter_not_plain"))],
            },
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let fields = vec!["_id", "lage", "lage.hoehe", "lage.tags", "lage.tags[]", "ort"];
        vec![(self.source(), Known::Collection { name: "orte".into(), fields })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        let db = admin.database(&self.name);
        db.run_command(doc! { "dropUser": USER }).await.unwrap();
        db.drop().await.unwrap();
    }
}
