//! What a range and "only the latest value" read from Zabbix (PERF-Z1), against the fake of
//! `fake`: raw values wherever they fit, hourly trends only for the reasons the answer names.

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::fake::{DAY, Fake, FakeItem, HOUR, serve};
use super::*;
use crate::datasources::Limits;
use crate::datasources::frame::ResponseBudget;
use crate::datasources::json_documents::test_connection;
use crate::datasources::targets::TargetPolicy;
use crate::shapes::{Frame, TimeRange};

/// The start of the running hour: every range here ends there.
fn hour() -> i64 {
    chrono::Utc::now().timestamp().div_euclid(HOUR) * HOUR
}

/// A Zabbix half an hour later: the hour that began at `hour()` is still running there.
fn zabbix(items: Vec<FakeItem>) -> Fake {
    Fake::new(items, hour() + HOUR / 2)
}

async fn ask(fake: &Fake, query: Value, from: i64, till: i64, max_rows: usize) -> Result<Frame, SourceError> {
    let url = serve(fake.clone()).await;
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    let conn = test_connection(json!({ "url": url }), &[("apiToken", "good-token-0123456789")], policy).await;
    let ids: Vec<String> = fake.items.iter().map(|i| i.id.to_string()).collect();
    let req = SourceQuery {
        ref_id: "A".into(),
        query,
        range: TimeRange { from: from * 1000, to: till * 1000 },
        interval_ms: 60_000,
        max_data_points: Some(1_000),
        variables: serde_json::from_value(json!({ "items": ids })).unwrap(),
        identifier_variables: None,
        limits: Limits {
            timeout: Duration::from_secs(60),
            max_rows,
            budget: ResponseBudget::new(256 << 20),
            pattern: Default::default(),
        },
        cursor: None,
        filters: Vec::new(),
    };
    match Zabbix.query(&conn, req).await? {
        QueryResult::Frame { frame } => Ok(frame),
        _ => panic!("frame"),
    }
}

fn codes(frame: &Frame) -> Vec<String> {
    let meta = serde_json::to_value(frame).unwrap()["meta"].clone();
    meta["notices"].as_array().into_iter().flatten().map(|n| n["code"].as_str().unwrap().to_string()).collect()
}

fn truncated(frame: &Frame) -> bool {
    serde_json::to_value(frame).unwrap()["meta"]["rowsTruncated"] == true
}

/// The times of the frame in Unix seconds.
fn times(frame: &Frame) -> Vec<i64> {
    frame.fields()[0].values.iter().map(|t| t.as_i64().unwrap() / 1000).collect()
}

/// The values of an item's field without the gaps.
fn values(frame: &Frame, field: usize) -> Vec<Value> {
    frame.fields()[field].values.iter().filter(|v| !v.is_null()).cloned().collect()
}

/// The label `trend` of each item's field.
fn trend_labels(frame: &Frame) -> Vec<Option<&str>> {
    frame.fields()[1..].iter().map(|f| f.labels.as_ref().unwrap().get("trend").map(String::as_str)).collect()
}

/// All items of the fake, with more options.
fn all(extra: Value) -> Value {
    let mut q = json!({ "itemid": "$items" });
    q.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    q
}

#[tokio::test]
async fn raw_values_that_fit_are_read_as_they_are() {
    let end = hour();
    let item = FakeItem::new(1, end - 40 * DAY, 300, end);
    let fake = zabbix(vec![item.clone()]);
    let frame = ask(&fake, all(json!({})), end - 2 * DAY, end, 1_000).await.unwrap();
    let clocks = item.clocks(end - 2 * DAY, end);
    assert_eq!(clocks.len(), 577);
    assert_eq!(times(&frame), clocks);
    let expected: Vec<Value> = clocks.iter().map(|c| json!(item.number(*c))).collect();
    assert_eq!(frame.fields()[1].values, expected);
    assert_eq!(trend_labels(&frame), [None]);
    assert!(codes(&frame).is_empty() && !truncated(&frame), "{:?}", codes(&frame));
    assert_eq!(fake.methods(), ["item.get", "history.get"]);
}

