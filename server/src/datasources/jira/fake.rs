//! A Jira for tests that knows when each issue was created and resolved, and answers searches and
//! counts by the times in their JQL, read in the account's time zone as Jira reads them. It takes
//! the JQL Kalzit writes around a filter (`AND`, `OR`, brackets, comparisons of `created` and
//! `resolved`) and counts anything else, such as `project = SHOP`, as true. Paging, page sizes and
//! the count endpoints follow Atlassian's documentation (read 2026-12-27). A real Jira is not
//! behind it: how far Cloud's approximate counts are off is not shown by these tests.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use axum::http::{Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use chrono::{NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use serde_json::{Value, json};

/// When an issue was created and resolved, in Unix milliseconds.
pub type FakeIssue = (i64, Option<i64>);

/// A request as the fake saw it, and how many bytes it answered.
#[derive(Clone, Debug)]
pub struct Seen {
    pub path: String,
    pub body: Value,
    pub bytes: usize,
}

#[derive(Clone)]
pub struct Fake {
    pub cloud: bool,
    pub issues: Arc<Vec<FakeIssue>>,
    /// The account's time zone, in which JQL times are read.
    pub tz: Tz,
    /// The most issues one page holds, whatever is asked for.
    pub max_page: usize,
    /// The account may not count (Cloud).
    pub count_refused: bool,
    /// Counts of a JQL with this text fail.
    pub broken: Option<&'static str>,
    /// This many of the next requests that search or count are answered `429`.
    pub throttled: Arc<Mutex<usize>>,
    /// What every request takes before it is answered.
    pub latency: Duration,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl Fake {
    pub fn new(cloud: bool, tz: Tz, issues: Vec<FakeIssue>) -> Self {
        Self {
            cloud,
            issues: Arc::new(issues),
            tz,
            max_page: 1_000,
            count_refused: false,
            broken: None,
            throttled: Arc::default(),
            latency: Duration::ZERO,
            seen: Arc::default(),
        }
    }

    /// The requests that search or count.
    pub fn searches(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().iter().filter(|s| s.path.contains("/search")).cloned().collect()
    }

    fn time(&self, ms: i64) -> String {
        let at = Utc.timestamp_millis_opt(ms).unwrap().with_timezone(&self.tz);
        at.format("%Y-%m-%dT%H:%M:%S%.3f%z").to_string()
    }

    fn matching(&self, jql: &str) -> Vec<(usize, FakeIssue)> {
        let expr = parse(jql, self.tz);
        self.issues.iter().copied().enumerate().filter(|(_, i)| expr.holds(i)).collect()
    }

    fn answer(&self, path: &str, body: &Value) -> (StatusCode, Value) {
        let error = |status: StatusCode, text: &str| (status, json!({ "errorMessages": [text] }));
        if path.ends_with("/myself") {
            return (StatusCode::OK, json!({ "displayName": "Kalzit", "timeZone": self.tz.name() }));
        }
        if !path.contains("/search") {
            return error(StatusCode::NOT_FOUND, "no route");
        }
        let jql = body["jql"].as_str().unwrap();
        let count = path.ends_with("/search/approximate-count");
        if (count || body["maxResults"] == 0) && self.broken.is_some_and(|b| jql.contains(b)) {
            return error(StatusCode::INTERNAL_SERVER_ERROR, "the index is not available");
        }
        let found = self.matching(jql);
        if count {
            assert!(self.cloud, "Data Center has no approximate count");
            if self.count_refused {
                return error(StatusCode::FORBIDDEN, "not allowed");
            }
            return (StatusCode::OK, json!({ "count": found.len() }));
        }
        assert_eq!(self.cloud, path.ends_with("/search/jql"), "{path}");
        let size = (body["maxResults"].as_u64().unwrap() as usize).min(self.max_page);
        let start = if self.cloud {
            body["nextPageToken"].as_str().map_or(0, |t| t.trim_start_matches('p').parse().unwrap())
        } else {
            body["startAt"].as_u64().unwrap() as usize
        };
        let page: Vec<Value> = found
            .iter()
            .skip(start)
            .take(size)
            .map(|(n, (created, resolved))| {
                json!({ "id": format!("{}", 10_000 + n), "key": format!("SHOP-{n}"),
                    "expand": "operations,versionedRepresentations,editmeta,changelog,renderedFields",
                    "self": format!("https://jira.example/rest/api/3/issue/{}", 10_000 + n),
                    "fields": { "created": self.time(*created), "resolutiondate": resolved.map(|r| self.time(r)) } })
            })
            .collect();
        let end = start + page.len();
        let mut answer = json!({ "issues": page });
        if !self.cloud {
            answer["startAt"] = json!(start);
            answer["maxResults"] = json!(size);
            answer["total"] = json!(found.len());
        } else {
            answer["isLast"] = json!(end >= found.len());
            if end < found.len() {
                answer["nextPageToken"] = json!(format!("p{end}"));
            }
        }
        (StatusCode::OK, answer)
    }

    fn handle(&self, path: &str, body: &Value) -> Response {
        if path.contains("/search") {
            let mut left = self.throttled.lock().unwrap();
            if *left > 0 {
                *left -= 1;
                return (StatusCode::TOO_MANY_REQUESTS, [("retry-after", "1")], "slow down").into_response();
            }
        }
        let (status, answer) = self.answer(path, body);
        let text = answer.to_string();
        self.seen.lock().unwrap().push(Seen { path: path.to_string(), body: body.clone(), bytes: text.len() });
        (status, [("content-type", "application/json")], text).into_response()
    }
}

/// A JQL as the fake reads it.
enum Expr {
    All(Vec<Expr>),
    Any(Vec<Expr>),
    /// `created` (true) or `resolved`, at or after (true) or before a moment.
    Time(bool, bool, i64),
    Unresolved,
    True,
}

impl Expr {
    fn holds(&self, issue: &FakeIssue) -> bool {
        match self {
            Expr::All(parts) => parts.iter().all(|p| p.holds(issue)),
            Expr::Any(parts) => parts.iter().any(|p| p.holds(issue)),
            Expr::Time(created, after, moment) => {
                let at = if *created { Some(issue.0) } else { issue.1 };
                at.is_some_and(|t| if *after { t >= *moment } else { t < *moment })
            }
            Expr::Unresolved => issue.1.is_none(),
            Expr::True => true,
        }
    }
}

fn parse(jql: &str, tz: Tz) -> Expr {
    let jql = jql.split(" ORDER BY ").next().unwrap();
    let mut parts = Vec::new();
    let mut depth = 0;
    let mut start = 0;
    let mut quoted = false;
    let mut any = false;
    for (i, c) in jql.char_indices() {
        match c {
            '"' => quoted = !quoted,
            '(' if !quoted => depth += 1,
            ')' if !quoted => depth -= 1,
            _ => {}
        }
        if depth == 0 && !quoted && i >= start {
            for word in [" AND ", " OR "] {
                if jql[i..].starts_with(word) {
                    any |= word == " OR ";
                    parts.push(jql[start..i].trim());
                    start = i + word.len();
                }
            }
        }
    }
    if !parts.is_empty() {
        parts.push(jql[start..].trim());
        let all: Vec<Expr> = parts.into_iter().map(|p| parse(p, tz)).collect();
        return if any { Expr::Any(all) } else { Expr::All(all) };
    }
    let jql = jql.trim();
    if let Some(inner) = jql.strip_prefix('(').and_then(|j| j.strip_suffix(')')) {
        return parse(inner, tz);
    }
    if jql == "resolution is EMPTY" {
        return Expr::Unresolved;
    }
    let created = jql.starts_with("created ");
    if !created && !jql.starts_with("resolved ") {
        return Expr::True;
    }
    let text = jql.split('"').nth(1).unwrap();
    let local = NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M").unwrap();
    // At a clock change the earlier moment: which one Jira takes is not documented.
    let moment = tz.from_local_datetime(&local).earliest().unwrap().timestamp_millis();
    Expr::Time(created, jql.contains(">="), moment)
}

/// Serves the fake on 127.0.0.1 and answers its URL.
pub async fn serve(fake: Fake) -> String {
    let app = Router::new().fallback(move |_: Method, uri: Uri, body: Bytes| {
        let fake = fake.clone();
        async move {
            let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            tokio::time::sleep(fake.latency).await;
            fake.handle(uri.path(), &body)
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://localhost:{}", listener.local_addr().unwrap().port());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    url
}
