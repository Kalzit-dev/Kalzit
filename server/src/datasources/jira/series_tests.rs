//! What a time series counts and how (PERF-J1), against the fake of `fake`: the numbers are those
//! of every issue's own times, whether Kalzit reads the issues or Jira counts them.

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::fake::{Fake, FakeIssue, serve};
use super::*;
use crate::datasources::Limits;
use crate::datasources::frame::ResponseBudget;
use crate::datasources::json_documents::test_connection;
use crate::datasources::targets::TargetPolicy;
use crate::shapes::{Frame, TimeRange};

const MINUTE: i64 = 60_000;
const HOUR: i64 = 60 * MINUTE;
const DAY: i64 = 24 * HOUR;
/// 2026-12-01 00:00 UTC to 2026-12-08 00:00 UTC.
const WEEK: (i64, i64) = (1_796_083_200_000, 1_796_688_000_000);
const BOTH: [bool; 2] = [true, false];

fn berlin() -> Tz {
    "Europe/Berlin".parse().unwrap()
}

/// `n` issues spread evenly over the range and an hour on both sides of it, two of three resolved
/// some hours later. The spread meets no whole minute, so the range's ends cut through minutes.
fn spread(n: usize, (from, to): (i64, i64)) -> Vec<FakeIssue> {
    let (start, span) = (from - HOUR, to - from + 2 * HOUR);
    (0..n as i64)
        .map(|i| {
            let created = start + span * i / n as i64 + i % 997;
            (created, (i % 3 != 0).then_some(created + (i % 50) * HOUR + 1_234))
        })
        .collect()
}

async fn ask(fake: &Fake, query: Value, (from, to): (i64, i64)) -> Result<Frame, SourceError> {
    let url = serve(fake.clone()).await;
    let policy = TargetPolicy::new(&std::env::temp_dir().join("kalzit-none"), "sqlite::memory:", &[], &[]);
    let conn = if fake.cloud {
        let settings = json!({ "deployment": "cloud", "url": url, "email": "read@sunstone.example" });
        test_connection(settings, &[("apiToken", "token-0123456789")], policy).await
    } else {
        let settings = json!({ "deployment": "datacenter", "url": url });
        test_connection(settings, &[("personalAccessToken", "pat-0123456789")], policy).await
    };
    let mut body = json!({ "result": "timeseries", "jql": "project = SHOP ORDER BY key",
        "series": ["created", "resolved", "open"] });
    body.as_object_mut().unwrap().extend(query.as_object().unwrap().clone());
    let req = SourceQuery {
        ref_id: "A".into(),
        query: body,
        range: TimeRange { from, to },
        interval_ms: 3_600_000,
        max_data_points: None,
        variables: Default::default(),
        identifier_variables: None,
        limits: Limits {
            timeout: Duration::from_secs(60),
            max_rows: 100_000,
            budget: ResponseBudget::new(128 << 20),
            pattern: Default::default(),
        },
        cursor: None,
        filters: Vec::new(),
    };
    match Jira.query(&conn, req).await? {
        QueryResult::Frame { frame } => Ok(frame),
        _ => panic!("frame"),
    }
}

fn codes(frame: &Frame) -> Vec<String> {
    let meta = serde_json::to_value(frame).unwrap()["meta"].clone();
    meta["notices"].as_array().into_iter().flatten().map(|n| n["code"].as_str().unwrap().to_string()).collect()
}

/// What the answer says about issues that were read, with the open series: on Cloud that one
/// starts from an estimate.
fn read_codes(cloud: bool) -> Vec<&'static str> {
    if cloud {
        vec!["values.approximate", "jira.counted", "jira.requests"]
    } else {
        vec!["jira.counted", "jira.requests"]
    }
}