#[tokio::test]
async fn an_empty_range_is_an_empty_field() {
    let end = hour();
    let fake = zabbix(vec![FakeItem::new(1, end - 2 * DAY, 60, end - DAY)]);
    let frame = ask(&fake, all(json!({})), end - 6 * HOUR, end, 1_000).await.unwrap();
    assert_eq!(frame.fields().len(), 2);
    assert!(times(&frame).is_empty() && codes(&frame).is_empty());
}

#[tokio::test]
async fn one_failing_history_type_fails_the_query() {
    let end = hour();
    let mut fake = zabbix(vec![FakeItem::new(1, end - DAY, 60, end), FakeItem::new(2, end - DAY, 60, end).text()]);
    fake.broken_type = Some(4);
    let e = ask(&fake, all(json!({})), end - HOUR, end, 1_000).await.unwrap_err();
    assert_eq!(e.detail().reason, "zabbix.error", "half an answer is none");
}

#[tokio::test]
async fn a_cut_keeps_the_newest_values() {
    let end = hour();
    let fake = zabbix(vec![FakeItem::new(1, end - 3 * DAY, 60, end).text()]);
    let frame = ask(&fake, all(json!({})), end - 2 * DAY, end, 100).await.unwrap();
    let t = times(&frame);
    assert_eq!((t.len(), t[0], t[99]), (100, end - 99 * 60, end));
    assert!(truncated(&frame));
    assert_eq!(codes(&frame), ["zabbix.newest_rows"], "text has no trends");
}

#[tokio::test]
async fn a_range_under_a_day_never_takes_trends_on_its_own() {
    let end = hour();
    let fake = zabbix((1..=2).map(|n| FakeItem::new(n, end - DAY, 10, end)).collect());
    let frame = ask(&fake, all(json!({})), end - 6 * HOUR, end, 1_000).await.unwrap();
    assert_eq!(times(&frame).len(), 500);
    assert_eq!(times(&frame).last(), Some(&end));
    assert_eq!(codes(&frame), ["zabbix.newest_rows"]);
    assert_eq!(fake.methods(), ["item.get", "history.get"]);
}

#[tokio::test]
async fn too_many_raw_values_become_hourly_averages_and_say_so() {
    let end = hour();
    let fake = zabbix((1..=2).map(|n| FakeItem::new(n, end - 20 * DAY, 60, end)).collect());
    let frame = ask(&fake, all(json!({})), end - 7 * DAY, end, 1_000).await.unwrap();
    let hours: Vec<i64> = (0..7 * 24).map(|h| end - 7 * DAY + h * HOUR).collect();
    assert_eq!(times(&frame), hours, "one value per hour over the whole range");
    // 60 values from 0 to 9 in turn.
    assert!(frame.fields()[1..].iter().all(|f| f.values.iter().all(|v| *v == json!(4.5))));
    assert_eq!(trend_labels(&frame), [Some("avg"), Some("avg")]);
    assert!(!truncated(&frame));
    assert_eq!(codes(&frame), ["values.hourly_avg", "zabbix.trends_items", "zabbix.trends_rows"]);
    // Counted by Zabbix, not read and thrown away.
    assert_eq!(fake.methods(), ["item.get", "history.get", "trend.get"]);
    assert_eq!(fake.seen.lock().unwrap()[1].params["countOutput"], true);
}

#[tokio::test]
async fn few_values_of_a_young_item_stay_raw() {
    let end = hour();
    // By its interval 7 days would hold 10,081 values; it exists for two hours.
    let fake = zabbix(vec![FakeItem::new(1, end - 2 * HOUR, 60, end)]);
    let frame = ask(&fake, all(json!({})), end - 7 * DAY, end, 1_000).await.unwrap();
    assert_eq!(times(&frame).len(), 121);
    assert_eq!(trend_labels(&frame), [None]);
    assert!(codes(&frame).is_empty());
}

