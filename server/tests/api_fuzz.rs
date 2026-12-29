//! Bad requests to every API route, made up from a seed: the valid request of each row of the
//! access matrix (`src/routes/access_matrix.rs`) with wrong types, huge, empty and odd values,
//! ids of another organization, broken JSON, and the same request several times at once. Whatever
//! comes in, the server answers: never 500 (a panic is one, `app::router`'s catcher), always with
//! a request id, and in time.
//!
//! The seed and the number of requests are printed and fixed, so a run repeats itself on every
//! machine, however fast it is. Each request comes from the seed and its number alone and finds
//! the world as it was made, so one can be asked again by itself:
//!
//! - `KALZIT_FUZZ_SEED`: another seed;
//! - `KALZIT_FUZZ_REQUESTS`: how many (the weekly run sends more);
//! - `KALZIT_FUZZ_CASE`: only the request with this number, with the request and the answer shown;
//! - `KALZIT_FUZZ_SHOW=1`: the requests that failed, and what a panic said. Without it a failure
//!   names their numbers.

mod common;
#[path = "../src/routes/access_matrix.rs"]
mod matrix;
mod route_world;

use std::collections::BTreeMap;
use std::time::Duration;

use axum::http::{Method, header};
use matrix::{Caller, Row, rows};
use route_world::{UNKNOWN, World, holds};
use serde_json::{Value, json};

const SEED: u64 = 0x6b61_6c7a_6974;
/// How often every route comes up.
const ROUNDS: u64 = 2;
/// The bodies of routes that take files may be larger; everything else is cut off well below.
const HUGE: usize = 3 * 1024 * 1024;
/// No answer takes longer: the server ends a request after `http_limits::REQUEST_TIMEOUT`.
const HANG: Duration = Duration::from_secs(125);

/// After this many requests the world is made anew.
const FRESH_WORLD: u64 = 15_000;

/// SplitMix64: small, and the same everywhere.
struct Dice(u64);

impl Dice {
    /// The dice of request `case`.
    fn of(seed: u64, case: u64) -> Self {
        let mut dice = Self(seed ^ case.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        dice.next();
        dice
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    /// True once in `n` times.
    fn once_in(&mut self, n: usize) -> bool {
        self.below(n) == 0
    }

    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len())]
    }
}

/// Texts that have broken programs before: empty, control and direction characters, characters
/// outside the basic plane, a lone combining mark, quoting, paths, placeholders and sheer length.
fn odd_text(dice: &mut Dice) -> String {
    const TEXTS: &[&str] = &[
        "",
        " ",
        "\u{0}",
        "a\u{0}b",
        "\n\r\t",
        "\u{202e}txet",
        "\u{feff}",
        "\u{301}",
        "\u{1f469}\u{200d}\u{1f467}",
        "\u{10ffff}",
        "\u{fffd}",
        "\u{df}\u{1e9e}\u{130}\u{131}",
        "' OR 1=1 --",
        "\"; DROP TABLE users; --",
        "%",
        "_%",
        "../../etc/passwd",
        "..\\..\\x",
        "C:\\",
        "NUL",
        "${x}",
        "$x",
        "[[x]]",
        "{{7*7}}",
        "<b>x</b>",
        "null",
        "true",
        "-1",
        "0",
        "1e999",
        "NaN",
        "9223372036854775808",
        "now-999999999999y",
        "now/",
        "2026-02-30T25:61:61Z",
        "Europe/Nirgendwo",
        "a@b",
        "@",
        "http://",
        "http://[::1",
        "file:///x",
        "ssh://x",
        "::",
        "*",
        "(",
        "(a+)+$",
        "\\",
    ];
    match dice.below(8) {
        0 => "a".repeat(1 << (8 + dice.below(10))),
        1 => "\u{1f480}".repeat(1 + dice.below(5000)),
        2 => UNKNOWN.to_string(),
        _ => (*dice.pick(TEXTS)).to_string(),
    }
}

/// The ends of the integer types, and the numbers next to them.
const EDGES: &[i128] = &[
    0,
    1,
    -1,
    i16::MAX as i128,
    u16::MAX as i128,
    i32::MAX as i128 - 1,
    i32::MAX as i128,
    u32::MAX as i128 - 1,
    u32::MAX as i128,
    i64::MAX as i128 - 1,
    i64::MAX as i128,
    u64::MAX as i128 - 1,
    u64::MAX as i128,
    i64::MIN as i128,
];

