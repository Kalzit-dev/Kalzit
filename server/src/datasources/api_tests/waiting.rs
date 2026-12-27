//! Waiting for a query slot and running the query have a limit each, and an error says which of
//! them ran out.

use std::sync::atomic::Ordering::SeqCst;

use super::slow_source::slow_prometheus;
use super::*;

const EIGHT: usize = crate::datasources::MAX_PARALLEL_QUERIES_PER_USER;

fn error(r: &Reply) -> &Value {
    &r.body["results"]["A"]["error"]
}

/// Longer waited than the query may run minus what it needs: it still gets its whole time.
#[tokio::test]
async fn waiting_for_a_slot_takes_no_time_from_the_query() {
    let t = T::new().await;
    let (addr, _) = slow_prometheus().await;
    let ds = t.create_slow("Langsam", addr).await;
    t.set("datasources.query_timeout_secs", json!(4));
    let slots = t.state.datasources.take_all_user_slots(&user_id(&t, "joerg").await);
    let free = async {
        tokio::time::sleep(Duration::from_millis(2_500)).await;
        drop(slots);
    };
    let (r, ()) = tokio::join!(t.ask(&t.owner, &ds, "slow_2000"), free);
    assert!(r.body["results"]["A"]["result"]["frame"].is_object(), "{}", r.text);
    t.finish().await;
}