#[tokio::test]
async fn an_interval_only_zabbix_knows_is_settled_by_the_values() {
    let end = hour();
    let mut item = FakeItem::new(1, end - 20 * DAY, 60, end);
    item.delay = "{$DELAY}".into();
    let fake = zabbix(vec![item, FakeItem::new(2, end - 20 * DAY, 3 * HOUR, end).text()]);
    let frame = ask(&fake, all(json!({})), end - 7 * DAY, end, 1_000).await.unwrap();
    assert_eq!(trend_labels(&frame), [Some("avg"), None], "text has none and stays raw");
    assert_eq!(times(&frame).first(), Some(&(end - 7 * DAY)));
    assert_eq!(values(&frame, 2).len(), 57, "every text of the range");
    assert_eq!(codes(&frame), ["values.hourly_avg", "zabbix.trends_items", "zabbix.trends_rows"]);
}

#[tokio::test]
async fn a_range_older_than_the_raw_values_reads_trends_per_item() {
    let end = hour();
    // Raw values are kept for 31 days; the second item is so new that it has no trend yet.
    let young = FakeItem::new(2, end - 600, 60, end);
    let old = FakeItem::new(1, end - 90 * DAY, HOUR, end);
    let mut fake = zabbix(vec![old, young]);
    // An hour that is over would give the young item its first trend; its trends are off.
    fake.items[1].trends = "0".into();
    let frame = ask(&fake, all(json!({})), end - 60 * DAY, end, 100_000).await.unwrap();
    assert_eq!(times(&frame).first(), Some(&(end - 60 * DAY)), "the part whose raw values are gone too");
    assert_eq!(trend_labels(&frame), [Some("avg"), None]);
    assert_eq!(values(&frame, 2).len(), 11);
    assert_eq!(codes(&frame), ["values.hourly_avg", "zabbix.trends_items", "zabbix.trends_age"]);
    assert!(!truncated(&frame));
}

#[tokio::test]
async fn an_item_without_a_trend_yet_keeps_its_raw_values() {
    let end = hour();
    // Its only values lie in the hour that has just begun, which has no trend.
    let fake = zabbix(vec![FakeItem::new(1, end, 60, end)]);
    let frame = ask(&fake, all(json!({})), end - 60 * DAY, end, 100_000).await.unwrap();
    assert_eq!(times(&frame), [end]);
    assert_eq!(trend_labels(&frame), [None]);
    assert!(codes(&frame).is_empty());
    assert_eq!(fake.methods(), ["item.get", "trend.get", "history.get"]);
}

#[tokio::test]
async fn a_token_without_trends_still_reads_raw_values() {
    let end = hour();
    let mut fake = zabbix(vec![FakeItem::new(1, end - 20 * DAY, 60, end)]);
    fake.refused = vec!["trend.get"];
    let frame = ask(&fake, all(json!({})), end - 7 * DAY, end, 1_000).await.unwrap();
    assert_eq!(times(&frame).len(), 1_000);
    assert_eq!(times(&frame).last(), Some(&end));
    assert_eq!(codes(&frame), ["zabbix.newest_rows", "zabbix.trends_refused"]);
    // Asked for by name, a refusal is an error.
    let e = ask(&fake, all(json!({ "values": "trends" })), end - 7 * DAY, end, 1_000).await.unwrap_err();
    assert_eq!(e.detail().reason, "zabbix.error");
}

#[tokio::test]
async fn the_query_can_ask_for_raw_values_or_trends() {
    let end = hour();
    let fake =
        zabbix(vec![FakeItem::new(1, end - 20 * DAY, 60, end), FakeItem::new(2, end - 20 * DAY, HOUR, end).text()]);
    let raw = ask(&fake, all(json!({ "values": "history" })), end - 7 * DAY, end, 1_000).await.unwrap();
    assert_eq!(times(&raw).len(), 500, "raw values, cut at the limit");
    assert_eq!(codes(&raw), ["zabbix.newest_rows"]);
    assert!(!fake.methods().contains(&"trend.get".to_string()));
    let hours = |trend: &str| all(json!({ "values": "trends", "trend": trend }));
    let max = ask(&fake, hours("max"), end - 3 * HOUR, end, 1_000).await.unwrap();
    assert_eq!(trend_labels(&max), [Some("max"), None]);
    assert_eq!(values(&max, 1), [json!(9.0), json!(9.0), json!(9.0)]);
    assert_eq!(codes(&max), ["values.hourly_max", "zabbix.trends_items", "zabbix.no_trends"]);
    let min = ask(&fake, hours("min"), end - 3 * HOUR, end, 1_000).await.unwrap();
    assert_eq!(values(&min, 1), [json!(0.0), json!(0.0), json!(0.0)]);
}

