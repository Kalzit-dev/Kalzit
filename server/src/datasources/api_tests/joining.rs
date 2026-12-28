//! Equal queries in flight run once (`flight`), and only where the answer is exactly the
//! caller's own. The source counts what reaches it and answers with that number, so every test
//! sees who got which run.

use std::sync::atomic::Ordering::SeqCst;

use super::slow_source::{Asked, slow_prometheus};
use super::*;
use crate::datasources::cache::CacheUse;
use crate::datasources::{run_queries, run_queries_cached, with_slot_owner};
use crate::shapes::{QueryOutcome, QueryResponse, QueryResult};

/// The number of the run that answered.
fn run_of(r: &Reply) -> Value {
    r.body["results"]["A"]["result"]["frame"]["fields"][1]["values"][0].clone()
}

async fn ctx_of(t: &T, name: &str, role: crate::authz::BuiltinRole) -> crate::authz::OrgCtx {
    crate::authz::OrgCtx {
        user: crate::auth::SessionUser {
            id: user_id(t, name).await,
            email: "x".into(),
            name: "x".into(),
            is_server_admin: 0,
        },
        org_id: t.org.clone(),
        role: role.as_str().into(),
        permissions: role.permissions(),
        at_ms: 0,
        via: crate::authz::AccessVia::Member,
        member: true,
    }
}

async fn setup() -> (T, String, Arc<Asked>) {
    let t = T::new().await;
    let (addr, asked) = slow_prometheus().await;
    let ds = t.create_slow("Langsam", addr).await;
    (t, ds, asked)
}

async fn after<F: Future>(ms: u64, f: F) -> F::Output {
    tokio::time::sleep(Duration::from_millis(ms)).await;
    f.await
}

