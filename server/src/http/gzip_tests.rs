//! Compressed answers: who asks for them, what a source may send, and that limits count unpacked
//! bytes.

use std::io::Write as _;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::Path;
use axum::http::header::{ACCEPT_ENCODING, CONTENT_ENCODING};
use axum::response::{IntoResponse, Response};
use reqwest::header::HeaderMap;
use reqwest::{Method, StatusCode, Url};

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
            "lie" => packed(DOCUMENT.as_bytes().to_vec()),
            "cut" => {
                let mut half = gzip(DOCUMENT.as_bytes());
                half.truncate(half.len() / 2);
                packed(half)
            }
            "trailing" => packed([gzip(DOCUMENT.as_bytes()), DOCUMENT.as_bytes().to_vec()].concat()),
            "bomb" => {
                let part = Bytes::from(gzip(&vec![0; MIB]));
                let parts = (0..BOMB_PARTS).map(move |_| Ok::<_, std::convert::Infallible>(part.clone()));
                let body = Body::from_stream(futures_util::stream::iter(parts));
                ([(CONTENT_ENCODING, "gzip")], body).into_response()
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

async fn get(client: &HttpClient, addr: SocketAddr, path: &str) -> reqwest::Response {
    let url = Url::parse(&format!("http://{addr}/{path}")).unwrap();
    client.send(Method::GET, url, HeaderMap::new()).await.unwrap()
}

#[tokio::test]
async fn a_source_is_asked_for_gzip_and_read_unpacked() {
    let addr = server().await;
    let c = for_source();
    assert_eq!(read_limited(get(&c, addr, "asked").await, 100).await.unwrap(), b"gzip");
    for path in ["data", "unasked", "members"] {
        let r = get(&c, addr, path).await;
        assert!(r.headers().get(CONTENT_ENCODING).is_none(), "{path}");
        assert_eq!(read_limited(r, 1000).await.unwrap(), DOCUMENT.as_bytes(), "{path}");
    }
    let r = get(&c, addr, "failed").await;
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_limited(r, 1000).await.unwrap(), b"kaputt", "the source's own words");
    assert_eq!(read_limited(get(&c, addr, "empty").await, 1000).await.unwrap(), b"");

    // A header the source's settings name is sent as it is.
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT_ENCODING, "identity".parse().unwrap());
    let url = Url::parse(&format!("http://{addr}/asked")).unwrap();
    let r = c.send(Method::GET, url, headers).await.unwrap();
    assert_eq!(read_limited(r, 100).await.unwrap(), b"identity");
}

/// An answer that is not what it says is an error, never a part of an answer.
#[tokio::test]
async fn a_wrong_gzip_answer_is_an_error() {
    let addr = server().await;
    let c = for_source();
    for path in ["lie", "cut", "trailing"] {
        let e = read_limited(get(&c, addr, path).await, 1000).await.expect_err(path);
        assert!(matches!(e, HttpError::Other(_) | HttpError::Connection(_)), "{path}: {e}");
    }
    let e = read_limited(get(&c, addr, "lie").await, 1000).await.unwrap_err();
    assert!(e.to_string().to_lowercase().contains("gzip"), "it says what is wrong: {e}");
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
    // A budget that runs out sooner ends it there.
    let (mut asked, mut left) = (0, MIB);
    let e = read_counted(get(&c, addr, "bomb").await, 8 * MIB, |n| {
        asked += n;
        left.checked_sub(n).map(|rest| left = rest).is_some()
    })
    .await
    .unwrap_err();
    assert!(matches!(e, HttpError::TooLarge(_)), "{e}");
    assert!(asked < MIB + MIB / 4, "{asked}");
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
            let mut r: Response = Body::from_stream(sent).into_response();
            if headers.contains_key(ACCEPT_ENCODING) {
                r.headers_mut().insert(CONTENT_ENCODING, "gzip".parse().unwrap());
            }
            r
        }
    };
    let addr = serve(Router::new().route("/{mbit}", axum::routing::get(answer))).await;
    println!("PERF-H1 | {} bytes, {} with gzip", plain.len(), packed.len());
    for mbit in [10, 100, 1000, 0] {
        for (name, c) in [("before", client(options()).unwrap()), ("gzip", for_source())] {
            let mut took = Vec::new();
            for _ in 0..RUNS {
                let started = Instant::now();
                let body = read_limited(get(&c, addr, &mbit.to_string()).await, 64 * MIB).await.unwrap();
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