#[tokio::test]
async fn trends_beyond_the_row_limit_are_the_newest_hours() {
    let end = hour();
    let fake = zabbix((1..=10).map(|n| FakeItem::new(n, end - 200 * DAY, 1_800, end)).collect());
    let frame = ask(&fake, all(json!({})), end - 100 * DAY, end, 1_000).await.unwrap();
    let t = times(&frame);
    // 100 rows for ten items: the hours that are over, the running one takes none of them.
    assert_eq!((t.len(), t[0], t[99]), (100, end - 100 * HOUR, end - HOUR));
    assert!(truncated(&frame));
    assert!(codes(&frame).contains(&"zabbix.newest_rows".to_string()));
    let seen = fake.seen.lock().unwrap();
    let trend = seen.iter().find(|s| s.method == "trend.get").unwrap();
    assert_eq!(trend.params["time_from"], end - 100 * HOUR, "older hours are not even asked for");
}

#[tokio::test]
async fn hours_that_just_fit_are_not_a_cut() {
    let end = hour();
    let fake = zabbix(vec![FakeItem::new(1, end - 10 * DAY, 60, end + HOUR / 2)]);
    // From within an hour to within the running one: 48 full hours, as many as the limit takes.
    let (from, till) = (end - 48 * HOUR - 600, end + 900);
    let frame = ask(&fake, all(json!({})), from, till, 48).await.unwrap();
    assert_eq!(times(&frame), (1..=48).rev().map(|h| end - h * HOUR).collect::<Vec<_>>());
    assert!(!truncated(&frame), "the cut hours at both ends have no trend to leave out");
    assert_eq!(codes(&frame)[0], "values.hourly_avg");
}

#[tokio::test]
async fn a_past_range_leaves_out_the_hour_its_end_cuts() {
    let end = hour() - 5 * DAY;
    let fake = zabbix(vec![FakeItem::new(1, end - 10 * DAY, 60, hour())]);
    let query = all(json!({ "values": "trends" }));
    let frame = ask(&fake, query, end - 2 * DAY, end + 900, 1_000).await.unwrap();
    assert_eq!(times(&frame), (1..=48).rev().map(|h| end - h * HOUR).collect::<Vec<_>>());
}

#[tokio::test]
async fn an_alert_rule_reads_hourly_values_only_when_its_query_says_so() {
    let end = hour();
    let fake = zabbix(vec![FakeItem::new(1, end - 90 * DAY, 60, end)]);
    let rule = |query: Value, days: i64, max_rows: usize| {
        let fake = fake.clone();
        async move {
            let run = ask(&fake, query, end - days * DAY, end, max_rows);
            crate::datasources::for_alert_rule(run).await.unwrap()
        }
    };
    // Too many raw values: cut, which is an error of the rule, not an average.
    let cut = rule(all(json!({})), 7, 1_000).await;
    assert!(truncated(&cut));
    assert_eq!((trend_labels(&cut), codes(&cut)), (vec![None], vec!["zabbix.newest_rows".to_string()]));
    // Raw values that are gone stay a gap.
    let old = rule(all(json!({})), 60, 100_000).await;
    assert_eq!(trend_labels(&old), [None]);
    assert!(times(&old)[0] > end - 32 * DAY && codes(&old).is_empty());
    assert!(!fake.methods().contains(&"trend.get".to_string()));
    let hourly = rule(all(json!({ "values": "trends", "trend": "max" })), 7, 1_000).await;
    assert_eq!((trend_labels(&hourly), times(&hourly).len()), (vec![Some("max")], 7 * 24));
    assert!(!truncated(&hourly));
}

