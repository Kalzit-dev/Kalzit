//! Zabbix. The fake API of the kind's own tests answers what a test tells it, so these cases need the
//! real server of the full run, except the one that must not reach any. Each test makes a host with
//! items of its own, and a token that reads only them.

use std::time::Duration;

use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Source, T, WrongLogin, http, without_login};
use crate::shapes::Shape;

pub(super) struct Zabbix;

struct Server {
    /// `None` where no server is needed.
    admin: Option<Admin>,
    url: String,
    token: String,
    /// The end of every name this test makes on the server.
    suffix: String,
    /// The time in seconds just before the stored values.
    stored: i64,
    /// What `stop` deletes, in this order: the method and the id.
    made: Vec<(&'static str, String)>,
}

struct Admin {
    url: Url,
    session: String,
}

const PASSWORD: &str = "Richtig-Gelb-4711";
const WRONG: &str = "Falsch-0815-geheim";
/// The items: the key's beginning, Zabbix's type of value, and the values, one a second.
const HEIGHT: &str = "hoehe";
const PLACE: &str = "ort";
const PEOPLE: &str = "einwohner";
const NUMBERS: &str = "zahlen";

/// Calls one method of the API and answers its result, or the error as Zabbix words it.
async fn rpc(url: &Url, session: Option<&str>, method: &str, params: &Value) -> Result<Value, String> {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert("content-type", "application/json-rpc".parse().unwrap());
    if let Some(session) = session {
        headers.insert("authorization", format!("Bearer {session}").parse().unwrap());
    }
    let body = json!({ "jsonrpc": "2.0", "method": method, "params": params, "id": 1 }).to_string();
    let answer = http().send_with_body(Method::POST, url.clone(), headers, Some(body.into_bytes())).await.unwrap();
    let text = answer.text().await.unwrap();
    let mut answer: Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{method}: {e}: {text}"));
    match answer.get_mut("result") {
        Some(result) => Ok(result.take()),
        None => Err(answer["error"].to_string()),
    }
}

impl Admin {
    async fn sign_in(server: &Url) -> Self {
        let url = Url::parse(&without_login(server)).unwrap().join("api_jsonrpc.php").unwrap();
        let login = json!({ "username": server.username(), "password": server.password().unwrap() });
        let session = rpc(&url, None, "user.login", &login).await.unwrap_or_else(|e| panic!("user.login: {e}"));
        Self { url, session: session.as_str().unwrap().to_string() }
    }

    async fn call(&self, method: &str, params: Value) -> Value {
        rpc(&self.url, Some(&self.session), method, &params).await.unwrap_or_else(|e| panic!("{method}: {e}"))
    }

    /// Creates one object and answers its id, which stands under `ids` in the answer.
    async fn create(&self, method: &str, ids: &str, params: Value) -> String {
        self.call(method, params).await[ids][0].as_str().unwrap().to_string()
    }