/// The numbers the frame must hold, from the issues themselves.
fn check(frame: &Frame, fake: &Fake, (from, to): (i64, i64), interval: Interval) {
    let f = frame.fields();
    let times: Vec<i64> = f[0].values.iter().map(|t| t.as_i64().unwrap()).collect();
    let numbers = |of: &dyn Fn(&FakeIssue) -> Option<i64>| -> Vec<u64> {
        let mut out = vec![0; times.len()];
        for at in fake.issues.iter().filter_map(of).filter(|t| (from..=to).contains(t)) {
            out[times.binary_search(&bucket(at, interval, fake.tz)).unwrap()] += 1;
        }
        out
    };
    let shown = |n: usize| -> Vec<u64> { f[n].values.iter().map(|v| v.as_u64().unwrap()).collect() };
    let (created, resolved) = (numbers(&|i| Some(i.0)), numbers(&|i| i.1));
    assert!(created.iter().sum::<u64>() > 0 && resolved.iter().sum::<u64>() > 0);
    assert_eq!(shown(1), created, "created");
    assert_eq!(shown(2), resolved, "resolved");
    let start = from.div_euclid(MINUTE) * MINUTE;
    let mut open = fake.issues.iter().filter(|i| i.0 < start && i.1.is_none_or(|r| r >= start)).count() as i64;
    let expected: Vec<u64> = created
        .iter()
        .zip(&resolved)
        .map(|(c, r)| {
            open += *c as i64 - *r as i64;
            open.max(0) as u64
        })
        .collect();
    assert_eq!(shown(3), expected, "open");
}

/// A range as dashboards send it: its ends lie within a minute.
fn cut_week() -> (i64, i64) {
    (WEEK.0 + 12_345, WEEK.1 + 34_567)
}

#[tokio::test]
async fn a_small_result_is_read_in_one_page() {
    for cloud in BOTH {
        let fake = Fake::new(cloud, berlin(), spread(900, WEEK));
        let frame = ask(&fake, json!({}), cut_week()).await.unwrap();
        check(&frame, &fake, cut_week(), Interval::Day);
        assert_eq!(codes(&frame), read_codes(cloud));
        assert_eq!(fake.searches().len(), 2, "the page and the issues open before");
    }
}

#[tokio::test]
async fn several_pages_are_read_where_counting_takes_more_requests() {
    for cloud in BOTH {
        let mut fake = Fake::new(cloud, berlin(), spread(1_000, WEEK));
        fake.max_page = 150;
        let frame = ask(&fake, json!({}), cut_week()).await.unwrap();
        check(&frame, &fake, cut_week(), Interval::Day);
        assert_eq!(codes(&frame), read_codes(cloud));
    }
}

#[tokio::test]
async fn hours_over_a_clock_change_are_counted_from_the_issues() {
    // Berlin's clock goes from 03:00 back to 02:00 on 2026-10-25, 01:00 UTC.
    let change = 1_792_890_000_000;
    let range = (change - DAY, change + DAY);
    for cloud in BOTH {
        let mut fake = Fake::new(cloud, berlin(), spread(2_500, range));
        fake.max_page = 20;
        let frame = ask(&fake, json!({ "interval": "hour" }), range).await.unwrap();
        check(&frame, &fake, range, Interval::Hour);
        assert_eq!(codes(&frame), read_codes(cloud));
    }
}

#[tokio::test]
async fn an_empty_result_is_zeros() {
    for cloud in BOTH {
        let frame = ask(&Fake::new(cloud, berlin(), Vec::new()), json!({}), WEEK).await.unwrap();
        assert_eq!(frame.fields()[0].values.len(), 8);
        assert!(frame.fields()[1..].iter().all(|f| f.values.iter().all(|v| *v == json!(0))));
    }
}

#[tokio::test]
async fn more_than_the_limit_in_too_many_intervals_is_refused() {
    for cloud in BOTH {
        let fake = Fake::new(cloud, berlin(), spread(10_500, WEEK));
        let e = ask(&fake, json!({ "interval": "hour" }), WEEK).await.unwrap_err();
        assert_eq!(e.detail().reason, "jira.series_too_many");
        assert_eq!(e.detail().params["max"], "10000");
    }
}