#[tokio::test]
async fn the_latest_values_of_all_items_are_one_request() {
    let end = hour();
    let mut items: Vec<FakeItem> = (1..=97).map(|n| FakeItem::new(n, end - 2 * DAY, 60, end)).collect();
    items.push(FakeItem::new(98, end - 2 * DAY, 60, end).text());
    // Silent for a week: Zabbix names no newest value for it, the history still has it.
    let silent = FakeItem::new(99, end - 20 * DAY, 60, end - 7 * DAY);
    items.push(silent.clone());
    // Never collected anything.
    items.push(FakeItem::new(100, end, 60, 0));
    let fake = zabbix(items.clone());
    let frame = ask(&fake, all(json!({ "latest": true })), end - HOUR, end, 100_000).await.unwrap();
    assert_eq!(frame.fields().len(), 101);
    assert_eq!(times(&frame), [end - 7 * DAY, end]);
    for (item, field) in items.iter().zip(&frame.fields()[1..]).take(97) {
        assert_eq!(field.values, [Value::Null, json!(item.number(end))]);
    }
    assert_eq!(frame.fields()[98].values[1], json!(items[97].value(end)));
    assert_eq!(frame.fields()[99].values, [json!(silent.number(end - 7 * DAY)), Value::Null]);
    assert_eq!(frame.fields()[100].values, [Value::Null, Value::Null]);
    assert!(codes(&frame).is_empty());
    let sent = fake.methods();
    assert_eq!(sent, ["item.get", "history.get", "history.get"], "one each for the two without a value");
}

#[tokio::test]
async fn the_latest_value_of_another_history_type_is_not_the_items_own() {
    let end = hour();
    let fake = zabbix(vec![FakeItem::new(1, end - DAY, 60, end)]);
    let frame = ask(&fake, all(json!({ "latest": true, "history": 3 })), end - HOUR, end, 1_000).await.unwrap();
    assert!(times(&frame).is_empty(), "the item collected no unsigned values");
}

/// Requests, bytes and time (at 100 ms a request) per query for the sizes of docs/quality/performance/sources-and-timeouts.md:
/// `cargo test --lib zabbix::range_tests::perf -- --ignored --nocapture`.
#[tokio::test]
#[ignore = "measurement: prints requests and bytes, asserts nothing about them"]
async fn perf_z1_requests_and_bytes() {
    let end = hour();
    let site = |n: u64, every: i64| zabbix((1..=n).map(|i| FakeItem::new(i, end - 90 * DAY, every, end)).collect());
    let latest = || all(json!({ "latest": true }));
    let range = || all(json!({}));
    for (name, mut fake, query, span) in [
        ("latest value, 1 item", site(1, 60), latest(), HOUR),
        ("latest value, 100 items", site(100, 60), latest(), HOUR),
        ("6 hours, 5 items every 60 s", site(5, 60), range(), 6 * HOUR),
        ("7 days, 1 item every 60 s", site(1, 60), range(), 7 * DAY),
        ("7 days, 50 items every 60 s", site(50, 60), range(), 7 * DAY),
        ("30 days, 1 item every 60 s", site(1, 60), range(), 30 * DAY),
        ("30 days, 50 items every 60 s", site(50, 60), range(), 30 * DAY),
        ("90 days, 10 items every 300 s", site(10, 300), range(), 90 * DAY),
    ] {
        fake.latency = Duration::from_millis(100);
        let started = Instant::now();
        let frame = ask(&fake, query, end - span, end, 100_000).await.unwrap();
        let took = started.elapsed();
        let t = times(&frame);
        let days = |clock: Option<&i64>| clock.map_or(0.0, |c| (end - c) as f64 / DAY as f64);
        println!(
            "PERF-Z1 | {name} | {} requests | {} bytes | {} ms | {} rows, from {:.2} to {:.2} days before the end | cut: {}",
            fake.methods().len(),
            fake.bytes(),
            took.as_millis(),
            t.len(),
            days(t.first()),
            days(t.last()),
            truncated(&frame),
        );
    }
}
