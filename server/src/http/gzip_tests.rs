//! Compressed answers: who asks for them, what a source may send, and that limits count unpacked
//! bytes.

use std::io::Write as _;
use std::net::SocketAddr;
use std::time::Instant;

use axum::Router;
use axum::body::Bytes;
use axum::extract::Path;
use axum::response::{IntoResponse, Response};

use super::*;

const DOCUMENT: &str = r#"[{"stadt":"Zürich","wert":1},{"stadt":"Zürich","wert":2},{"stadt":"Genf","wert":3}]"#;
const MIB: usize = 1024 * 1024;
/// Unpacked size of `/bomb`: 4 GiB, in about 4 MB on the wire.
const BOMB_PARTS: usize = 4096;

fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    e.write_all(bytes).unwrap();
    e.finish().unwrap()
}

/// A server that compresses in every way a source might, right and wrong.
#[expect(clippy::disallowed_methods, reason = "a fake upstream server, not an API route")]
pub(crate) async fn server() -> SocketAddr {
    let answer = |Path(what): Path<String>, headers: HeaderMap| async move {
        let asked = headers.get(ACCEPT_ENCODING).and_then(|v| v.to_str().ok()).unwrap_or("nothing").to_string();
        let packed = |bytes: Vec<u8>| ([(CONTENT_ENCODING, "gzip")], bytes).into_response();
        match what.as_str() {
            "asked" => asked.into_response(),
            "data" if asked.contains("gzip") => packed(gzip(DOCUMENT.as_bytes())),
            "data" => DOCUMENT.into_response(),
            "unasked" => packed(gzip(DOCUMENT.as_bytes())),
            // Several gzip members in a row are one body (RFC 1952).
            "members" => packed([gzip(&DOCUMENT.as_bytes()[..20]), gzip(&DOCUMENT.as_bytes()[20..])].concat()),
            "empty" => packed(Vec::new()),
            "failed" => (StatusCode::BAD_REQUEST, [(CONTENT_ENCODING, "gzip")], gzip(b"kaputt")).into_response(),
            "plain" => packed(DOCUMENT.as_bytes().to_vec()),
            "one-byte" => packed(b"7".to_vec()),
            "cut" => {
                let mut half = gzip(DOCUMENT.as_bytes());
                half.truncate(half.len() / 2);
                packed(half)
            }
            "trailing" => packed([gzip(DOCUMENT.as_bytes()), DOCUMENT.as_bytes().to_vec()].concat()),
            "bomb" => {
                let part = Bytes::from(gzip(&vec![0; MIB]));
                let parts = (0..BOMB_PARTS).map(move |_| Ok::<_, std::convert::Infallible>(part.clone()));
                let body = axum::body::Body::from_stream(futures_util::stream::iter(parts));
                ([(CONTENT_ENCODING, "gzip")], body).into_response()
            }
            // More bytes than they unpack to.
            "tiny" => packed(gzip(b"0123456789").repeat(100_000)),
            // Empty gzip members without end.
            "nothing" => {
                let part = Bytes::from(gzip(b"").repeat(1000));
                let parts = futures_util::stream::repeat_with(move || Ok::<_, std::convert::Infallible>(part.clone()));
                ([(CONTENT_ENCODING, "gzip")], axum::body::Body::from_stream(parts)).into_response()
            }
            _ => StatusCode::NOT_FOUND.into_response(),
        }
    };
    serve(Router::new().route("/{what}", axum::routing::get(answer))).await
}

async fn serve(app: Router) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

fn options() -> HttpOptions {
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    HttpOptions {
        timeout: Duration::from_secs(60),
        extra_root_pem: None,
        skip_tls_verify: false,
        policy: Arc::new(policy),
    }
}

fn for_source() -> HttpClient {
    client_for_source(options(), None, None).unwrap()
}

/// Asks for gzip by hand: Kalzit does not on its own computer, where these servers run.
fn accepts_gzip() -> HeaderMap {
    HeaderMap::from_iter([(ACCEPT_ENCODING, HeaderValue::from_static("gzip"))])
}

async fn get(client: &HttpClient, addr: SocketAddr, path: &str) -> reqwest::Response {
    let url = Url::parse(&format!("http://{addr}/{path}")).unwrap();
    client.send(Method::GET, url, HeaderMap::new()).await.unwrap()
}