#[tokio::test]
async fn more_than_the_limit_is_counted_by_jira() {
    for cloud in BOTH {
        let fake = Fake::new(cloud, berlin(), spread(12_000, WEEK));
        let frame = ask(&fake, json!({}), cut_week()).await.unwrap();
        check(&frame, &fake, cut_week(), Interval::Day);
        let shown = codes(&frame);
        assert_eq!(shown.contains(&"values.approximate".to_string()), cloud, "only Cloud estimates: {shown:?}");
        assert!(shown.contains(&"jira.counted_by_jira".to_string()) && !shown.contains(&"jira.counted".to_string()));
        // Created and resolved on eight days, the two cut minutes, the issues open before; and what
        // showed that there are too many: a page, on Cloud a second one and the count.
        assert_eq!(fake.searches().len(), 2 * 8 + 1 + 1 + if cloud { 3 } else { 1 });
    }
}

#[tokio::test]
async fn whole_weeks_and_one_series_ask_only_for_what_they_show() {
    let range = (WEEK.0 - 21 * DAY, WEEK.1 - 1);
    let fake = Fake::new(false, Tz::UTC, spread(12_000, range));
    let frame = ask(&fake, json!({ "interval": "week", "series": ["created"] }), range).await.unwrap();
    let sum: u64 = frame.fields()[1].values.iter().map(|v| v.as_u64().unwrap()).sum();
    assert_eq!(sum, fake.issues.iter().filter(|i| (range.0..=range.1).contains(&i.0)).count() as u64);
    let seen = fake.searches();
    // Whole minutes at both ends: no issue is read but those of the first page.
    assert_eq!(seen.len(), 1 + frame.fields()[0].values.len());
    for s in &seen[1..] {
        assert!(s.body["maxResults"] == 0 && !s.body["jql"].as_str().unwrap().contains("resolved"), "{s:?}");
    }
}

#[tokio::test]
async fn small_pages_are_counted_where_that_takes_fewer_requests() {
    for cloud in BOTH {
        let mut fake = Fake::new(cloud, berlin(), spread(5_000, WEEK));
        fake.max_page = 100;
        let frame = ask(&fake, json!({}), cut_week()).await.unwrap();
        check(&frame, &fake, cut_week(), Interval::Day);
        assert!(codes(&frame).contains(&"jira.counted_by_jira".to_string()));
        assert!(fake.searches().len() <= 21, "50 pages otherwise: {}", fake.searches().len());
    }
}

#[tokio::test]
async fn cloud_reads_up_to_three_thousand_issues_and_stays_exact() {
    let mut fake = Fake::new(true, berlin(), spread(2_900, WEEK));
    fake.max_page = 100;
    let frame = ask(&fake, json!({}), WEEK).await.unwrap();
    check(&frame, &fake, WEEK, Interval::Day);
    assert_eq!(codes(&frame), read_codes(true));
}

#[tokio::test]
async fn only_the_open_series_makes_read_issues_approximate() {
    let q = json!({ "series": ["created", "resolved"] });
    let frame = ask(&Fake::new(true, berlin(), spread(900, WEEK)), q, WEEK).await.unwrap();
    assert_eq!(codes(&frame), ["jira.counted", "jira.requests"], "every number is exact");
}

#[tokio::test]
async fn an_alert_rule_never_goes_by_an_estimate() {
    let q = || json!({ "series": ["created"] });
    let rule = |fake: Fake| async move { crate::datasources::for_alert_rule(ask(&fake, q(), WEEK)).await };
    // Small pages, where a panel lets Cloud estimate.
    let mut some = Fake::new(true, berlin(), spread(5_000, WEEK));
    some.max_page = 100;
    let frame = rule(some.clone()).await.unwrap();
    assert_eq!(codes(&frame), ["jira.counted", "jira.requests"]);
    let sum: u64 = frame.fields()[1].values.iter().map(|v| v.as_u64().unwrap()).sum();
    assert_eq!(sum, some.issues.iter().filter(|i| (WEEK.0..=WEEK.1).contains(&i.0)).count() as u64);
    assert!(some.searches().iter().all(|s| s.path.ends_with("/search/jql")), "no count is even asked for");
    let many = Fake::new(true, berlin(), spread(12_000, WEEK));
    let e = rule(many).await.unwrap_err();
    assert_eq!(e.detail().reason, "jira.series_estimated_only");
    // Data Center counts exactly.
    let frame = rule(Fake::new(false, berlin(), spread(12_000, WEEK))).await.unwrap();
    assert!(codes(&frame).contains(&"jira.counted_by_jira".to_string()));
}