/// The same person, the same query, the same range: one run answers all of them, whether the
/// source caches or not. Once it is over the source is asked again.
#[tokio::test]
async fn equal_queries_of_one_person_run_once() {
    let (t, ds, asked) = setup().await;
    let (a, b, c) = tokio::join!(
        t.ask(&t.owner, &ds, "slow_800"),
        t.ask(&t.owner, &ds, "slow_800"),
        after(300, t.ask(&t.owner, &ds, "slow_800")),
    );
    for r in [&a, &b, &c] {
        assert!(run_of(r).is_number(), "{}", r.text);
        assert_eq!((run_of(r), r.cache.as_str()), (run_of(&a), "off"), "{}", r.text);
    }
    assert_eq!(asked.requests.load(SeqCst), 1);
    assert_eq!(t.state.datasources.flights.len(), 0);
    // Also twice in one request, as two references.
    let twice = json!([
        { "refId": "A", "datasourceId": ds, "query": { "expr": "slow_300" } },
        { "refId": "B", "datasourceId": ds, "query": { "expr": "slow_300" } }
    ]);
    let r = t.query(&t.owner, twice).await;
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    assert_eq!(r.body["results"]["A"]["result"], r.body["results"]["B"]["result"], "{}", r.text);
    assert_eq!(asked.requests.load(SeqCst), 2);

    // A source that caches keeps the one answer.
    let settings = t.get(&format!("/datasources/{ds}")).await.body["settings"].clone();
    let mut cached = settings.as_object().unwrap().clone();
    cached.insert("cacheEnabled".into(), json!(true));
    let r = t.patch_settings(&ds, Value::Object(cached)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    let (a, b) = tokio::join!(t.ask(&t.owner, &ds, "slow_500"), t.ask(&t.owner, &ds, "slow_500"));
    assert_eq!((a.cache.as_str(), b.cache.as_str()), ("miss", "miss"), "{} {}", a.text, b.text);
    assert_eq!(run_of(&a), run_of(&b));
    let hit = t.ask(&t.owner, &ds, "slow_500").await;
    assert_eq!((hit.cache.as_str(), run_of(&hit)), ("hit", run_of(&a)), "{}", hit.text);
    assert_eq!(asked.requests.load(SeqCst), 3);
    t.finish().await;
}

/// Anything that shapes the answer keeps queries apart: the text, the range, the interval, the
/// data points, the variables, the row limit and the source.
#[tokio::test]
async fn different_queries_never_join() {
    let (t, ds, asked) = setup().await;
    let url = t.get(&format!("/datasources/{ds}")).await.body["settings"]["url"].as_str().unwrap().to_string();
    let addr = url.trim_start_matches("http://").trim_end_matches('/').parse().unwrap();
    let twin = t.create_slow("Zwilling", addr).await;
    let body = |ds: &str, expr: &str, extra: Value| {
        let mut b = json!({ "queries": [{ "refId": "A", "datasourceId": ds, "query": { "expr": expr } }],
                            "timeRange": range() });
        for (k, v) in extra.as_object().unwrap() {
            b[k] = v.clone();
        }
        b
    };
    let mut limited = body(&ds, "slow_700", json!({}));
    limited["queries"][0]["limit"] = json!(5);
    let bodies = [
        body(&ds, "slow_700", json!({})),
        body(&ds, "slow_700 ", json!({})),
        body(&ds, "slow_700", json!({ "timeRange": { "from": 1_700_000_000_000_i64, "to": 1_799_999_999_999_i64 } })),
        body(&ds, "slow_700", json!({ "intervalMs": 900_000_000 })),
        body(&ds, "slow_700", json!({ "maxDataPoints": 10 })),
        body(&ds, "slow_700", json!({ "variables": { "land": "Schweiz" } })),
        limited,
        body(&twin, "slow_700", json!({})),
    ];
    let n = bodies.len();
    let path = t.path("/query");
    let answers = futures_util::future::join_all(
        bodies.into_iter().map(|b| t.send(Method::POST, &path, Some(b), Some(&t.owner))),
    )
    .await;
    assert!(answers.iter().all(|r| r.body["results"]["A"]["result"].is_object()), "{}", answers[0].text);
    assert_eq!(asked.requests.load(SeqCst), n);
    t.finish().await;
}

/// Two people never share a run, also with the same role and rights: whatever a source answers
/// one person belongs to them. The same for two scopes of one person (the AI data rules).
#[tokio::test]
async fn people_never_share_a_run() {
    let (t, ds, asked) = setup().await;
    let one = t.session_for_role("eins", Some("editor")).await;
    let two = t.session_for_role("zwei", Some("editor")).await;
    let (a, b, c) =
        tokio::join!(t.ask(&t.owner, &ds, "slow_600"), t.ask(&one, &ds, "slow_600"), t.ask(&two, &ds, "slow_600"));
    assert_eq!(asked.requests.load(SeqCst), 3);
    let mut runs = [run_of(&a).to_string(), run_of(&b).to_string(), run_of(&c).to_string()];
    runs.sort();
    assert!(runs[0] != runs[1] && runs[1] != runs[2], "{runs:?}");

    let ctx = ctx_of(&t, "eins", crate::authz::BuiltinRole::Editor).await;
    let (free, strict, again) = (
        CacheUse::read(false).scoped("ai:frei"),
        CacheUse::read(false).scoped("ai:streng"),
        CacheUse::read(false).scoped("ai:streng"),
    );
    let _ = tokio::join!(
        direct(&t, &ctx, &ds, Some(&free)),
        direct(&t, &ctx, &ds, Some(&strict)),
        direct(&t, &ctx, &ds, Some(&again))
    );
    assert_eq!(asked.requests.load(SeqCst), 5, "one run per scope");
    t.finish().await;
}

/// Runs `slow_600` as `ctx` past the routes; without `cache` as alert rules and reports do.
async fn direct(t: &T, ctx: &crate::authz::OrgCtx, ds: &str, cache: Option<&CacheUse>) -> String {
    let item = serde_json::from_value(json!({ "refId": "A", "datasourceId": ds, "query": { "expr": "slow_600" } }));
    let (items, vars) = (vec![item.unwrap()], Default::default());
    let range = crate::shapes::TimeRange { from: 1_700_000_000_000, to: 1_700_003_600_000 };
    let QueryResponse { mut results, .. } = match cache {
        Some(cache) => run_queries_cached(&t.state, ctx, items, range, None, None, &vars, None, cache).await,
        None => run_queries(&t.state, ctx, items, range, None, None, &vars).await,
    };
    match results.remove("A") {
        Some(QueryOutcome::Ok { result: QueryResult::Frame { frame }, .. }) => frame.fields()[1].values[0].to_string(),
        other => panic!("{other:?}"),
    }
}

/// Whoever leaves, the first to ask included, stops nobody else; when all left, the source
/// loses its client and nothing is held.
#[tokio::test]
async fn leaving_stops_only_a_run_nobody_waits_for() {
    let (t, ds, asked) = setup().await;
    let first = async { tokio::time::timeout(Duration::from_millis(400), t.ask(&t.owner, &ds, "slow_1200")).await };
    let (gone, stayed) = tokio::join!(first, after(200, t.ask(&t.owner, &ds, "slow_1200")));
    assert!(gone.is_err(), "the first one left");
    assert!(stayed.body["results"]["A"]["result"].is_object(), "{}", stayed.text);
    assert_eq!(asked.requests.load(SeqCst), 1);

    let leave = |ms| tokio::time::timeout(Duration::from_millis(ms), t.ask(&t.owner, &ds, "slow_20000"));
    let (a, b) = tokio::join!(leave(300), leave(500));
    assert!(a.is_err() && b.is_err());
    assert_eq!(asked.requests.load(SeqCst), 2);
    assert_eq!(t.state.datasources.flights.len(), 0);
    let until = std::time::Instant::now() + Duration::from_secs(10);
    while asked.running.load(SeqCst) > 0 {
        assert!(std::time::Instant::now() < until, "the source still works on it");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let slots = t.state.datasources.user_slots(&user_id(&t, "joerg").await);
    assert_eq!(slots.available_permits(), crate::datasources::MAX_PARALLEL_QUERIES_PER_USER);
    t.finish().await;
}

/// A source's error goes to everyone who joined, whoever else was in the request of the run; an
/// error is never kept.
#[tokio::test]
async fn a_sources_error_is_handed_on_but_never_kept() {
    let (t, ds, asked) = setup().await;
    let error = |r: &Reply| r.body["results"]["A"]["error"].clone();
    let (a, b) = tokio::join!(t.ask(&t.owner, &ds, "kaputt slow_500"), t.ask(&t.owner, &ds, "kaputt slow_500"));
    assert!(error(&a).is_object() && error(&a) == error(&b), "{} {}", a.text, b.text);
    assert_eq!(asked.requests.load(SeqCst), 1, "one run failed for both");
    assert!(error(&t.ask(&t.owner, &ds, "kaputt slow_500").await).is_object());
    assert_eq!(asked.requests.load(SeqCst), 2, "an error is not kept");

    let beside = json!([
        { "refId": "A", "datasourceId": ds, "query": { "expr": "kaputt slow_600" } },
        { "refId": "B", "datasourceId": ds, "query": { "expr": "slow_600 + 1" } }
    ]);
    let (a, b) = tokio::join!(t.query(&t.owner, beside), after(200, t.ask(&t.owner, &ds, "kaputt slow_600")));
    assert!(error(&a).is_object() && error(&a) == error(&b), "{} {}", a.text, b.text);
    assert_eq!(asked.requests.load(SeqCst), 4, "two of the first request and none of the second");

    // The same time limit ends the run for everyone, whoever else was in the request.
    t.set("datasources.query_timeout_secs", json!(2));
    let beside = json!([
        { "refId": "A", "datasourceId": ds, "query": { "expr": "slow_9000" } },
        { "refId": "B", "datasourceId": ds, "query": { "expr": "slow_0 + 2" } }
    ]);
    let (a, b) = tokio::join!(t.query(&t.owner, beside), after(200, t.ask(&t.owner, &ds, "slow_9000")));
    for r in [&a, &b] {
        assert_eq!(error(r)["reason"], "query.timeout", "{}", r.text);
    }
    assert_eq!(asked.requests.load(SeqCst), 6);
    t.finish().await;
}

/// Several panels with a second query each and one that fails: all get the source's error when the
/// one run ends, not one after another.
#[tokio::test]
async fn a_failing_source_fails_everyone_at_once() {
    let (t, ds, asked) = setup().await;
    let request = |i: usize| {
        json!([
            { "refId": "A", "datasourceId": ds, "query": { "expr": "kaputt slow_1500" } },
            { "refId": "B", "datasourceId": ds, "query": { "expr": format!("slow_1500 + {i}") } }
        ])
    };
    let started = std::time::Instant::now();
    let answers = futures_util::future::join_all((0..5).map(|i| t.query(&t.owner, request(i)))).await;
    let took = started.elapsed();
    let error = |r: &Reply| r.body["results"]["A"]["error"].clone();
    for r in &answers {
        assert_eq!(error(r)["code"], "datasource_error", "{}", r.text);
        assert_eq!(error(r), error(&answers[0]), "the error of the one run");
        assert!(r.body["results"]["B"]["result"].is_object(), "{}", r.text);
    }
    assert_eq!(asked.requests.load(SeqCst), 1 + 5);
    assert!(took < Duration::from_millis(2_900), "a second run was waited for: {took:?}");
    t.finish().await;
}

/// Whoever joined a run that is not theirs to use goes on in its slot, not behind everything
/// asked for meanwhile, and the others who joined share that next run.
#[tokio::test]
async fn asking_again_keeps_the_place_in_the_queue() {
    let (t, ds, asked) = setup().await;
    let (told, runs) = told(&t).await;
    let short = json!({ "short": true, "ms": 800 });
    let again = || json!([{ "refId": "A", "datasourceId": told, "query": short }]);
    let error = |r: &Reply| r.body["results"]["A"]["error"].is_object();
    let beside = json!([
        { "refId": "A", "datasourceId": told, "query": short },
        { "refId": "B", "datasourceId": ds, "query": { "expr": "slow_4000 + 100" } }
    ]);
    // With the six here all eight slots are taken; eight more wait behind them.
    let others = after(
        200,
        futures_util::future::join_all((0..14).map(|i| {
            let (t, ds) = (&t, &ds);
            async move { t.ask(&t.owner, ds, &format!("slow_4000 + {i}")).await }
        })),
    );
    let joined = after(400, async {
        let answers = tokio::join!(t.query(&t.owner, again()), t.query(&t.owner, again()), t.query(&t.owner, again()));
        (answers, std::time::Instant::now())
    });
    let started = std::time::Instant::now();
    let (_, _, ((a, b, c), done)) = tokio::join!(t.query(&t.owner, beside), others, joined);
    assert!(error(&a) && error(&b) && error(&c), "{}", a.text);
    let took = done.duration_since(started);
    assert!(took < Duration::from_millis(3_500), "they waited behind the others: {took:?}");
    assert_eq!(runs.load(SeqCst), 1 + 1, "the three shared one more run");
    assert_eq!(asked.requests.load(SeqCst), 1 + 14);
    t.finish().await;
}

/// All the runs somebody waits for take no longer than one wait and one time limit together. When
/// that is used up they get what the last run said, not that a query ran too long.
#[tokio::test]
async fn asking_again_has_one_time_limit_for_everything() {
    let t = T::new().await;
    let (ds, runs) = told(&t).await;
    t.set("datasources.query_timeout_secs", json!(2));
    // Every request has a second query and too little memory, so none of the errors is handed on.
    let started = std::time::Instant::now();
    let mut answers = futures_util::future::join_all((0..3).map(|i| {
        let queries = json!([
            { "refId": "A", "datasourceId": ds, "query": { "short": true, "ms": 1_500 } },
            { "refId": "B", "datasourceId": ds, "query": { "ms": 0, "n": i } }
        ]);
        let answer = t.query(&t.owner, queries);
        async move {
            let r = answer.await;
            (started.elapsed(), r.body["results"]["A"]["error"].clone())
        }
    }))
    .await;
    answers.sort_by_key(|(at, _)| *at);
    // The first run ends after 1.5 s, the second after 3 s; the third would after 4.5 s, but a
    // wait and a time limit of 2 s each are over.
    for ((at, error), (from, to)) in answers.iter().zip([(1_400, 2_900), (2_900, 3_900), (3_900, 6_000)]) {
        assert_eq!((&error["code"], &error["reason"]), (&json!("datasource_error"), &json!("source.error")));
        let in_time = (from..to).contains(&(at.as_millis() as u64));
        assert!(in_time, "{at:?} is not within {from} to {to} ms: {answers:?}");
    }
    assert_eq!(answers[1].1, answers[2].1, "the error of the last run that ended");
    assert_ne!(answers[0].1, answers[1].1);
    assert_eq!(runs.load(SeqCst), 3 + 3);
    t.finish().await;
}

/// A fault of Kalzit in a run, also one the source reports as its failure, stays with whoever ran
/// it: the others ask again, and when their time is up they are not told of that fault.
#[tokio::test]
async fn a_fault_of_kalzit_is_never_handed_on() {
    let t = T::new().await;
    let (ds, runs) = told(&t).await;
    t.set("datasources.query_timeout_secs", json!(2));
    let ask =
        || t.query(&t.owner, json!([{ "refId": "A", "datasourceId": ds, "query": { "faultFrom": 1, "ms": 1_500 } }]));
    let (a, b, c) = tokio::join!(ask(), ask(), ask());
    let mut reasons = [&a, &b, &c].map(|r| r.body["results"]["A"]["error"]["reason"].as_str().unwrap().to_string());
    reasons.sort();
    // The first two ran it; the third had its turn after 3 s and no more than 4 s in all.
    assert_eq!(reasons, ["internal", "internal", "query.timeout"], "{} {} {}", a.text, b.text, c.text);
    assert_eq!(runs.load(SeqCst), 3);
    t.finish().await;
}

/// A fault of Kalzit in the last run does not hide what the source said in the run before.
#[tokio::test]
async fn a_fault_of_kalzit_keeps_the_sources_last_error() {
    let t = T::new().await;
    let (ds, _) = told(&t).await;
    t.set("datasources.query_timeout_secs", json!(2));
    // As above none of the errors is handed on. The first run of A and the three of B start at
    // once; the next run of A, the fifth in all, has the fault.
    let answers = futures_util::future::join_all((0..3).map(|i| {
        let queries = json!([
            { "refId": "A", "datasourceId": ds, "query": { "short": true, "faultFrom": 5, "ms": 1_500 } },
            { "refId": "B", "datasourceId": ds, "query": { "ms": 0, "n": i } }
        ]);
        t.query(&t.owner, queries)
    }))
    .await;
    let errors: Vec<Value> = answers.iter().map(|r| r.body["results"]["A"]["error"].clone()).collect();
    let (faults, said): (Vec<&Value>, Vec<&Value>) = errors.iter().partition(|e| e["reason"] == "internal");
    assert_eq!((faults.len(), said.len()), (1, 2), "{errors:?}");
    assert_eq!(said[0]["reason"], "source.error", "{errors:?}");
    assert_eq!(said[0], said[1], "the third gets the error of the first run");
    t.finish().await;
}

/// Secrets that Kalzit's database does not give out are its fault, not the source's: everyone
/// reads them again.
#[tokio::test]
async fn unreadable_secrets_are_not_handed_on() {
    let t = T::new().await;
    let (ds, runs) = told(&t).await;
    sqlx::query("ALTER TABLE datasource_secrets RENAME TO secrets_gone").execute(&t.state.db).await.unwrap();
    // All three wait for a slot, so they share the run that starts with it.
    let slots = t.state.datasources.take_all_user_slots(&user_id(&t, "joerg").await);
    let before = t.state.datasources.connection_builds.load(SeqCst);
    let ask = || t.query(&t.owner, json!([{ "refId": "A", "datasourceId": ds, "query": {} }]));
    let (a, b, c, ()) = tokio::join!(ask(), ask(), ask(), after(1_500, async move { drop(slots) }));
    for r in [&a, &b, &c] {
        assert_eq!(r.body["results"]["A"]["error"]["reason"], "secrets.unreadable", "{}", r.text);
    }
    assert_eq!(t.state.datasources.connection_builds.load(SeqCst) - before, 3, "each tried it");
    assert_eq!(runs.load(SeqCst), 0);
    t.finish().await;
}

/// A network profile Kalzit cannot read is its fault (`internal`, never handed on); one that does
/// not exist is the source's settings.
#[tokio::test]
async fn an_unread_network_profile_is_a_fault_of_kalzit() {
    let t = T::new().await;
    let settings = json!({ "networkProfile": "weg" });
    let reason = async || {
        let proxy = crate::datasources::source_proxy(&t.state, &t.org, "prometheus", &settings).await;
        proxy.expect_err("no such profile").detail().reason
    };
    assert_eq!(reason().await, "network.profile_unavailable");
    // The profiles are read again after a few seconds.
    sqlx::query("ALTER TABLE network_profiles RENAME TO profiles_gone").execute(&t.state.db).await.unwrap();
    t.clock.advance_ms(60_000);
    assert_eq!(reason().await, "internal");
    t.finish().await;
}

/// What a run could not hold because the server's memory was full is not handed on, also when it
/// had its request to itself; with room again one run answers everyone.
#[tokio::test]
async fn a_full_server_in_a_joined_run_stays_with_that_run() {
    let t = T::new().await;
    let (ds, runs) = told(&t).await;
    let ask = || t.query(&t.owner, json!([{ "refId": "A", "datasourceId": ds, "query": { "bytes": 5_000 } }]));
    t.set("datasources.max_inflight_bytes", json!(1_000));
    let (a, b) = tokio::join!(ask(), ask());
    let error = |r: &Reply| r.body["results"]["A"]["error"].clone();
    assert!(error(&a).is_object() && error(&b).is_object(), "{} {}", a.text, b.text);
    assert_ne!(error(&a), error(&b), "each ran it");
    assert_eq!(runs.load(SeqCst), 2);

    t.set("datasources.max_inflight_bytes", json!(1_000_000));
    let (a, b) = tokio::join!(ask(), ask());
    for r in [&a, &b] {
        assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    }
    assert_eq!(runs.load(SeqCst), 3);
    t.finish().await;
}

/// A run keeps the limits it started with, so whoever asks after a change of one starts their own.
#[tokio::test]
async fn a_run_from_before_a_change_of_limits_is_not_joined() {
    let (t, ds, asked) = setup().await;
    let ask = || t.ask(&t.owner, &ds, "slow_3500");
    let changed = |ms, key: &'static str, value: Value| {
        let (t, ask) = (&t, &ask);
        async move {
            tokio::time::sleep(Duration::from_millis(ms)).await;
            t.set(key, value);
            ask().await
        }
    };
    let (a, b, c, d, e) = tokio::join!(
        ask(),
        changed(500, "datasources.query_timeout_secs", json!(20)),
        changed(1_000, "datasources.max_response_bytes", json!(2_000_000)),
        changed(1_500, "datasources.max_rows", json!(500)),
        after(2_000, ask()),
    );
    for r in [&a, &b, &c, &d, &e] {
        assert!(run_of(r).is_number(), "{}", r.text);
    }
    assert_eq!(asked.requests.load(SeqCst), 4, "one run for each set of limits");
    assert_eq!(run_of(&d), run_of(&e), "with the same limits they share one");
    t.finish().await;
}

/// Who joins later waits their own time for a slot: the first gives up, the run keeps its place.
#[tokio::test]
async fn everyone_waits_their_own_time_for_a_slot() {
    let (t, ds, asked) = setup().await;
    t.set("datasources.query_timeout_secs", json!(2));
    let slots = t.state.datasources.take_all_user_slots(&user_id(&t, "joerg").await);
    let free = after(2_600, async move { drop(slots) });
    let (first, later, ()) =
        tokio::join!(t.ask(&t.owner, &ds, "slow_0"), after(1_200, t.ask(&t.owner, &ds, "slow_0")), free);
    assert_eq!(first.body["results"]["A"]["error"]["reason"], "query.queued", "{}", first.text);
    assert!(later.body["results"]["A"]["result"].is_object(), "{}", later.text);
    assert_eq!(asked.requests.load(SeqCst), 1);
    t.finish().await;
}

/// A plugin kind that takes its time (`ms`, 600 by default) and answers with the reference id it
/// was told. Asked for `panik` it panics on its first query, from run `faultFrom` on it fails by
/// a fault of Kalzit, asked for `short` it finds too little memory for its answer, as it does when its
/// answer takes more `bytes` than there are, and fails with the number of its run.
struct Told(Arc<std::sync::atomic::AtomicUsize>);

#[async_trait::async_trait]
impl crate::datasources::DataSourcePlugin for Told {
    fn kind(&self) -> &'static str {
        "told"
    }
    fn shapes(&self) -> &'static [crate::shapes::Shape] {
        &[crate::shapes::Shape::Frame]
    }
    fn check_settings(&self, _: &Value) -> Result<(), crate::datasources::FieldError> {
        Ok(())
    }
    async fn health(&self, _: &crate::datasources::Connection) -> crate::datasources::Health {
        crate::datasources::Health::connected("Told", "1", false)
    }
    async fn schema(
        &self,
        _: &crate::datasources::Connection,
    ) -> Result<crate::datasources::SourceSchema, crate::datasources::SourceError> {
        Ok(crate::datasources::SourceSchema::Metrics { metrics: vec![], labels: vec![] })
    }
    async fn query(
        &self,
        _: &crate::datasources::Connection,
        req: crate::datasources::SourceQuery,
    ) -> Result<QueryResult, crate::datasources::SourceError> {
        let run = self.0.fetch_add(1, SeqCst) + 1;
        tokio::time::sleep(Duration::from_millis(req.query["ms"].as_u64().unwrap_or(600))).await;
        if req.query["faultFrom"].as_u64().is_some_and(|from| run as u64 >= from) {
            return Err(crate::datasources::SourceError::failed("internal", "a helper task stopped"));
        }
        let bytes = req.query["bytes"].as_u64().unwrap_or(0) as usize;
        if !req.limits.budget.take(if req.query["short"] == true { usize::MAX } else { bytes }) {
            return Err(crate::datasources::SourceError::from_source(format!("run {run} failed")));
        }
        assert!(!(run == 1 && req.query["panik"] == true), "the first query breaks off");
        let field = crate::shapes::Field {
            name: "ref".into(),
            field_type: crate::shapes::FieldType::String,
            unit: None,
            values: vec![json!(req.ref_id)],
            labels: None,
        };
        Ok(QueryResult::Frame { frame: crate::shapes::Frame::new(vec![field]).unwrap() })
    }
}