/// A query that never got a slot says that, whose queries were in the way and for how long it
/// waited, and its source never saw it. Viewers of a dashboard are told too: nothing in it is
/// the source's. Counting it as a failed query of the source would blame the source.
#[tokio::test]
async fn a_query_without_a_slot_says_that_it_waited() {
    let t = T::new().await;
    let (addr, asked) = slow_prometheus().await;
    let ds = t.create_slow("Langsam", addr).await;
    t.set("datasources.query_timeout_secs", json!(1));
    let owner_id = user_id(&t, "joerg").await;

    let slots = t.state.datasources.take_all_user_slots(&owner_id);
    let r = t.ask(&t.owner, &ds, "slow_0").await;
    assert_eq!(error(&r)["code"], "busy", "{}", r.text);
    assert_eq!(error(&r)["reason"], "query.queued", "{}", r.text);
    assert_eq!(error(&r)["params"], json!({ "seconds": "1", "running": "8" }), "{}", r.text);
    // The routes that answer one thing say it with their status.
    let r = t.get(&format!("/datasources/{ds}/schema")).await;
    assert_eq!((r.status, r.code()), (StatusCode::SERVICE_UNAVAILABLE, "busy"), "{}", r.text);
    assert_eq!(r.body["error"]["reason"], "query.queued", "{}", r.text);
    // A connection test that never ran is not kept as a failure of the source.
    let r = t.post(&format!("/datasources/{ds}/health"), json!({})).await;
    assert_eq!((r.body["ok"].as_bool(), r.body["code"].as_str()), (Some(false), Some("busy")), "{}", r.text);
    let (tests,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM datasource_health").fetch_one(&t.state.db).await.unwrap();
    assert_eq!(tests, 0);
    drop(slots);

    // The server's slots taken by someone else.
    t.set("datasources.max_parallel_queries", json!(1));
    let other = t.state.datasources.slots(&t.state, "someone").await.unwrap();
    let r = t.ask(&t.owner, &ds, "slow_0").await;
    assert_eq!(error(&r)["reason"], "query.queued_server", "{}", r.text);
    assert_eq!(error(&r)["params"], json!({ "seconds": "1" }), "{}", r.text);
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    let dashboard = t.dashboard(&ds, None).await;
    let body = json!({ "timeRange": range(), "variables": { "land": "Schweiz" } });
    let r = t.panel(&viewer, &dashboard, "p1", body).await;
    assert!(r.text.contains("query.queued_server"), "{}", r.text);
    drop(other);

    assert_eq!(asked.requests.load(SeqCst), 0, "nothing was sent to the source");
    let r = t.ask(&t.owner, &ds, "slow_0").await;
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    // Ran too long is the other error.
    let r = t.ask(&t.owner, &ds, "slow_5000").await;
    assert_eq!((&error(&r)["code"], &error(&r)["reason"]), (&json!("query_timeout"), &json!("query.timeout")));
    t.finish().await;
}

/// A kept answer waits for a slot like any other, once: not for itself and then again to ask
/// the source.
#[tokio::test]
async fn a_kept_answer_without_a_slot_waits_once() {
    let t = T::new().await;
    let file = t.sqlite_file("zahl.db", "CREATE TABLE zahl (n INTEGER); INSERT INTO zahl VALUES (1);").await;
    let ds = t.create_sqlite("Zahlen", &file).await;
    assert_eq!(t.count_query(&t.owner, &ds, json!({})).await.cache, "miss");
    t.set("datasources.query_timeout_secs", json!(2));
    let slots = t.state.datasources.take_all_user_slots(&user_id(&t, "joerg").await);
    let started = std::time::Instant::now();
    let r = t.count_query(&t.owner, &ds, json!({})).await;
    assert_eq!(error(&r)["reason"], "query.queued", "{}", r.text);
    assert!(started.elapsed() < Duration::from_millis(3_900), "{:?}", started.elapsed());
    drop(slots);
    assert_eq!(t.count_query(&t.owner, &ds, json!({})).await.cache, "hit");
    t.finish().await;
}

/// A person who leaves gives up the running query, the place in the queue and the slot of their
/// own they already had while waiting for one of the server's.
#[tokio::test]
async fn leaving_frees_the_slot_and_the_place_in_the_queue() {
    let t = T::new().await;
    let (addr, asked) = slow_prometheus().await;
    let ds = t.create_slow("Langsam", addr).await;
    let owner_id = user_id(&t, "joerg").await;
    let free = || t.state.datasources.user_slots(&owner_id).available_permits();
    t.set("datasources.max_parallel_queries", json!(1));

    // Running: the source loses its client and both slots are free.
    let gone = tokio::time::timeout(Duration::from_millis(700), t.ask(&t.owner, &ds, "slow_20000")).await;
    assert!(gone.is_err(), "still running");
    assert_eq!(free(), EIGHT);
    assert_eq!(asked.requests.load(SeqCst), 1);
    let until = std::time::Instant::now() + Duration::from_secs(10);
    while asked.running.load(SeqCst) > 0 {
        assert!(std::time::Instant::now() < until, "the source still works on it");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    // Waiting for the server's slot with one of their own in hand.
    let other = t.state.datasources.slots(&t.state, "someone").await.unwrap();
    let gone = tokio::time::timeout(Duration::from_millis(300), t.ask(&t.owner, &ds, "slow_0")).await;
    assert!(gone.is_err(), "still waiting");
    assert_eq!(free(), EIGHT);
    drop(other);
    let r = t.ask(&t.owner, &ds, "slow_0").await;
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    assert_eq!(asked.requests.load(SeqCst), 2, "the query given up while waiting was never sent");
    t.finish().await;
}

/// One person's full queue holds up nobody else, and on a full server people take turns: with
/// all of one person's slots waiting, the next person's query is behind those, not behind
/// everything that person asked for.
#[tokio::test]
async fn one_persons_queue_does_not_hold_up_others() {
    let t = T::new().await;
    let (addr, _) = slow_prometheus().await;
    let ds = t.create_slow("Langsam", addr).await;
    let editor = t.session_for_role("editor", Some("editor")).await;
    // Room on the server: the editor does not wait for the owner's 24 queries (three rounds).
    let many = || {
        futures_util::future::join_all((0..24).map(|i| {
            let (t, ds) = (&t, &ds);
            async move { t.ask(&t.owner, ds, &format!("slow_1000 + {i}")).await }
        }))
    };
    let quick = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        let r = t.ask(&editor, &ds, "slow_0").await;
        (r, std::time::Instant::now())
    };
    let all = async { (many().await, std::time::Instant::now()) };
    let ((r, answered), (rs, done)) = tokio::join!(quick, all);
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    assert!(rs.iter().all(|r| r.body["results"]["A"]["result"].is_object()));
    assert!(done.duration_since(answered) > Duration::from_millis(1_000), "answered while the others still ran");
    // A server with eight slots, all taken by the owner: the editor is next after them.
    t.set("datasources.max_parallel_queries", json!(8));
    let ((r, answered), (_, done)) = tokio::join!(
        async {
            tokio::time::sleep(Duration::from_millis(200)).await;
            let r = t.ask(&editor, &ds, "slow_0").await;
            (r, std::time::Instant::now())
        },
        async { (many().await, std::time::Instant::now()) }
    );
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    assert!(done.duration_since(answered) > Duration::from_millis(500), "not behind all of the owner's queries");
    t.finish().await;
}
