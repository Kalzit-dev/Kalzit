//! What Jira told stays when the connection is built anew (`datasources::kept`), and how long.

use std::net::SocketAddr;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};

use axum::Router;
use axum::http::{HeaderMap, StatusCode, Uri, header};
use tokio::sync::RwLock;
use tokio::time::timeout;

use super::*;
use crate::datasources::json_documents::test_connection;
use crate::datasources::targets::TargetPolicy;

/// A Data Center site without issues.
#[derive(Default)]
pub(in crate::datasources) struct Site {
    pub fields: AtomicUsize,
    pub myself: AtomicUsize,
    /// The login of the last request for the fields.
    pub login: Mutex<String>,
    /// Whoever holds it for writing keeps the list of fields from being answered.
    pub hold: RwLock<()>,
    pub refuses: AtomicBool,
}

pub(in crate::datasources) async fn site() -> (SocketAddr, Arc<Site>) {
    let site = Arc::new(Site::default());
    let seen = site.clone();
    let app = Router::new().fallback(move |uri: Uri, headers: HeaderMap| {
        let site = seen.clone();
        async move {
            let body = match uri.path() {
                "/rest/api/2/field" => {
                    site.fields.fetch_add(1, SeqCst);
                    let login = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or_default();
                    *site.login.lock().unwrap() = login.to_string();
                    let _go = site.hold.read().await;
                    if site.refuses.load(SeqCst) {
                        return (StatusCode::UNAUTHORIZED, axum::Json(json!({})));
                    }
                    json!([{ "id": "summary", "name": "Summary", "custom": false, "schema": { "type": "string" } }])
                }
                "/rest/api/2/myself" => {
                    site.myself.fetch_add(1, SeqCst);
                    json!({ "displayName": "Kalzit", "timeZone": "Europe/Berlin" })
                }
                "/rest/api/2/search" => json!({ "startAt": 0, "maxResults": 100, "total": 0, "issues": [] }),
                other => panic!("an unexpected request: {other}"),
            };
            (StatusCode::OK, axum::Json(body))
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (addr, site)
}

async fn opened(addr: SocketAddr) -> Arc<Shared> {
    let settings = json!({ "deployment": "datacenter", "url": format!("http://{addr}") });
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    let conn = test_connection(settings, &[("personalAccessToken", "pat-0123456789")], policy).await;
    shared(&conn).await.unwrap()
}

/// Waits until the refresh in the background is over.
async fn refreshed(s: &Shared) {
    let turn = timeout(Duration::from_secs(20), s.told.fields.reading.lock()).await;
    drop(turn.expect("the refresh ends"));
}

#[tokio::test]
async fn an_old_list_of_fields_serves_while_a_new_one_is_read() {
    let (addr, site) = site().await;
    let s = opened(addr).await;
    let budget = ResponseBudget::new(1 << 20);
    let run = Run::new(&budget, Duration::from_secs(20));
    let first = s.fields(&run).await.unwrap();
    assert!(Arc::ptr_eq(&first, &s.fields(&run).await.unwrap()));

    // Jira takes its time: nobody waits for it, and it is asked once.
    s.told.fields.age(SCHEMA_TTL);
    let hold = site.hold.write().await;
    for _ in 0..3 {
        let served = timeout(Duration::from_secs(5), s.fields(&run)).await.expect("no wait").unwrap();
        assert!(Arc::ptr_eq(&first, &served));
    }
    drop(hold);
    refreshed(&s).await;
    let second = s.fields(&run).await.unwrap();
    assert!(!Arc::ptr_eq(&first, &second), "the new list");
    assert_eq!(site.fields.load(SeqCst), 2);

    // A login Jira no longer takes: the old list goes, and the next query shows why.
    s.told.fields.age(SCHEMA_TTL);
    site.refuses.store(true, SeqCst);
    assert!(s.fields(&run).await.is_ok());
    refreshed(&s).await;
    assert!(s.fields(&run).await.is_err());
    site.refuses.store(false, SeqCst);
    assert!(s.fields(&run).await.is_ok());

    // Too old to serve: the query waits.
    s.told.fields.age(SCHEMA_TTL * 2);
    let hold = site.hold.write().await;
    assert!(timeout(Duration::from_millis(300), s.fields(&run)).await.is_err());
    drop(hold);
    assert!(s.fields(&run).await.is_ok());
}

#[tokio::test]
async fn an_old_time_zone_never_serves() {
    let (addr, site) = site().await;
    let s = opened(addr).await;
    let budget = ResponseBudget::new(1 << 20);
    let run = Run::new(&budget, Duration::from_secs(20));
    let (a, b) = tokio::join!(s.tz(&run), s.tz(&run));
    assert_eq!((a.unwrap(), b.unwrap()), (Tz::Europe__Berlin, Tz::Europe__Berlin));
    assert_eq!(site.myself.load(SeqCst), 1, "both took one answer");
    s.told.tz.age(SCHEMA_TTL);
    s.tz(&run).await.unwrap();
    assert_eq!(site.myself.load(SeqCst), 2);
}
