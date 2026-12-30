//! Measurements of many panels, several people and slow sources against the fake slow source
//! (docs/quality/performance/sources-and-timeouts.md, PERF-T1 and PERF-C1). They print, per
//! scenario, the time to the first and the last answer, the requests the source got and how many
//! answers failed: median, lowest and highest of several rounds. Ignored by default: they wait
//! on purpose and assert nothing.
//!
//! `cargo test --lib slots_perf -- --ignored --nocapture --test-threads=1`

use std::sync::atomic::Ordering::SeqCst;
use std::time::Instant;

use super::slow_source::slow_prometheus;
use super::*;

const ROUNDS: usize = 7;

/// One panel: who asks which source for what.
struct Panel {
    cookie: &'static str,
    ds: &'static str,
    expr: String,
}

#[derive(Default)]
struct Round {
    first: Vec<u128>,
    last: Vec<u128>,
    requests: Vec<u128>,
    failed: Vec<u128>,
}

fn spread(mut v: Vec<u128>) -> String {
    v.sort_unstable();
    format!("{} ({} to {})", v[v.len() / 2], v[0], v[v.len() - 1])
}

/// Asks for all panels at once, each in its own request, `ROUNDS` times. First and last answer
/// are those of the panels `watched` picks.
async fn measure(
    t: &T,
    name: &str,
    panels: impl Fn(usize) -> Vec<Panel>,
    watched: impl Fn(&Panel) -> bool,
    asked: &super::slow_source::Asked,
) {
    let mut out = Round::default();
    for round in 0..ROUNDS {
        // Another minute, so no answer of the round before is reused by a cache.
        t.clock.advance_ms(3_600_000);
        let before = asked.requests.load(SeqCst);
        let started = Instant::now();
        let answers = futures_util::future::join_all(panels(round).into_iter().map(|p| {
            let watch = watched(&p);
            async move {
                let r = t.ask(p.cookie, p.ds, &p.expr).await;
                (watch, started.elapsed().as_millis(), r.body["results"]["A"]["result"].is_object())
            }
        }))
        .await;
        let times = || answers.iter().filter(|a| a.0).map(|a| a.1);
        out.first.push(times().min().unwrap());
        out.last.push(times().max().unwrap());
        out.requests.push((asked.requests.load(SeqCst) - before) as u128);
        out.failed.push(answers.iter().filter(|a| !a.2).count() as u128);
    }
    println!(
        "PERF | {name} | first ms {} | last ms {} | requests {} | failed {}",
        spread(out.first),
        spread(out.last),
        spread(out.requests),
        spread(out.failed)
    );
}

fn leak(s: String) -> &'static str {
    Box::leak(s.into_boxed_str())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "a measurement that waits on purpose"]
async fn many_panels_and_people_on_slow_sources() {
    let t = T::new().await;
    let (addr, asked) = slow_prometheus().await;
    let slow = leak(t.create_slow("Langsam", addr).await);
    let fast = leak(t.create_slow("Schnell", addr).await);
    let mut people = vec![leak(t.owner.clone())];
    for i in 1..5 {
        people.push(leak(t.session_for_role(&format!("person{i}"), Some("editor")).await));
    }
    let me = people[0];
    let panel = |cookie, ds, expr: String| Panel { cookie, ds, expr };
    let any = |_: &Panel| true;

    let distinct = |_| (0..24).map(|i| panel(me, slow, format!("slow_500 + {i}"))).collect();
    measure(&t, "1 person, 24 different panels of 500 ms", distinct, any, &asked).await;

    let equal = |_| (0..12).map(|i| panel(me, slow, format!("slow_500 + {}", i % 3))).collect();
    measure(&t, "1 person, 12 panels with 3 different queries of 500 ms", equal, any, &asked).await;

    let team = |_| {
        let people = people.clone();
        people
            .into_iter()
            .flat_map(|p| (0..12).map(move |i| Panel { cookie: p, ds: slow, expr: format!("slow_500 + {i}") }))
            .collect()
    };
    measure(&t, "5 people, the same 12 panels of 500 ms", team, any, &asked).await;

    let mixed = |_| {
        let slow = (0..12).map(|i| panel(me, slow, format!("slow_1000 + {i}")));
        slow.chain((0..6).map(|i| panel(me, fast, format!("slow_20 + {i}")))).collect()
    };
    measure(
        &t,
        "12 panels of 1 s and 6 fast ones of 20 ms, the fast ones",
        mixed,
        |p| p.expr.starts_with("slow_20 "),
        &asked,
    )
    .await;

    // The third round of slots starts after 3 s and would end after 4.5 s.
    t.set("datasources.query_timeout_secs", json!(4));
    let limit = |_| (0..24).map(|i| panel(me, slow, format!("slow_1500 + {i}"))).collect();
    measure(&t, "1 person, 24 panels of 1.5 s, time limit 4 s", limit, any, &asked).await;
    t.finish().await;
}
