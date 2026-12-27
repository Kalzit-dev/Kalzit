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
    let answers =
        futures_util::future::join_all(bodies.into_iter().map(|b| t.send(Method::POST, &path, Some(b), Some(&t.owner))))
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
    let (a, b, c) = tokio::join!(
        t.ask(&t.owner, &ds, "slow_600"),
        t.ask(&one, &ds, "slow_600"),
        t.ask(&two, &ds, "slow_600")
    );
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

/// That the query took too long goes to all who asked for that run. Any other error, no slot in
/// time and no memory left included, stays with the request that met it: the others ask
/// themselves.
#[tokio::test]
async fn errors_of_one_request_stay_with_it() {
    let (t, ds, asked) = setup().await;
    let error = |r: &Reply| r.body["results"]["A"]["error"].clone();
    let (a, b) = tokio::join!(t.ask(&t.owner, &ds, "kaputt slow_500"), t.ask(&t.owner, &ds, "kaputt slow_500"));
    assert!(error(&a).is_object() && error(&b).is_object(), "{} {}", a.text, b.text);
    assert_eq!(asked.requests.load(SeqCst), 2, "each asked itself");

    t.set("datasources.query_timeout_secs", json!(2));
    let (a, b) = tokio::join!(t.ask(&t.owner, &ds, "slow_9000"), t.ask(&t.owner, &ds, "slow_9000"));
    assert_eq!((&error(&a)["code"], &error(&b)["code"]), (&json!("query_timeout"), &json!("query_timeout")));
    assert_eq!(asked.requests.load(SeqCst), 3, "one run took too long for both");
    // The first waits its whole time for a slot; who came later then waits itself and gets one.
    let slots = t.state.datasources.take_all_user_slots(&user_id(&t, "joerg").await);
    let free = after(2_600, async move { drop(slots) });
    let (first, later, ()) =
        tokio::join!(t.ask(&t.owner, &ds, "slow_0"), after(1_200, t.ask(&t.owner, &ds, "slow_0")), free);
    assert_eq!(error(&first)["reason"], "query.queued", "{}", first.text);
    assert!(later.body["results"]["A"]["result"].is_object(), "{}", later.text);
    assert_eq!(asked.requests.load(SeqCst), 4);

    // The first may hold next to nothing: its answer is refused or cut. The other's is whole.
    t.set("datasources.max_response_bytes", json!(20));
    let roomy = after(300, async {
        t.set("datasources.max_response_bytes", json!(1_000_000));
        t.ask(&t.owner, &ds, "slow_900").await
    });
    let (tight, roomy) = tokio::join!(t.ask(&t.owner, &ds, "slow_900"), roomy);
    assert_ne!(tight.body["results"]["A"]["result"], roomy.body["results"]["A"]["result"], "{}", tight.text);
    let frame = &roomy.body["results"]["A"]["result"]["frame"];
    assert_eq!(frame["fields"][1]["values"].as_array().map(Vec::len), Some(1), "{}", roomy.text);
    assert_ne!(frame["meta"]["rowsTruncated"], true, "{}", roomy.text);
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
    let model = json!({ "schemaVersion": 1, "title": "Zwei", "variables": [], "panels": [panel("p1", 0), panel("p2", 12)] });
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
