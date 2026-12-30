//! Redis: a small server in the gate that knows the questions below, a real one in the full run. Both
//! hold the same keys. Each test makes keys and, on the real server, a login of its own, which may
//! only read.

use std::sync::Arc;

use reqwest::Url;
use serde_json::{Value, json};
use tokio::io::{AsyncWriteExt, BufStream};
use tokio::net::{TcpListener, TcpStream};

use super::{Adapter, Asked, Endpoint, Known, Param, RANGE, Source, T, WrongLogin, documents};
use crate::datasources::redis::resp::{self, Reply};
use crate::shapes::Shape;

pub(super) struct Redis;

struct Server {
    /// The administrator's address; `None` for the fake.
    admin: Option<Url>,
    host: String,
    port: u16,
    names: Names,
}

/// The names one test makes on the server.
#[derive(Clone)]
struct Names {
    user: String,
    /// A sorted set with the members "Zahl 1" to "Zahl 20", each with its number as the score.
    numbers: String,
    /// A stream of 20 entries, all of the same time.
    entries: String,
    /// A sorted set of two places and their heights.
    heights: String,
    /// A JSON document: the list of `documents`.
    places: String,
}

const PASSWORD: &str = "Richtig-4711";
const WRONG: &str = "Falsch-0815-geheim";
const NUMBERED: usize = 20;
/// The time of the stream's entries, which their ids begin with.
const START: i64 = 1_700_000_040_000;

impl Names {
    fn new() -> Names {
        let id = uuid::Uuid::now_v7().simple().to_string();
        // The end of the id is random, its start is the time, which tests started together share.
        let named = |name: &str| format!("{name}_{}", &id[id.len() - 12..]);
        Names {
            user: named("leser"),
            numbers: named("zahlen"),
            entries: named("ereignisse"),
            heights: named("hoehen"),
            places: named("orte"),
        }
    }
}

/// One connection of the administrator, for commands Kalzit never sends.
struct Admin(BufStream<TcpStream>);

impl Admin {
    async fn connect(url: &Url) -> Admin {
        let host = url.host_str().unwrap().trim_matches(['[', ']']);
        let socket = TcpStream::connect((host, url.port().unwrap_or(6379))).await.unwrap();
        let mut admin = Admin(BufStream::new(socket));
        if let Some(password) = url.password() {
            let user = if url.username().is_empty() { "default" } else { url.username() };
            admin.run(&["AUTH", user, password]).await;
        }
        admin
    }

    /// Runs a command, which must succeed.
    async fn run(&mut self, command: &[&str]) {
        let sent: Vec<Vec<u8>> = command.iter().map(|word| word.as_bytes().to_vec()).collect();
        self.0.write_all(&resp::encode(&sent)).await.unwrap();
        self.0.flush().await.unwrap();
        let reply = resp::read(&mut self.0, &mut (1 << 20)).await.unwrap();
        assert!(!matches!(reply, Reply::Error(_)), "{command:?}: {reply:?}");
    }
}

/// A reply as the fake writes it.
fn written(reply: &Reply) -> Vec<u8> {
    match reply {
        Reply::Status(s) => format!("+{s}\r\n").into_bytes(),
        Reply::Error(e) => format!("-{e}\r\n").into_bytes(),
        Reply::Int(i) => format!(":{i}\r\n").into_bytes(),
        Reply::Nil => b"$-1\r\n".to_vec(),
        Reply::Bulk(b) => [format!("${}\r\n", b.len()).as_bytes(), b, b"\r\n"].concat(),
        Reply::Array(items) => {
            let mut out = format!("*{}\r\n", items.len()).into_bytes();
            out.extend(items.iter().flat_map(written));
            out
        }
    }
}

fn bulk(text: &str) -> Reply {
    Reply::Bulk(text.as_bytes().to_vec())
}

fn bulks(texts: &[&str]) -> Reply {
    Reply::Array(texts.iter().map(|text| bulk(text)).collect())
}

/// The fake's answer to one command.
fn answer(names: &Names, command: &[&str]) -> Reply {
    match command {
        ["AUTH", user, PASSWORD] if *user == names.user => Reply::Status("OK".into()),
        ["AUTH", ..] => Reply::Error("WRONGPASS invalid username-password pair or user is disabled.".into()),
        ["INFO", "server"] => bulk("# Server\r\nredis_version:8.2.1\r\n"),
        ["SCAN", "0", "COUNT", _] => {
            Reply::Array(vec![bulk("0"), bulks(&[&names.numbers, &names.entries, &names.heights, &names.places])])
        }
        ["TYPE", key] if *key == names.entries => Reply::Status("stream".into()),
        ["TYPE", key] if *key == names.places => Reply::Status("ReJSON-RL".into()),
        ["TYPE", _] => Reply::Status("zset".into()),
        ["ZRANGEBYSCORE", key, "1", to] if *key == names.numbers => {
            Reply::Array((1..=to.parse().unwrap()).map(|n: usize| bulk(&format!("Zahl {n}"))).collect())
        }
        ["ZRANGE", key, "0", "-1", "WITHSCORES"] if *key == names.heights => {
            bulks(&["Schweiz", "7.25", "Österreich", "12.5"])
        }
        ["XRANGE", key, "-", to] if *key == names.entries => {
            let last: usize = to.strip_prefix(&format!("{START}-")).unwrap().parse().unwrap();
            let entry = |n: usize| Reply::Array(vec![bulk(&format!("{START}-{n}")), bulks(&["ort", "Österreich"])]);
            Reply::Array((1..=last).map(entry).collect())
        }
        ["JSON.GET", key, "$[*]"] if *key == names.places => bulk(&documents().to_string()),
        other => panic!("an unexpected command: {other:?}"),
    }
}