/// The largest numbers a request can hold, picked more often: sums and products run over there.
const LARGEST: &[i128] = &[i64::MAX as i128, i64::MAX as i128 - 1, u64::MAX as i128, u64::MAX as i128 - 1];

fn edge(dice: &mut Dice) -> Value {
    let from = if dice.once_in(3) { EDGES } else { LARGEST };
    let n = *dice.pick(from);
    u64::try_from(n).map_or_else(|_| json!(n as i64), |n| json!(n))
}

/// Number fields a valid request may leave out.
const NUMBER_FIELDS: &[&str] =
    &["offset", "limit", "version", "from", "to", "intervalMs", "maxDataPoints", "days", "startsAt", "endsAt"];

fn odd_value(dice: &mut Dice) -> Value {
    match dice.below(14) {
        0 => Value::Null,
        1 => json!(true),
        2 => json!(-1),
        3 => json!(0),
        4 => json!(i64::MAX),
        5 => json!(i64::MIN),
        6 => json!(u64::MAX),
        7 => json!(1e308),
        8 => json!(0.1),
        9 => json!([]),
        10 => json!({}),
        11 => {
            let depth = 1 + dice.below(100);
            (0..depth).fold(json!(1), |inner, _| if depth % 2 == 0 { json!([inner]) } else { json!({ "a": inner }) })
        }
        _ => json!(odd_text(dice)),
    }
}

/// How many values `v` holds, itself included.
fn size(v: &Value) -> usize {
    1 + match v {
        Value::Array(items) => items.iter().map(size).sum(),
        Value::Object(fields) => fields.values().map(size).sum(),
        _ => 0,
    }
}

/// The value `at` in the order `size` counts them.
fn nth(v: &mut Value, mut at: usize) -> &mut Value {
    if at == 0 {
        return v;
    }
    at -= 1;
    let children: Vec<&mut Value> = match v {
        Value::Array(items) => items.iter_mut().collect(),
        Value::Object(fields) => fields.values_mut().collect(),
        _ => Vec::new(),
    };
    for child in children {
        let n = size(child);
        if at < n {
            return nth(child, at);
        }
        at -= n;
    }
    unreachable!("a value beyond the last")
}

/// Changes one thing in `body`: a value, a field left out, added or repeated.
fn change(body: &mut Value, dice: &mut Dice) {
    let at = dice.below(size(body));
    let place = nth(body, at);
    let action = dice.below(6);
    match place {
        Value::Object(fields) if action == 0 && !fields.is_empty() => {
            let name = fields.keys().nth(dice.below(fields.len())).unwrap().clone();
            fields.remove(&name);
        }
        Value::Object(fields) if action == 1 && dice.once_in(2) => {
            fields.insert((*dice.pick(NUMBER_FIELDS)).to_string(), edge(dice));
        }
        Value::Object(fields) if action == 1 => {
            fields.insert(odd_text(dice), odd_value(dice));
        }
        Value::Array(items) if action <= 1 && !items.is_empty() => {
            let one = items[dice.below(items.len())].clone();
            items.extend(std::iter::repeat_n(one, 1 + dice.below(1500)));
        }
        Value::String(text) if action == 0 => text.push_str(&odd_text(dice)),
        Value::Number(n) if action == 0 => *place = json!(n.as_f64().unwrap_or(0.0) + 0.5),
        Value::Number(_) if action <= 4 => *place = edge(dice),
        _ => *place = odd_value(dice),
    }
}

/// Puts a number from the ends of the types in the place of every number in `body`.
fn stretch(body: &mut Value, dice: &mut Dice) {
    for at in 0..size(body) {
        let place = nth(body, at);
        if place.is_number() {
            *place = edge(dice);
        }
    }
}

/// Makes one of the texts in `body` long, but not too long for the server to read it.
fn lengthen(body: &mut Value, dice: &mut Dice) {
    let n = size(body);
    let texts: Vec<usize> = (0..n).filter(|at| nth(body, *at).is_string()).collect();
    if !texts.is_empty() {
        *nth(body, *dice.pick(&texts)) = json!("a".repeat(1 << (11 + dice.below(8))));
    }
}

