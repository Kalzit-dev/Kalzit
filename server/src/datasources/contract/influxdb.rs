//! InfluxDB 2 and 3, one kind that meets both servers. The cases need the real servers of the full
//! run, except the one that must not reach any. On InfluxDB 2 each test has a bucket and a token of
//! its own, which may only read it; InfluxDB 3 runs without logins there and allows five databases,
//! so the tests share one and each has tables of its own.

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderValue};
use reqwest::{Method, Url};
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, Endpoint, Known, Mode, Param, Source, T, WrongLogin, http};
use crate::shapes::Shape;

pub(super) struct InfluxDb;

struct Database {
    /// `None` where no server is needed.
    admin: Option<Admin>,
    url: String,
    /// InfluxDB 2; else 3.
    two: bool,
    organization: String,
    /// The database, or the bucket.
    database: String,
    /// The test's own token (InfluxDB 2).
    token: String,
    /// The first point's time.
    start: i64,
    /// The end of every name this test makes on the server.
    suffix: String,
}

/// What it takes to remove a test's data.
struct Admin {
    token: String,
    /// The paths below the server's address to delete.
    made: Vec<String>,
}

const WRONG: &str = "Falsch-0815-geheim";

/// One request as the administrator; answers the JSON of the answer, or null.
async fn send(method: Method, url: &str, token: &str, body: Option<String>) -> Value {
    let mut headers = HeaderMap::new();
    if !token.is_empty() {
        headers.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Token {token}")).unwrap());
    }
    let json = body.as_ref().is_some_and(|b| b.starts_with('{'));
    let kind = if json { "application/json" } else { "text/plain; charset=utf-8" };
    headers.insert(CONTENT_TYPE, HeaderValue::from_static(kind));
    let to = Url::parse(url).unwrap();
    let answer = http().send_with_body(method, to, headers, body.map(String::into_bytes)).await.unwrap();
    let ok = answer.status().is_success();
    let text = answer.text().await.unwrap();
    assert!(ok, "{url}: {text}");
    serde_json::from_str(&text).unwrap_or(Value::Null)
}

impl Database {
    /// The points as line protocol: numbers from 1 to 20, a second apart, and two places.
    fn points(&self) -> String {
        let (s, start) = (&self.suffix, self.start);
        let mut lines: Vec<String> = (1..=20).map(|n| format!("zahlen_{s} n={n}i {}", start + n * 1000)).collect();
        lines.push(format!("orte_{s} einwohner=9007199254740993i,hoehe=12.5,ort=\"Österreich\" {start}"));
        lines.push(format!("orte_{s} einwohner=2i,hoehe=7.25 {}", start + 1000));
        lines.join("\n")
    }

    /// Makes the test's bucket and token on InfluxDB 2.
    async fn own_bucket(&mut self, admin: &mut Admin) {
        let api = format!("{}api/v2", self.url);
        let orgs = send(Method::GET, &format!("{api}/orgs?org={}", self.organization), &admin.token, None).await;
        let org = orgs["orgs"][0]["id"].as_str().unwrap().to_string();
        self.database = format!("kalzit_{}", self.suffix);
        let bucket = json!({ "orgID": org, "name": self.database, "retentionRules": [] }).to_string();
        let bucket = send(Method::POST, &format!("{api}/buckets"), &admin.token, Some(bucket)).await;
        let id = bucket["id"].as_str().unwrap();
        let may_read = json!([{ "action": "read", "resource": { "type": "buckets", "id": id, "orgID": org } }]);
        let login = json!({ "orgID": org, "permissions": may_read }).to_string();
        let login = send(Method::POST, &format!("{api}/authorizations"), &admin.token, Some(login)).await;
        self.token = login["token"].as_str().unwrap().to_string();
        let login = login["id"].as_str().unwrap();
        admin.made = vec![format!("api/v2/authorizations/{login}"), format!("api/v2/buckets/{id}")];
    }
}