    /// Stores the values, and waits until the API shows them. The server takes values only for items
    /// it has read into its cache, and writes them a moment later; so it is asked again for those it
    /// refused.
    async fn store(&self, item: &str, value_type: u8, values: &[Value], stored: i64) {
        let row = |(value, i): (&Value, i64)| json!({ "itemid": item, "value": value, "clock": stored + i, "ns": 0 });
        let mut open: Vec<Value> = values.iter().zip(1..).map(row).collect();
        // The API counts in text.
        let all = json!(values.len().to_string());
        let ready = async {
            loop {
                if !open.is_empty() {
                    let answer = self.call("history.push", json!(open)).await;
                    let refused = answer["data"].as_array().unwrap().iter().map(|d| d.get("error").is_some());
                    let refused: Vec<bool> = refused.collect();
                    let mut refused = refused.into_iter();
                    open.retain(|_| refused.next() != Some(false));
                }
                let asked = json!({ "history": value_type, "itemids": item, "countOutput": true });
                let count = self.call("history.get", asked).await;
                if open.is_empty() && count == all {
                    break;
                }
                println!("Zabbix is not ready: {count} stored, {} refused", open.len());
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(90), ready).await.expect("Zabbix had not stored the values in time");
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for Zabbix {
    fn kind(&self) -> &'static str {
        "zabbix"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        (mode == Mode::Gate && case != Case::RefusedTargets).then_some("needs a real Zabbix")
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let suffix = uuid::Uuid::now_v7().simple().to_string();
        let stored = chrono::Utc::now().timestamp() - 300;
        let Some(server) = server else {
            let url = "http://127.0.0.1:8080".into();
            return Box::new(Server { admin: None, url, token: WRONG.into(), suffix, stored, made: Vec::new() });
        };
        let admin = Admin::sign_in(&server).await;
        let name = format!("kalzit_{suffix}");
        let group = admin.create("hostgroup.create", "groupids", json!({ "name": name })).await;
        let host = json!({ "host": name, "groups": [{ "groupid": group }] });
        let host = admin.create("host.create", "hostids", host).await;
        let numbers: Vec<Value> = (1..=20).map(|n| json!(n)).collect();
        for (key, value_type, values) in [
            (HEIGHT, 0, vec![json!(12.5), json!(7.25)]),
            (PLACE, 4, vec![json!("Österreich"), json!("Schweiz")]),
            (PEOPLE, 3, vec![json!("1"), json!("9007199254740993")]),
            (NUMBERS, 3, numbers),
        ] {
            // Type 2 is a trapper item: it takes the values sent to it.
            let item = json!({ "hostid": host, "name": key, "key_": format!("{key}.{suffix}"), "type": 2,
                               "value_type": value_type });
            let item = admin.create("item.create", "itemids", item).await;
            admin.store(&item, value_type, &values, stored).await;
        }
        // Role 1 is Zabbix's own "User role"; permission 2 reads.
        let rights = json!({ "name": name, "hostgroup_rights": [{ "id": group, "permission": 2 }] });
        let users = admin.create("usergroup.create", "usrgrpids", rights).await;
        let user = json!({ "username": name, "passwd": PASSWORD, "roleid": "1", "usrgrps": [{ "usrgrpid": users }] });
        let user = admin.create("user.create", "userids", user).await;
        let token = admin.create("token.create", "tokenids", json!({ "name": name, "userid": user })).await;
        let token = admin.call("token.generate", json!([token])).await[0]["token"].as_str().unwrap().to_string();
        let made = vec![
            ("host.delete", host),
            ("user.delete", user),
            ("usergroup.delete", users),
            ("hostgroup.delete", group),
        ];
        Box::new(Server { url: without_login(&server), admin: Some(admin), token, suffix, stored, made })
    }
}

impl Server {
    fn with_token(&self, token: &str) -> Source {
        Source { settings: json!({ "url": self.url }), secrets: json!({ "apiToken": token }) }
    }

    /// The first `n` values of an item. The API reads up to the end of the range and with it.
    fn asked(&self, key: &str, n: usize) -> Asked {
        let from = if n == 0 { self.stored - 1 } else { self.stored + 1 };
        let query = json!({ "key": format!("{key}.{}", self.suffix) });
        Asked { source: self.source(), query, range: (from * 1000, (self.stored + n as i64) * 1000) }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_token(&self.token)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Zabbix".into())), ("version", Param::Version)])
    }

    /// Zabbix keeps the newest rows, so its notice has other words.
    fn cut_code(&self) -> &'static str {
        "zabbix.newest_rows"
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin { source: self.with_token(WRONG), forms: vec![WRONG.into()], refusal: "Session terminated" })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(NUMBERS, n)]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let field = |key: &str, kind: &str, values: Value| {
            let times = [1, 2].map(|i| (self.stored + i) * 1000);
            let time = json!({ "name": "time", "type": "time", "values": times });
            (self.asked(key, 2), json!([time, { "name": key, "type": kind, "values": values }]))
        };
        vec![
            field(HEIGHT, "number", json!([12.5, 7.25])),
            field(PLACE, "string", json!(["Österreich", "Schweiz"])),
            field(PEOPLE, "int64", json!(["1", "9007199254740993"])),
        ]
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        // The token reads this test's host only, so these are all the keys.
        let keys = [PEOPLE, HEIGHT, PLACE, NUMBERS].map(|key| format!("{key}.{}", self.suffix));
        vec![(self.source(), Known::MetricNames(keys.into()))]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        for (method, id) in &self.made {
            admin.call(method, json!([id])).await;
        }
    }
}