async fn told(t: &T) -> (String, Arc<std::sync::atomic::AtomicUsize>) {
    let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let kind = crate::datasources::Kind {
        name: "Told",
        hint_key: "datasources.kinds.told.hint",
        settings: &[],
        plugin: Arc::new(Told(asked.clone())),
    };
    let origin = crate::datasources::registry::Origin::Plugin { version: "1.0.0".into() };
    t.state.datasources.kinds.register(kind, origin).unwrap();
    let r = t.post("/datasources", json!({ "name": "Told", "kind": "told", "settings": {} })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    (r.body["id"].as_str().unwrap().to_string(), asked)
}

/// A panic in a run hands on nothing: everyone who waited for it runs the query themselves, so
/// one that panics again fails only for whom it does.
#[tokio::test]
async fn a_panic_in_a_joined_run_hands_on_nothing() {
    let t = T::new().await;
    let (ds, asked) = told(&t).await;
    let item = || json!([{ "refId": "A", "datasourceId": ds, "query": { "panik": true } }]);
    let (a, b, c) = tokio::join!(
        t.query(&t.owner, item()),
        after(200, t.query(&t.owner, item())),
        after(200, t.query(&t.owner, item()))
    );
    for r in [&a, &b, &c] {
        assert_eq!(r.body["results"]["A"]["result"]["frame"]["fields"][0]["values"], json!(["A"]), "{}", r.text);
    }
    assert_eq!(asked.load(SeqCst), 1 + 3, "the run that broke off, then one each");
    assert_eq!(t.state.datasources.flights.len(), 0);
    let slots = t.state.datasources.user_slots(&user_id(&t, "joerg").await);
    assert_eq!(slots.available_permits(), crate::datasources::MAX_PARALLEL_QUERIES_PER_USER);
    t.finish().await;
}

/// A plugin is told the reference id and may answer with it, so queries that differ in it never
/// share an answer, in flight or from the cache; equal ones do.
#[tokio::test]
async fn a_plugins_answer_is_never_handed_to_another_reference_id() {
    let t = T::new().await;
    let (ds, asked) = told(&t).await;
    let item = |id: &str| json!([{ "refId": id, "datasourceId": ds, "query": {} }]);
    let of = |r: &Reply, id: &str| r.body["results"][id]["result"]["frame"]["fields"][0]["values"][0].clone();
    let (a, b, again) =
        tokio::join!(t.query(&t.owner, item("A")), t.query(&t.owner, item("B")), t.query(&t.owner, item("A")));
    assert_eq!((of(&a, "A"), of(&b, "B"), of(&again, "A")), (json!("A"), json!("B"), json!("A")), "{}", b.text);
    assert_eq!(asked.load(SeqCst), 2);

    let r = t.patch_settings(&ds, json!({ "cacheEnabled": true })).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    let first = t.query(&t.owner, item("A")).await;
    let other = t.query(&t.owner, item("B")).await;
    let hit = t.query(&t.owner, item("A")).await;
    assert_eq!((first.cache.as_str(), other.cache.as_str(), hit.cache.as_str()), ("miss", "miss", "hit"));
    assert_eq!((of(&other, "B"), of(&hit, "A")), (json!("B"), json!("A")));
    t.finish().await;
}

/// A run from before a change of rights or of the source is not joined, and "Refresh" asks the
/// source itself.
#[tokio::test]
async fn changes_and_refresh_start_a_run_of_their_own() {
    let (t, ds, asked) = setup().await;
    let cache = t.state.datasources.query_cache();
    let (_, r) = tokio::join!(
        t.ask(&t.owner, &ds, "slow_900"),
        after(300, async {
            cache.rights_changed(Some(&t.org));
            t.ask(&t.owner, &ds, "slow_900").await
        })
    );
    assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
    assert_eq!(asked.requests.load(SeqCst), 2, "after a change of rights");
    let _ = tokio::join!(
        t.ask(&t.owner, &ds, "slow_900"),
        after(300, async {
            cache.forget_datasource(&ds);
            t.ask(&t.owner, &ds, "slow_900").await
        })
    );
    assert_eq!(asked.requests.load(SeqCst), 4, "after a change of the source");
    let body = json!({ "queries": [{ "refId": "A", "datasourceId": ds, "query": { "expr": "slow_900" } }],
                       "timeRange": range(), "refresh": true });
    let path = t.path("/query");
    let refresh = after(300, t.send(Method::POST, &path, Some(body), Some(&t.owner)));
    let (old, new) = tokio::join!(t.ask(&t.owner, &ds, "slow_900"), refresh);
    assert_ne!(run_of(&old), run_of(&new));
    assert_eq!(asked.requests.load(SeqCst), 6, "refresh");
    t.finish().await;
}

/// Visitors of public links run as the link's creator: they join each other, never what the
/// creator runs signed in, and the creator never waits in the visitors' slots.
#[tokio::test]
async fn visitors_join_only_visitors() {
    let (t, ds, asked) = setup().await;
    let ctx = ctx_of(&t, "joerg", crate::authz::BuiltinRole::Owner).await;
    let use_ = CacheUse::read(false);
    let visitor = || with_slot_owner(format!("public:{}", t.org), direct(&t, &ctx, &ds, Some(&use_)));
    let (a, b, creator, other) = tokio::join!(
        visitor(),
        visitor(),
        direct(&t, &ctx, &ds, Some(&use_)),
        with_slot_owner("public:andere".into(), direct(&t, &ctx, &ds, Some(&use_)))
    );
    assert_eq!(a, b);
    assert!(creator != a && other != a && other != creator, "{a} {creator} {other}");
    assert_eq!(asked.requests.load(SeqCst), 3);
    t.finish().await;
}

/// Alert rules, reports and everything else that runs without someone looking (`run_queries`)
/// ask the source themselves, also while the same query runs for a person.
#[tokio::test]
async fn alert_rules_and_reports_never_join() {
    let (t, ds, asked) = setup().await;
    let ctx = ctx_of(&t, "joerg", crate::authz::BuiltinRole::Owner).await;
    let use_ = CacheUse::read(false);
    let runs =
        tokio::join!(direct(&t, &ctx, &ds, Some(&use_)), direct(&t, &ctx, &ds, None), direct(&t, &ctx, &ds, None));
    assert!(runs.0 != runs.1 && runs.1 != runs.2 && runs.0 != runs.2, "{runs:?}");
    assert_eq!(asked.requests.load(SeqCst), 3);

    // Two rules with the same query.
    let query: crate::alerting::rule::RuleQuery =
        serde_json::from_value(json!({ "query": { "expr": "slow_600" } })).unwrap();
    let range = crate::shapes::TimeRange { from: 1_700_000_000_000, to: 1_700_003_600_000 };
    let limit = Duration::from_secs(20);
    let rule = || crate::alerting::evaluate::run_query(&t.state, &ctx, &ds, &query, range, limit);
    let (a, b) = tokio::join!(rule(), rule());
    assert!(a.is_ok() && b.is_ok());
    assert_eq!(asked.requests.load(SeqCst), 5, "two rules");

    // A report of a dashboard with two panels of the same query.
    let panel = |id: &str, x: i64| {
        json!({ "id": id, "type": "table", "title": id, "grid": { "x": x, "y": 0, "w": 12, "h": 8 },
                "targets": [{ "refId": "A", "datasourceId": ds, "query": { "expr": "slow_600" } }],
                "transformations": [], "options": {}, "fieldConfig": {} })
    };
    let model =
        json!({ "schemaVersion": 1, "title": "Zwei", "variables": [], "panels": [panel("p1", 0), panel("p2", 12)] });
    let created = t.post("/dashboards", json!({ "model": model })).await;
    assert_eq!(created.status, StatusCode::CREATED, "{}", created.text);
    let spec = crate::reports::gather::Spec {
        dashboard_id: created.body["id"].as_str().unwrap(),
        panel_ids: None,
        time_range: Some(("now-6h", "now")),
        variables: &Default::default(),
        zone: chrono_tz::UTC,
    };
    let budget = crate::reports::gather::Budget::new(1_000_000, false);
    let gathered = crate::reports::gather::gather(&t.state, &ctx, &spec, 1_800_000_000_000, &budget).await;
    assert!(gathered.is_ok());
    assert_eq!(asked.requests.load(SeqCst), 7, "a report's two panels");
    t.finish().await;
}