#[async_trait::async_trait(?Send)]
impl Adapter for InfluxDb {
    fn kind(&self) -> &'static str {
        "influxdb"
    }

    fn left_out(&self, case: Case, mode: Mode) -> Option<&'static str> {
        match mode {
            Mode::Gate if case != Case::RefusedTargets => Some("needs a real InfluxDB"),
            Mode::Real("influxdb3") if case == Case::WrongLogin => Some("the server of the full run has no login"),
            _ => None,
        }
    }

    async fn start(&self, _app: &T, server: Option<Url>) -> Box<dyn Endpoint> {
        let id = uuid::Uuid::now_v7().simple().to_string();
        let mut at = Database {
            admin: None,
            url: "http://127.0.0.1:8086/".into(),
            two: true,
            organization: "kalzit".into(),
            database: "kalzit".into(),
            token: "Richtig-4711".into(),
            start: (chrono::Utc::now().timestamp() - 3600) * 1000,
            // The end of the id is random, its start is the time, which tests started together share.
            suffix: id[id.len() - 12..].to_string(),
        };
        let Some(url) = server else { return Box::new(at) };
        // `http://<organization>:<token>@host/<bucket>` is InfluxDB 2, an address without a login 3.
        at.two = !url.username().is_empty();
        at.url = format!("http://{}:{}/", url.host_str().unwrap(), url.port().unwrap_or(8086));
        let mut admin = Admin { token: url.password().unwrap_or_default().to_string(), made: Vec::new() };
        let write = if at.two {
            at.organization = url.username().to_string();
            at.own_bucket(&mut admin).await;
            format!("api/v2/write?org={}&bucket={}&precision=ms", at.organization, at.database)
        } else {
            at.database = url.path().trim_start_matches('/').to_string();
            for table in ["zahlen", "orte"] {
                admin.made.push(format!("api/v3/configure/table?db={}&table={table}_{}", at.database, at.suffix));
            }
            format!("api/v3/write_lp?db={}&precision=millisecond", at.database)
        };
        send(Method::POST, &format!("{}{write}", at.url), &admin.token, Some(at.points())).await;
        at.admin = Some(admin);
        Box::new(at)
    }
}

impl Database {
    fn with_token(&self, token: &str) -> Source {
        if self.two {
            Source {
                settings: json!({ "url": self.url, "version": "v2", "organization": self.organization,
                                  "database": self.database }),
                secrets: json!({ "token": token }),
            }
        } else {
            let settings = json!({ "url": self.url, "version": "v3", "database": self.database });
            Source { settings, secrets: json!({}) }
        }
    }

    fn asked(&self, language: &str, text: String) -> Asked {
        let range = (self.start - 1000, self.start + 60_000);
        Asked { source: self.source(), query: json!({ language: text }), range }
    }

    /// A field of a measurement in Flux, with a further condition.
    fn flux(&self, measurement: &str, field: &str, condition: &str) -> Asked {
        let text = format!(
            "from(bucket: v.bucket) |> range(start: v.timeRangeStart, stop: v.timeRangeStop) \
             |> filter(fn: (r) => r._measurement == \"{measurement}_{}\" and r._field == \"{field}\"{condition})",
            self.suffix
        );
        self.asked("flux", text)
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Database {
    fn source(&self) -> Source {
        self.with_token(&self.token)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        ("health.connected", vec![("engine", Param::Is("InfluxDB".into())), ("version", Param::Version)])
    }

    fn wrong_login(&self) -> Option<WrongLogin> {
        self.two.then(|| WrongLogin {
            source: self.with_token(WRONG),
            forms: vec![WRONG.into()],
            refusal: "unauthorized access",
        })
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        let s = &self.suffix;
        let influxql = format!("SELECT n FROM zahlen_{s} WHERE $__timeFilter AND n <= {n}");
        let other = if self.two {
            self.flux("zahlen", "n", &format!(" and r._value <= {n}"))
        } else {
            self.asked("sql", format!("SELECT n FROM zahlen_{s} WHERE n <= {n} ORDER BY n"))
        };
        vec![other, self.asked("influxql", influxql)]
    }

    fn shaped(&self, _shape: Shape) -> Vec<(Asked, Value)> {
        let (s, start) = (&self.suffix, self.start);
        let time = json!({ "name": "time", "type": "time", "values": [start, start + 1000] });
        let population = json!(["9007199254740993", "2"]);
        // InfluxQL names a field after its measurement where there are several.
        let fields = |prefix: &str| {
            json!([
                time,
                { "name": format!("{prefix}einwohner"), "type": "int64", "values": population },
                { "name": format!("{prefix}hoehe"), "type": "number", "values": [12.5, 7.25] },
                { "name": format!("{prefix}ort"), "type": "string", "values": ["Österreich", null] }
            ])
        };
        let influxql = format!("SELECT einwohner, hoehe, ort FROM orte_{s} WHERE $__timeFilter");
        let mut out = vec![(self.asked("influxql", influxql), fields(&format!("orte_{s}.")))];
        if self.two {
            let whole = json!({ "name": format!("orte_{s}.einwohner"), "type": "int64", "values": population });
            let height = json!({ "name": format!("orte_{s}.hoehe"), "type": "number", "values": [12.5, 7.25] });
            out.push((self.flux("orte", "einwohner", ""), json!([time, whole])));
            out.push((self.flux("orte", "hoehe", ""), json!([time, height])));
        } else {
            let sql = format!("SELECT time, einwohner, hoehe, ort FROM orte_{s} ORDER BY time");
            out.push((self.asked("sql", sql), fields("")));
        }
        out
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let mut columns = vec!["einwohner", "hoehe", "ort"];
        if !self.two {
            columns.push("time");
        }
        vec![(self.source(), Known::Table { name: format!("orte_{}", self.suffix), columns })]
    }

    async fn stop(&self) {
        let Some(admin) = &self.admin else { return };
        for path in &admin.made {
            send(Method::DELETE, &format!("{}{path}", self.url), &admin.token, None).await;
        }
    }
}