/// A source elsewhere is asked for gzip, one on this computer is not.
#[tokio::test]
async fn only_sources_elsewhere_are_asked_for_gzip() {
    let asked = |c: &HttpClient, url: &str, headers: HeaderMap| {
        let request = c.request(Method::GET, &Url::parse(url).unwrap(), None, headers).unwrap().build().unwrap();
        request.headers().get(ACCEPT_ENCODING).map(|v| v.to_str().unwrap().to_string())
    };
    let c = for_source();
    for url in [
        "https://jira.example.test/x",
        "http://10.0.0.7:9090",
        "http://[2001:db8::1]/",
        "http://localhost.example.test/",
    ] {
        assert_eq!(asked(&c, url, HeaderMap::new()).as_deref(), Some("gzip"), "{url}");
        assert_eq!(asked(&client(options()).unwrap(), url, HeaderMap::new()), None, "{url}");
    }
    for url in [
        "http://127.0.0.1:9090/",
        "http://127.8.0.1/",
        "http://localhost:9200",
        "http://[::1]:3100/",
        "http://[::ffff:127.0.0.1]/",
    ] {
        assert_eq!(asked(&c, url, HeaderMap::new()), None, "{url}");
        assert_eq!(asked(&c, url, accepts_gzip()).as_deref(), Some("gzip"), "{url}: what the caller asks for stays");
    }
}

#[tokio::test]
async fn a_source_that_compresses_is_read_unpacked() {
    let addr = server().await;
    let c = for_source();
    assert_eq!(read_limited(get(&c, addr, "asked").await, 100).await.unwrap(), b"nothing");
    let url = Url::parse(&format!("http://{addr}/data")).unwrap();
    let r = c.send(Method::GET, url, accepts_gzip()).await.unwrap();
    assert!(r.headers().contains_key(CONTENT_ENCODING));
    assert_eq!(read_limited(r, 1000).await.unwrap(), DOCUMENT.as_bytes());
    for path in ["data", "unasked", "members"] {
        let body = read_limited(get(&c, addr, path).await, 1000).await.unwrap();
        assert_eq!(String::from_utf8_lossy(&body), DOCUMENT, "{path}");
    }
    let r = get(&c, addr, "failed").await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_limited(r, 1000).await.unwrap(), b"kaputt", "the source's own words");
    assert_eq!(read_limited(get(&c, addr, "empty").await, 1000).await.unwrap(), b"");

    // Marked as gzip, but none: read as it is, as before Kalzit asked for gzip.
    let body = read_limited(get(&c, addr, "plain").await, 1000).await.unwrap();
    assert_eq!(String::from_utf8_lossy(&body), DOCUMENT);
    assert_eq!(read_limited(get(&c, addr, "one-byte").await, 1000).await.unwrap(), b"7");
    let e = read_limited(get(&c, addr, "plain").await, 50).await.unwrap_err();
    assert!(matches!(e, HttpError::TooLarge(50)), "{e}");

    // A header of the request itself is sent as it is.
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT_ENCODING, "identity".parse().unwrap());
    let url = Url::parse(&format!("http://{addr}/asked")).unwrap();
    let r = c.send(Method::GET, url, headers).await.unwrap();
    assert_eq!(read_limited(r, 100).await.unwrap(), b"identity");
}

/// Gzip that is cut off or followed by something else is an error, never a part of an answer.
#[tokio::test]
async fn a_wrong_gzip_answer_is_an_error() {
    let addr = server().await;
    let c = for_source();
    for path in ["cut", "trailing"] {
        let e = read_limited(get(&c, addr, path).await, 1000).await.expect_err(path);
        assert_eq!(e.detail().reason, "http.failed", "{path}");
        assert!(e.to_string().starts_with("the answer says it is gzip"), "{path}: {e}");
    }
}

/// However an answer is cut into pieces on its way, it is read whole or not at all.
#[test]
fn an_answer_in_any_pieces_is_unpacked_whole() {
    let (head, tail) = DOCUMENT.as_bytes().split_at(20);
    let packed = [gzip(head), gzip(b""), gzip(tail)].concat();
    let unpack = |packed: &[u8], size: usize| -> std::io::Result<Vec<u8>> {
        let mut unpacker = Unpacker::default();
        let mut out = Vec::new();
        for piece in packed.chunks(size) {
            out.extend(unpacker.push(piece)?);
        }
        out.extend(unpacker.end()?);
        Ok(out)
    };
    for size in 1..=packed.len() {
        assert_eq!(unpack(&packed, size).unwrap(), DOCUMENT.as_bytes(), "pieces of {size}");
    }
    let ends = [gzip(head).len(), gzip(head).len() + gzip(b"").len()];
    for cut in (1..packed.len()).filter(|cut| !ends.contains(cut)) {
        for size in [1, 7, 1024] {
            assert!(unpack(&packed[..cut], size).is_err(), "cut at {cut}, pieces of {size}");
        }
    }
    let mut broken = packed.clone();
    let last = broken.len() - 8;
    broken[last] ^= 1;
    assert!(unpack(&broken, 1024).is_err(), "the check sum is wrong");
}