fn percent(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

struct Case {
    route: &'static str,
    caller: Caller,
    method: Method,
    url: String,
    kind: &'static str,
    body: Option<Vec<u8>>,
    /// How often it is sent at the same time.
    times: usize,
}

/// Request `case` of the run with `seed`.
fn case(w: &World, rows: &[Row], seed: u64, case: u64) -> Case {
    let mut dice = Dice::of(seed, case);
    let row = &rows[(case % rows.len() as u64) as usize];
    // Mostly someone the route serves, or its checks of the content would hardly be reached: what
    // one person holds is not found for anyone else.
    let callers: Vec<Caller> = row.callers().into_iter().filter(|c| !matches!(c, Caller::Without(_))).collect();
    let status = |c: Caller| row.expected(c, |p| holds(row, c, p));
    let served: Vec<Caller> = callers.iter().copied().filter(|c| status(*c) < 400).collect();
    let let_in: Vec<Caller> = match served.is_empty() {
        true => callers.iter().copied().filter(|c| !matches!(status(*c), 401 | 403)).collect(),
        false => served,
    };
    let caller = if let_in.is_empty() || dice.once_in(8) { *dice.pick(&callers) } else { *dice.pick(&let_in) };

    let mut replaced = BTreeMap::new();
    let params: Vec<&str> =
        row.route.split('/').filter_map(|p| p.strip_prefix('{').and_then(|p| p.strip_suffix('}'))).collect();
    if !params.is_empty() && dice.once_in(3) {
        let param = *dice.pick(&params);
        let name = row.at.iter().find(|(p, _)| *p == param).map_or(param, |(_, name)| *name);
        let value = match w.foreign.get(name) {
            Some(foreign) if dice.once_in(2) => foreign.clone(),
            _ => {
                let mut text = odd_text(&mut dice);
                text.truncate(text.char_indices().map(|(i, _)| i).take_while(|i| *i <= 2000).last().unwrap_or(0));
                percent(&text)
            }
        };
        replaced.insert(name.to_string(), value);
    }
    if row.route.contains("{resultId}") && !replaced.contains_key("resultId") {
        replaced.insert("resultId".to_string(), w.hold("orgId", "owner"));
    }
    let (method, mut url, body) = w.request(row, &replaced);
    if dice.once_in(if method == Method::GET { 2 } else { 6 }) {
        const PARAMS: &[&str] = &[
            "limit",
            "cursor",
            "q",
            "search",
            "from",
            "to",
            "sort",
            "folderId",
            "kind",
            "page",
            "offset",
            "resourceType",
            "resourceId",
            "permission",
            "dashboardId",
            "format",
            "state",
            "action",
            "userId",
            "days",
            "refresh",
        ];
        for _ in 0..1 + dice.below(3) {
            let param = *dice.pick(PARAMS);
            let value = match dice.below(4) {
                0 => json!(dice.next() as i64).to_string(),
                // A cursor holds its position as JSON.
                1 if param == "cursor" => hex::encode(edge(&mut dice).to_string()),
                1 => edge(&mut dice).to_string(),
                _ => odd_text(&mut dice).chars().take(500).collect(),
            };
            let mark = if url.contains('?') { '&' } else { '?' };
            url.push_str(&format!("{mark}{param}={}", percent(&value)));
        }
    }

    let mut kind = "application/json";
    let writes = method != Method::GET;
    let mut body = body.map(String::into_bytes);
    if writes {
        match (dice.below(12), body.as_deref().and_then(|b| serde_json::from_slice::<Value>(b).ok())) {
            (0, _) => body = None,
            (1, _) => body = Some(vec![0xff, 0xfe, 0x00, 0x22]),
            (2, _) => body = Some("[".repeat(200_000).into_bytes()),
            (3, Some(mut whole)) if dice.once_in(2) => {
                lengthen(&mut whole, &mut dice);
                body = Some(whole.to_string().into_bytes());
            }
            (3, _) => body = Some(format!("{{\"name\":\"{}\"}}", "a".repeat(HUGE)).into_bytes()),
            (4, Some(whole)) => {
                let text = whole.to_string().into_bytes();
                let end = dice.below(text.len());
                body = Some(text[..end].to_vec());
            }
            (5, _) => kind = *dice.pick(&["text/plain", "multipart/form-data", "application/zip", "application/xml"]),
            (6 | 7, Some(mut whole)) => {
                stretch(&mut whole, &mut dice);
                body = Some(whole.to_string().into_bytes());
            }
            (_, Some(mut whole)) => {
                for _ in 0..1 + dice.below(3) {
                    change(&mut whole, &mut dice);
                }
                body = Some(whole.to_string().into_bytes());
            }
            (_, None) => body = Some(odd_value(&mut dice).to_string().into_bytes()),
        }
    }
    let times = if dice.once_in(12) { 2 + dice.below(7) } else { 1 };
    Case { route: row.route, caller, method, url, kind, body, times }
}

/// What is wrong with an answer.
fn fault(reply: &route_world::Reply) -> Option<String> {
    let status = reply.status.as_u16();
    let id = reply.headers.get("x-request-id").and_then(|v| v.to_str().ok()).unwrap_or("");
    if id.is_empty() {
        return Some(format!("{status} without a request id"));
    }
    // A source or server that cannot be reached is 502 to 504, said on purpose with a code.
    let on_purpose = matches!(status, 501..=504) && reply.body["error"]["code"].is_string();
    if status >= 500 && !on_purpose {
        return Some(format!("{status}: {:.300}", reply.text));
    }
    if status >= 400 && reply.headers.get(header::CONTENT_TYPE).is_none() {
        return Some(format!("{status} says nothing about why"));
    }
    None
}

fn number(name: &str) -> Option<u64> {
    let text = std::env::var(name).ok().filter(|t| !t.is_empty())?;
    Some(text.parse().unwrap_or_else(|_| panic!("{name} is a number, not {text}")))
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn no_request_breaks_the_server() {
    let seed = number("KALZIT_FUZZ_SEED").unwrap_or(SEED);
    let rows = rows();
    let requests = number("KALZIT_FUZZ_REQUESTS").unwrap_or(ROUNDS * rows.len() as u64);
    let only = number("KALZIT_FUZZ_CASE");
    let show = only.is_some() || std::env::var("KALZIT_FUZZ_SHOW").is_ok_and(|v| v == "1");
    println!("KALZIT_FUZZ_SEED={seed}, {requests} requests");

    let mut w = World::new().await;
    // A panic counts as a fault; what it says is left to a run that shows its requests.
    let hook = std::panic::take_hook();
    if !show {
        std::panic::set_hook(Box::new(|_| eprintln!("a panic; KALZIT_FUZZ_SHOW=1 shows it")));
    }
    let mut faults: Vec<String> = Vec::new();
    let mut n = only.unwrap_or(0);
    loop {
        let c = case(&w, &rows, seed, n);
        let row = rows.iter().find(|row| row.route == c.route).unwrap();
        let credential = w.credential(row, c.caller).await;
        let send = || w.raw(c.method.clone(), &c.url, c.body.clone().map(|b| (c.kind, b)), credential.as_ref());
        let all = futures_util::future::join_all((0..c.times).map(|_| send()));
        let found = match tokio::time::timeout(HANG, all).await {
            Ok(replies) => {
                if only.is_some() {
                    replies.iter().for_each(|r| println!("{} {:.2000}", r.status, r.text));
                }
                replies.iter().find_map(fault)
            }
            Err(_) => Some(format!("no answer within {} s", HANG.as_secs())),
        };
        if let Some(what) = found {
            let body = c.body.as_deref().map(|b| String::from_utf8_lossy(&b[..b.len().min(600)]).into_owned());
            faults.push(match show {
                true => format!(
                    "{n}: {} as {:?}, {} times: {} {:?}: {what}",
                    c.route,
                    c.caller,
                    c.times,
                    c.url,
                    body.unwrap_or_default()
                ),
                false => n.to_string(),
            });
        }
        if c.method != Method::GET {
            w.restore().await;
        }
        n += 1;
        // The clock moves with every request; a new world before links and silences run out.
        if n.is_multiple_of(FRESH_WORLD) {
            w.finish().await;
            w = World::new().await;
        }
        if only.is_some() || n >= requests {
            break;
        }
    }
    std::panic::set_hook(hook);
    println!("{n} requests, {} of them with a fault", faults.len());
    w.finish().await;
    let list = faults.join(if show { "\n" } else { ", " });
    assert!(
        faults.is_empty(),
        "seed {seed}: {} requests broke the server; KALZIT_FUZZ_CASE shows one:\n{list}",
        faults.len()
    );
}