#[tokio::test]
async fn too_many_issues_say_why_jira_does_not_count_them() {
    // Berlin's clock goes from 03:00 back to 02:00 on 2026-10-25, 01:00 UTC.
    let change = 1_792_890_000_000;
    let range = (change - DAY, change + DAY);
    for cloud in BOTH {
        let fake = Fake::new(cloud, berlin(), spread(10_800, range));
        let e = ask(&fake, json!({ "interval": "hour" }), range).await.unwrap_err();
        assert_eq!(e.detail().reason, "jira.series_clock_change");
    }
    let mut refused = Fake::new(true, berlin(), spread(12_000, WEEK));
    refused.count_refused = true;
    let e = ask(&refused, json!({ "series": ["created"] }), WEEK).await.unwrap_err();
    assert_eq!(e.detail().reason, "jira.series_uncounted");
}

#[tokio::test]
async fn an_account_that_may_not_count_still_reads() {
    let mut fake = Fake::new(true, berlin(), spread(4_000, WEEK));
    fake.count_refused = true;
    // Without the open series, whose start is a count.
    let q = json!({ "series": ["created", "resolved"] });
    let frame = ask(&fake, q, WEEK).await.unwrap();
    let sum: u64 = frame.fields()[1].values.iter().map(|v| v.as_u64().unwrap()).sum();
    assert_eq!(sum, fake.issues.iter().filter(|i| (WEEK.0..=WEEK.1).contains(&i.0)).count() as u64);
    assert_eq!(codes(&frame), ["jira.counted", "jira.requests"]);
}

#[tokio::test]
async fn one_failed_count_fails_the_series() {
    for cloud in BOTH {
        let mut fake = Fake::new(cloud, berlin(), spread(12_000, WEEK));
        fake.broken = Some("created >= \"2026-12-04 00:00\"");
        let e = ask(&fake, json!({}), WEEK).await.unwrap_err();
        assert_eq!(e.detail().reason, "jira.http_error", "a gap would look like a quiet day");
    }
}

#[tokio::test]
async fn a_rate_limit_delays_the_series_and_changes_no_number() {
    let fake = Fake::new(false, berlin(), spread(12_000, WEEK));
    *fake.throttled.lock().unwrap() = 2;
    let frame = ask(&fake, json!({}), WEEK).await.unwrap();
    check(&frame, &fake, WEEK, Interval::Day);
    assert!(codes(&frame).contains(&"jira.waited".to_string()));
}

/// Requests, bytes and time per time series, at 100 ms a request:
/// `cargo test --lib jira::series_tests::perf -- --ignored --nocapture`.
#[tokio::test]
#[ignore = "measurement: prints requests, bytes and times, asserts nothing about them"]
async fn perf_j1_series_requests_and_bytes() {
    let sizes = [(900, 1_000), (5_000, 1_000), (5_000, 100), (10_000, 1_000), (10_000, 100), (50_000, 1_000)];
    for (issues, max_page) in sizes {
        for cloud in BOTH {
            let mut fake = Fake::new(cloud, berlin(), spread(issues, WEEK));
            fake.max_page = max_page;
            fake.latency = Duration::from_millis(100);
            let started = Instant::now();
            let outcome = match ask(&fake, json!({ "series": ["created", "resolved"] }), cut_week()).await {
                Ok(frame) => codes(&frame).join(" "),
                Err(e) => e.detail().reason.to_string(),
            };
            let took = started.elapsed();
            let seen = fake.searches();
            println!(
                "PERF-J1 | {} | {issues} issues, pages of {max_page}, 7 days | {} requests | {} bytes | {} ms | {outcome}",
                if cloud { "Cloud" } else { "Data Center" },
                seen.len(),
                seen.iter().map(|s| s.bytes).sum::<usize>(),
                took.as_millis(),
            );
        }
    }
}