/// The limit counts what the answer unpacks to, while it is read.
#[tokio::test]
async fn a_gzip_bomb_ends_at_the_limit() {
    let addr = server().await;
    let c = for_source();
    let mut kept = 0;
    let e = read_counted(get(&c, addr, "bomb").await, 8 * MIB, |n| {
        kept += n;
        true
    })
    .await
    .unwrap_err();
    assert!(matches!(e, HttpError::TooLarge(max) if max == 8 * MIB), "{e}");
    assert!((7 * MIB..=8 * MIB).contains(&kept), "{kept}");
    // A budget that runs out sooner ends it there; at most one step is unpacked for nothing.
    let (mut asked, mut left) = (0, MIB);
    let e = read_counted(get(&c, addr, "bomb").await, 8 * MIB, |n| {
        asked += n;
        left.checked_sub(n).map(|rest| left = rest).is_some()
    })
    .await
    .unwrap_err();
    assert!(matches!(e, HttpError::TooLarge(_)), "{e}");
    assert!(asked < 3 * MIB, "{asked}");
}

/// Bytes that unpack to nothing have a limit too: such an answer ends long before the timeout.
#[tokio::test]
async fn gzip_that_unpacks_to_nothing_ends() {
    let addr = server().await;
    let c = for_source();
    let read = read_limited(get(&c, addr, "nothing").await, 8 * MIB);
    let e = tokio::time::timeout(Duration::from_secs(30), read).await.expect("the read ends").unwrap_err();
    assert_eq!(e.to_string(), "the answer is gzip that unpacks to almost nothing");

    // Many tiny members are more bytes than they unpack to, and still fine.
    let r = get(&c, addr, "tiny").await;
    assert!(r.content_length().is_some_and(|len| len > 2 * MIB as u64), "{:?}", r.content_length());
    assert_eq!(read_limited(r, 8 * MIB).await.unwrap().len(), 1_000_000);
}

/// Everything else (webhooks, updates, the plugin catalog, sign-in, backups, AI) asks for nothing
/// and gets the bytes as they arrive.
#[tokio::test]
async fn other_clients_neither_ask_for_gzip_nor_unpack_it() {
    let addr = server().await;
    let clients = [
        client(options()).unwrap(),
        client_proxied(options(), None, None).unwrap(),
        client_pinned(options(), None, None, None).unwrap(),
    ];
    for c in clients {
        assert_eq!(read_limited(get(&c, addr, "asked").await, 100).await.unwrap(), b"nothing");
        assert_eq!(read_limited(get(&c, addr, "data").await, 1000).await.unwrap(), DOCUMENT.as_bytes());
        let r = get(&c, addr, "unasked").await;
        assert_eq!(r.headers()[CONTENT_ENCODING], "gzip");
        assert_eq!(read_limited(r, 1000).await.unwrap(), gzip(DOCUMENT.as_bytes()));
    }
}

/// Text like a source's answer: repeated keys around values that differ.
fn rows(n: usize) -> Vec<u8> {
    use sha2::{Digest, Sha256};
    let rows: Vec<serde_json::Value> = (0..n)
        .map(|i| {
            let digest = Sha256::digest(i.to_le_bytes());
            let number = |at: usize| u32::from_le_bytes(digest[at..at + 4].try_into().unwrap());
            let (month, day) = (number(4) % 12 + 1, number(8) % 28 + 1);
            let (hour, minute) = (number(12) % 24, number(16) % 60);
            let status = ["Open", "In progress", "Done"][number(20) as usize % 3];
            serde_json::json!({
                "id": number(0),
                "created": format!("2026-{month:02}-{day:02}T{hour:02}:{minute:02}:00.000Z"),
                "status": { "name": status },
                "assignee": { "accountId": format!("{:08x}{:08x}", number(8), number(24)) },
                "value": f64::from(number(28)) / 1000.0,
            })
        })
        .collect();
    serde_json::to_vec(&rows).unwrap()
}

