//! Couchbase. The fake query service of the kind's own tests answers what a test tells it, so these
//! cases need the real server of the full run, except the one that must not reach any. Each test
//! makes a scope of its own in the bucket `kalzit` (.github/couchbase/setup.sh).
//!
//! The Community Edition has no role that reads the data of a bucket and nothing more, so the cases
//! sign in as the administrator, which the source has to allow.

use std::time::Duration;

use reqwest::{Method, StatusCode, Url};
use serde_json::{Value, json};

use super::{
    Adapter, Asked, Case, DOCUMENT_FIELDS, Endpoint, Known, Mode, Param, RANGE, Source, T, WrongLogin, as_admin,
    documents, encoded_login, without_login,
};
use crate::shapes::Shape;

pub(super) struct Couchbase;

struct Scope {
    /// The address with the administrator's login; `None` where no server is needed.
    admin: Option<Url>,
    url: String,
    user: String,
    password: String,
    name: String,
}

const WRONG: &str = "Falsch-0815-geheim";

async fn statement(admin: &Url, statement: &str) -> (StatusCode, Value) {
    as_admin(admin, Method::POST, "query/service", &json!({ "statement": statement })).await
}

/// Runs a statement until its results are the ones expected. A new collection is known to the query
/// service a moment after it was made, and a scan sees a document once it is on the disk. A statement
/// the service leaves unanswered, as it can do with one of several changes of the bucket's scopes at
/// the same time, is asked again; each one can be.
async fn until(admin: &Url, sql: &str, expected: Value) {
    let ready = async {
        loop {
            let Ok((_, answer)) = tokio::time::timeout(Duration::from_secs(10), statement(admin, sql)).await else {
                println!("Couchbase did not answer: {sql}");
                continue;
            };
            if answer["status"] == "success" && answer["results"] == expected {
                break;
            }
            println!("Couchbase is not ready: {sql}: {answer}");
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(60), ready).await.unwrap_or_else(|_| panic!("not in time: {sql}"));
}

#[async_trait::async_trait(?Send)]
impl Adapter for Couchbase {
    fn kind(&self) -> &'static str {
        "couchbase"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real Couchbase")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        // A scope's name has at most 30 characters; the end of the id is its random part.
        let id = uuid::Uuid::now_v7().simple().to_string();
        let name = format!("vertrag_{}", &id[12..]);
        let Some(admin) = server else {
            let (url, user) = ("http://127.0.0.1:8093".into(), "Administrator".into());
            return Box::new(Scope { admin: None, url, user, password: "Richtig-4711".into(), name });
        };
        let mut numbers: Vec<Value> = (1..=20).map(|n| json!({ "n": n })).collect();
        numbers.push(json!({ "einwohner": 9_007_199_254_740_993_i64 }));
        let made = statement(&admin, &format!("CREATE SCOPE kalzit.{name}")).await;
        assert_eq!(made.1["status"], "success", "{made:?}");
        for (collection, content) in [("orte", documents()), ("zahlen", json!(numbers))] {
            let keyspace = format!("kalzit.{name}.{collection}");
            // The scope, too, is known a moment after it was made.
            until(&admin, &format!("CREATE COLLECTION {keyspace} IF NOT EXISTS"), json!([])).await;
            let content = content.as_array().unwrap();
            until(&admin, &format!("SELECT RAW COUNT(*) FROM {keyspace}"), json!([0])).await;
            let values: Vec<String> = content.iter().zip(1..).map(|(d, i)| format!("VALUES (\"{i}\", {d})")).collect();
            let stored = statement(&admin, &format!("INSERT INTO {keyspace} (KEY, VALUE) {}", values.join(", "))).await;
            assert_eq!(stored.1["status"], "success", "{stored:?}");
            until(&admin, &format!("SELECT RAW COUNT(*) FROM {keyspace}"), json!([content.len()])).await;
        }
        let (user, password) = (admin.username().to_string(), admin.password().unwrap().to_string());
        Box::new(Scope { url: without_login(&admin), admin: Some(admin), user, password, name })
    }
}

impl Scope {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "url": self.url, "user": self.user, "bucket": "kalzit", "allowWriteCapableUser": true }),
            secrets: json!({ "password": password }),
        }
    }

    /// `query` with the collection it names in this test's own scope.
    fn asked(&self, query: String) -> Asked {
        let sqlpp = query.replace("FROM ", &format!("FROM kalzit.{}.", self.name));
        Asked { source: self.source(), query: json!({ "sqlpp": sqlpp }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Scope {
    fn source(&self) -> Source {
        self.with_password(&self.password)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        let params = vec![
            ("engine", Param::Is("Couchbase".into())),
            ("version", Param::Version),
            ("privileges", Param::Is("admin".into())),
        ];
        ("health.connected_write_capable", params)
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin {
            source: self.with_password(WRONG),
            forms: vec![WRONG.into(), encoded_login(&self.user, WRONG)],
            refusal: "401",
        })
    }

    /// Objects, and single values.
    fn rows(&self, n: usize) -> Vec<Asked> {
        ["z.n", "RAW z.n"]
            .map(|what| self.asked(format!("SELECT {what} FROM zahlen AS z WHERE z.n <= {n} ORDER BY z.n")))
            .into()
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let large = json!([{ "einwohner": { "$type": "int64", "value": "9007199254740993" } }]);
        vec![
            (self.asked("SELECT RAW o FROM orte AS o ORDER BY o.lage.hoehe DESC".into()), documents()),
            (self.asked("SELECT z.einwohner FROM zahlen AS z WHERE z.einwohner IS NOT MISSING".into()), large),
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let name = format!("kalzit.{}.orte", self.name);
        vec![(self.source(), Known::Collection { name, fields: DOCUMENT_FIELDS.to_vec() })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        let dropped = statement(admin, &format!("DROP SCOPE kalzit.{}", self.name)).await;
        assert_eq!(dropped.1["status"], "success", "{dropped:?}");
    }
}