async fn fake(names: &Names) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let names = Arc::new(names.clone());
    tokio::spawn(async move {
        loop {
            let (socket, _) = listener.accept().await.unwrap();
            let names = names.clone();
            tokio::spawn(async move {
                let mut socket = BufStream::new(socket);
                // Until Kalzit closes the connection.
                while let Ok(Reply::Array(command)) = resp::read(&mut socket, &mut (1 << 20)).await {
                    let command: Vec<String> = command.iter().map(|word| word.text().unwrap()).collect();
                    let command: Vec<&str> = command.iter().map(String::as_str).collect();
                    socket.write_all(&written(&answer(&names, &command))).await.unwrap();
                    socket.flush().await.unwrap();
                }
            });
        }
    });
    port
}

#[async_trait::async_trait(?Send)]
impl Adapter for Redis {
    fn kind(&self) -> &'static str {
        "redis"
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let names = Names::new();
        let Some(url) = server else {
            return Box::new(Server { admin: None, host: "127.0.0.1".into(), port: fake(&names).await, names });
        };
        let mut admin = Admin::connect(&url).await;
        for n in 1..=NUMBERED {
            admin.run(&["ZADD", &names.numbers, &n.to_string(), &format!("Zahl {n}")]).await;
            admin.run(&["XADD", &names.entries, &format!("{START}-{n}"), "ort", "Österreich"]).await;
        }
        admin.run(&["ZADD", &names.heights, "12.5", "Österreich", "7.25", "Schweiz"]).await;
        admin.run(&["JSON.SET", &names.places, "$", &documents().to_string()]).await;
        let password = format!(">{PASSWORD}");
        let mut login = vec!["ACL", "SETUSER", &names.user, "reset", "on", &password, "~*"];
        login.extend(["-@all", "+@read", "-@dangerous", "+ping", "+info", "+select"]);
        admin.run(&login).await;
        let host = url.host_str().unwrap().trim_matches(['[', ']']).to_string();
        let port = url.port().unwrap_or(6379);
        Box::new(Server { admin: Some(url), host, port, names })
    }
}

impl Server {
    fn with_password(&self, password: &str) -> Source {
        Source {
            settings: json!({ "host": self.host, "port": self.port, "user": self.names.user }),
            secrets: json!({ "password": password }),
        }
    }

    fn asked(&self, command: String) -> Asked {
        Asked { source: self.source(), query: json!({ "command": command }), range: RANGE }
    }

    /// The first `n` entries of the stream.
    fn entries(&self, n: usize) -> Asked {
        self.asked(format!("XRANGE {} - {START}-{n}", self.names.entries))
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Server {
    fn source(&self) -> Source {
        self.with_password(PASSWORD)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("Redis".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        Some(WrongLogin { source: self.with_password(WRONG), forms: vec![WRONG.into()], refusal: "WRONGPASS" })
    }

    /// A table and documents.
    fn rows(&self, n: usize) -> Vec<Asked> {
        vec![self.asked(format!("ZRANGEBYSCORE {} 1 {n}", self.names.numbers)), self.entries(n)]
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        if shape == Shape::Frame {
            let fields = json!([
                { "name": "member", "type": "string", "values": ["Schweiz", "Österreich"] },
                { "name": "score", "type": "number", "values": [7.25, 12.5] }
            ]);
            return vec![(self.asked(format!("ZRANGE {} 0 -1 WITHSCORES", self.names.heights)), fields)];
        }
        let entry = |n: usize| json!({ "_id": format!("{START}-{n}"), "_time": START, "ort": "Österreich" });
        vec![
            (self.entries(2), json!([entry(1), entry(2)])),
            (self.asked(format!("JSON.GET {} $[*]", self.names.places)), documents()),
        ]
    }

    /// The schema lists at most 1,000 keys. The server of the full run starts empty and holds far
    /// fewer; on one with more, these may be missing.
    fn schemas(&self) -> Vec<(Source, Known)> {
        let key = |name: &str, key_type| (self.source(), Known::Key { name: name.into(), key_type });
        vec![key(&self.names.entries, "stream"), key(&self.names.places, "ReJSON-RL")]
    }

    async fn stop(&self) {
        let Some(url) = &self.admin else { return };
        let mut admin = Admin::connect(url).await;
        let Names { user, numbers, entries, heights, places } = &self.names;
        admin.run(&["DEL", numbers, entries, heights, places]).await;
        admin.run(&["ACL", "DELUSER", user]).await;
    }
}
