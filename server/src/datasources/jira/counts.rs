//! A time series counted by Jira: one count request per interval and series, instead of reading
//! every issue (PERF-J1).
//!
//! JQL compares times by the minute, in the account's time zone. So Jira counts the whole
//! minutes of the range, and the issues of the minute the range starts or ends in are read and
//! counted here: the numbers are those of reading every issue. Data Center counts exactly (the
//! `total` of a search); Cloud only estimates (`/search/approximate-count`).

use chrono::{TimeZone, Utc};
use chrono_tz::Tz;
use futures_util::{StreamExt as _, TryStreamExt as _};

use super::api::Run;
use super::{MAX_SERIES_ISSUES, PARALLEL, Shared, SourceError, count, issue_times, jql, search, too_many};

/// Requests one time series sends at most to be counted; with more intervals the issues are read.
pub const MAX_COUNTS: usize = 200;
const MINUTE: i64 = 60_000;

/// Why Jira does not count a time series: the issues are read, and more than a series reads are
/// refused with this reason.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Uncounted {
    /// More than `MAX_COUNTS` requests.
    Intervals,
    /// An interval starts, or the range ends, at a time that the zone's clock shows twice.
    ClockChange,
    /// The range lies within a minute, which JQL cannot tell apart.
    WithinMinute,
    /// Cloud only estimates, and an alert rule does not go by an estimate.
    Estimates,
    /// The account may not count, or the count failed.
    Refused,
}

/// What has to be counted for a range and its intervals.
#[derive(Debug, PartialEq)]
pub struct Plan {
    /// The interval's index and its whole minutes as JQL dates, from (included) and to (not).
    parts: Vec<(usize, String, String)>,
    /// The minutes the range covers only in part.
    edges: Vec<(String, String)>,
    /// The whole minutes of the range, in milliseconds.
    whole: (i64, i64),
    /// `created` and `resolved`, whichever the series need.
    fields: Vec<&'static str>,
}

/// A time as a JQL date, when it is a whole minute that the zone's clock shows exactly once: at a
/// clock change Jira could read it as another moment.
fn date(ms: i64, tz: Tz) -> Option<String> {
    let local = Utc.timestamp_millis_opt(ms).single()?.with_timezone(&tz);
    let once = tz.from_local_datetime(&local.naive_local()).single()? == local;
    (ms % MINUTE == 0 && once).then(|| local.format("%Y-%m-%d %H:%M").to_string())
}

impl Plan {
    /// The counts for `from..=to` (milliseconds) in intervals that start at `times`, or why
    /// counting would not give what reading gives.
    pub fn new(
        (from, to): (i64, i64),
        times: &[i64],
        tz: Tz,
        fields: Vec<&'static str>,
    ) -> Result<Self, Uncounted> {
        if times.len() > MAX_COUNTS {
            return Err(Uncounted::Intervals);
        }
        let date = |ms: i64| date(ms, tz).ok_or(Uncounted::ClockChange);
        let end = to + 1;
        let whole = ((from + MINUTE - 1).div_euclid(MINUTE) * MINUTE, end.div_euclid(MINUTE) * MINUTE);
        if whole.0 >= whole.1 {
            return Err(Uncounted::WithinMinute);
        }
        let mut parts = Vec::new();
        for (i, start) in times.iter().enumerate() {
            let start = (*start).max(whole.0);
            let stop = times.get(i + 1).map_or(whole.1, |next| (*next).min(whole.1));
            if start < stop {
                parts.push((i, date(start)?, date(stop)?));
            }
        }
        let mut edges = Vec::new();
        if from < whole.0 {
            edges.push((date(whole.0 - MINUTE)?, date(whole.0)?));
        }
        if whole.1 < end {
            edges.push((date(whole.1)?, date(whole.1 + MINUTE)?));
        }
        let plan = Self { parts, edges, whole, fields };
        if plan.requests() <= MAX_COUNTS { Ok(plan) } else { Err(Uncounted::Intervals) }
    }

    pub fn requests(&self) -> usize {
        self.parts.len() * self.fields.len() + usize::from(!self.edges.is_empty())
    }