/// PERF-H1: the same answer asked for as before (`client`) and with gzip (`client_for_source`),
/// from a server that sends at the speed of a line.
#[tokio::test]
#[ignore = "measurement: waits on a slow fake"]
#[expect(clippy::disallowed_methods, reason = "a fake upstream server, not an API route")]
async fn perf_h1_gzip() {
    const RUNS: usize = 7;
    let plain = rows(20_000);
    let packed = gzip(&plain);
    let bodies = [Bytes::from(plain.clone()), Bytes::from(packed.clone())];
    let answer = move |Path(mbit): Path<usize>, headers: HeaderMap| {
        let body = bodies[usize::from(headers.contains_key(ACCEPT_ENCODING))].clone();
        async move {
            // Pieces of 10 ms each, against the clock; 0: as fast as it goes.
            let piece = if mbit == 0 { body.len() } else { mbit * 1_000_000 / 8 / 100 };
            let started = tokio::time::Instant::now();
            let pieces: Vec<Bytes> =
                (0..body.len()).step_by(piece).map(|a| body.slice(a..body.len().min(a + piece))).collect();
            let sent = futures_util::StreamExt::then(
                futures_util::stream::iter(pieces.into_iter().enumerate()),
                move |(i, piece)| async move {
                    if mbit > 0 {
                        tokio::time::sleep_until(started + Duration::from_millis(10 * (i as u64 + 1))).await;
                    }
                    Ok::<_, std::convert::Infallible>(piece)
                },
            );
            let mut r: Response = axum::body::Body::from_stream(sent).into_response();
            if headers.contains_key(ACCEPT_ENCODING) {
                r.headers_mut().insert(CONTENT_ENCODING, "gzip".parse().unwrap());
            }
            r
        }
    };
    let addr = serve(Router::new().route("/{mbit}", axum::routing::get(answer))).await;
    println!("PERF-H1 | {} bytes, {} with gzip", plain.len(), packed.len());
    for mbit in [10, 100, 1000, 0] {
        for (name, c, headers) in
            [("before", client(options()).unwrap(), HeaderMap::new()), ("gzip", for_source(), accepts_gzip())]
        {
            let url = Url::parse(&format!("http://{addr}/{mbit}")).unwrap();
            let mut took = Vec::new();
            for _ in 0..RUNS {
                let started = Instant::now();
                let r = c.send(Method::GET, url.clone(), headers.clone()).await.unwrap();
                let body = read_limited(r, 64 * MIB).await.unwrap();
                took.push(started.elapsed().as_secs_f64() * 1000.0);
                assert_eq!(body.len(), plain.len());
            }
            took.sort_by(f64::total_cmp);
            println!(
                "PERF-H1 | {mbit} Mbit/s | {name} | median {:.1} ms, {:.1} to {:.1}",
                took[RUNS / 2],
                took[0],
                took[RUNS - 1]
            );
        }
    }
}

/// PERF-H1 against real servers: `KALZIT_PERF_URLS` holds a name, a tab and an address per line.
/// Each is asked in turn as before and with gzip, so the time the server takes to pack counts.
#[tokio::test]
#[ignore = "measurement: needs real servers"]
async fn perf_h1_real() {
    const RUNS: usize = 25;
    let urls = std::env::var("KALZIT_PERF_URLS").expect("KALZIT_PERF_URLS");
    let clients =
        [("before", client(options()).unwrap(), HeaderMap::new()), ("gzip", for_source(), accepts_gzip())];
    for line in urls.lines().filter(|l| !l.trim().is_empty()) {
        let (name, url) = line.split_once('\t').expect("a name, a tab and an address");
        let url = Url::parse(url.trim()).unwrap();
        let mut took = [Vec::new(), Vec::new()];
        let mut size = 0;
        for run in 0..=RUNS {
            for (i, (_, c, headers)) in clients.iter().enumerate() {
                let started = Instant::now();
                let r = c.send(Method::GET, url.clone(), headers.clone()).await.unwrap();
                assert_eq!(r.status(), StatusCode::OK, "{name}");
                assert_eq!(r.headers().contains_key(CONTENT_ENCODING), i == 1, "{name}");
                size = read_limited(r, 256 * MIB).await.unwrap().len();
                // The first pair warms the server up.
                if run > 0 {
                    took[i].push(started.elapsed().as_secs_f64() * 1000.0);
                }
            }
        }
        for (took, (client, ..)) in took.iter_mut().zip(&clients) {
            took.sort_by(f64::total_cmp);
            println!(
                "PERF-H1R | {name} | {size} bytes | {client} | median {:.1} ms, {:.1} to {:.1}",
                took[RUNS / 2],
                took[RUNS / 10],
                took[RUNS - 1 - RUNS / 10]
            );
        }
    }
}
