//! Gremlin Server. The fake server of the kind's own tests answers what a test tells it, so these
//! cases need the real servers of the full run, except the one that must not reach any. They serve
//! TinkerPop's "modern" toy graph and nothing is written to them: one without a login, and one whose
//! address holds the login.

use base64::Engine as _;
use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, RANGE, Source, T, WrongLogin, without_login};
use crate::shapes::Shape;

pub(super) struct Gremlin;

struct Server {
    url: String,
    login: Option<(String, String)>,
}

const WRONG: &str = "Falsch-0815-geheim";

#[async_trait::async_trait(?Send)]
impl Adapter for Gremlin {
    fn kind(&self) -> &'static str {
        "gremlin"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        match mode {
            Mode::Gate if case != Case::RefusedTargets => Some("needs a real Gremlin Server"),
            Mode::Real("gremlin") if case == Case::WrongLogin => Some("this server has no login"),
            _ => None,
        }
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let url = server.unwrap_or_else(|| Url::parse("ws://127.0.0.1:8182/gremlin").unwrap());
        let login = url.password().map(|password| (url.username().to_string(), password.to_string()));
        Box::new(Server { url: without_login(&url), login })
    }
}

impl Server {
    fn with_password(&self, password: Option<&str>) -> Source {
        let mut source = Source { settings: json!({ "url": self.url }), secrets: json!({}) };
        if let (Some((user, _)), Some(password)) = (&self.login, password) {
            source.settings["user"] = json!(user);
            source.secrets["password"] = json!(password);
        }
        source
    }

    fn asked(&self, gremlin: String) -> Asked {
        Asked { source: self.source(), query: json!({ "gremlin": gremlin }), range: RANGE }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(self.login.as_ref().map(|(_, password)| password.as_str()))
    }

    /// The protocol names no version.
    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Gremlin Server".into()))])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        let (user, _) = self.login.as_ref()?;
        let sent = base64::engine::general_purpose::STANDARD.encode(format!("\0{user}\0{WRONG}"));
        Some(WrongLogin {
            source: self.with_password(Some(WRONG)),
            forms: vec![WRONG.into(), sent],
            refusal: "Username and/or password are incorrect",
        })
    }

    /// Maps, and single values: the graph has six vertices, each with a name of its own.
    fn rows(&self, n: usize) -> Vec<Asked> {
        ["project('name').by('name')", "values('name')"]
            .map(|what| self.asked(format!("g.V().order().by('name').limit({n}).{what}")))
            .into()
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        if shape == Shape::Documents {
            let people = "g.V().has('age', gt(30)).order().by('age').project('name', 'age').by('name').by('age')";
            let large = json!([{ "value": { "$type": "int64", "value": "9007199254740993" } }]);
            return vec![
                (self.asked(people.into()), json!([{ "name": "josh", "age": 32 }, { "name": "peter", "age": 35 }])),
                (self.asked("g.inject(9007199254740993)".into()), large),
            ];
        }
        let graph = json!({
            "nodes": [
                { "labels": ["person"], "properties": { "name": "marko", "age": 29 } },
                { "labels": ["person"], "properties": { "name": "josh", "age": 32 } }
            ],
            "edges": [{ "type": "knows", "from": 0, "to": 1, "properties": { "weight": 1.0 } }]
        });
        let path = "g.V().has('name', 'marko').outE('knows').has('weight', 1.0).inV().path()";
        vec![(self.asked(path.into()), graph)]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let (label, edge_type) = ("software".into(), "created".into());
        vec![(self.source(), Known::Graph { label, edge_type, property: "lang" })]
    }
}