    /// Adds what Jira counts for `text` (a JQL without order) to `created` and `resolved`, the
    /// numbers per interval. `index` finds the interval of a moment within the range. One count
    /// that fails fails them all: a gap would look like a quiet day.
    pub async fn run(
        &self,
        s: &Shared,
        text: &str,
        index: impl Fn(i64) -> Option<usize>,
        (created, resolved): (&mut [u64], &mut [u64]),
        run: &Run<'_>,
    ) -> Result<(), SourceError> {
        let mut asked = Vec::new();
        for (i, from, to) in &self.parts {
            for field in &self.fields {
                let within = format!("{field} >= \"{from}\" AND {field} < \"{to}\"");
                asked.push((*i, *field == "created", jql::and(text, &within)));
            }
        }
        let mut counts = futures_util::stream::iter(
            asked.into_iter().map(|(i, new, jql)| async move { count(s, &jql, run).await.map(|n| (i, new, n)) }),
        )
        .buffered(PARALLEL);
        while let Some((i, new, n)) = counts.try_next().await? {
            let numbers = if new { &mut *created } else { &mut *resolved };
            numbers[i] += n;
        }
        if self.edges.is_empty() {
            return Ok(());
        }
        let either: Vec<String> = self
            .edges
            .iter()
            .flat_map(|(from, to)| self.fields.iter().map(move |f| format!("({f} >= \"{from}\" AND {f} < \"{to}\")")))
            .collect();
        let wrapped = jql::and(text, &format!("({})", either.join(" OR ")));
        let names = ["created".to_string(), "resolutiondate".to_string()];
        let (found, more, total) = search(s, &wrapped, &names, MAX_SERIES_ISSUES, run).await?;
        if more {
            return Err(too_many(total, Uncounted::WithinMinute));
        }
        // Only what lies in the cut minutes: the whole ones are counted.
        let at = |ms: Option<i64>| ms.filter(|t| *t < self.whole.0 || *t >= self.whole.1).and_then(&index);
        for issue in &found {
            let (made, done) = issue_times(issue);
            if let Some(i) = at(made).filter(|_| self.fields.contains(&"created")) {
                created[i] += 1;
            }
            if let Some(i) = at(done).filter(|_| self.fields.contains(&"resolved")) {
                resolved[i] += 1;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 24 * 60 * MINUTE;
    /// 2026-12-01 00:00 UTC, 01:00 in Berlin.
    const FROM: i64 = 1_796_083_200_000;

    #[test]
    fn whole_minutes_are_counted_and_cut_ones_read() {
        let tz: Tz = "Europe/Berlin".parse().unwrap();
        let midnight = FROM - 60 * MINUTE;
        let days = [midnight, midnight + DAY];
        let p = Plan::new((FROM + 1, FROM + DAY), &days, tz, vec!["created", "resolved"]).unwrap();
        assert_eq!(
            p.parts,
            [
                (0, "2026-12-01 01:01".to_string(), "2026-12-02 00:00".to_string()),
                (1, "2026-12-02 00:00".to_string(), "2026-12-02 01:00".to_string()),
            ]
        );
        assert_eq!(
            p.edges,
            [
                ("2026-12-01 01:00".to_string(), "2026-12-01 01:01".to_string()),
                ("2026-12-02 01:00".to_string(), "2026-12-02 01:01".to_string()),
            ]
        );
        assert_eq!(p.requests(), 5);
        // A range of whole minutes has no edge: its last millisecond ends one.
        let p = Plan::new((FROM, FROM + DAY - 1), &days, tz, vec!["created"]).unwrap();
        assert_eq!((p.requests(), p.edges.len()), (2, 0));
    }

    #[test]
    fn a_time_the_clock_shows_twice_or_a_range_within_a_minute_is_not_counted() {
        let tz: Tz = "Europe/Berlin".parse().unwrap();
        // 2026-10-25 01:00 UTC is the second 02:00 of that night in Berlin.
        let second = 1_792_890_000_000;
        assert_eq!(date(second, tz), None);
        assert_eq!(date(second, Tz::UTC).as_deref(), Some("2026-10-25 01:00"));
        let refused = |range, times: &[i64]| Plan::new(range, times, tz, vec!["created"]).unwrap_err();
        let around = (second - DAY, second + DAY);
        assert_eq!(refused(around, &[second - DAY, second]), Uncounted::ClockChange);
        assert_eq!(refused((FROM + 1, FROM + 2), &[FROM]), Uncounted::WithinMinute);
        let hours: Vec<i64> = (0..=MAX_COUNTS as i64).map(|h| FROM + h * 60 * MINUTE).collect();
        assert_eq!(refused((FROM, FROM + 9 * DAY), &hours), Uncounted::Intervals);
    }
}
