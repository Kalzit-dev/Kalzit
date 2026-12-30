//! Zabbix's trends: the average, the minimum and the maximum of each hour, which Zabbix keeps for
//! numeric items far longer than their raw values. When a query reads them instead of raw values,
//! and what the items say about it.

use serde::Deserialize;
use serde_json::{Value, json};

use super::Item;

pub const HOUR: i64 = 3_600;
/// From this length on a range may take trends on its own: a value per hour draws a line from a
/// day on, and says next to nothing about a shorter range.
const MIN_RANGE: i64 = 24 * HOUR;

/// Which values a query reads.
#[derive(Deserialize, Default, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Values {
    /// Raw values, and trends for a range of a day or more where the raw values are no longer
    /// kept or do not fit the row limit.
    #[default]
    Auto,
    /// Raw values only.
    History,
    /// Trends only, for the items that have them.
    Trends,
}

/// Which value of the hour stands for it.
#[derive(Deserialize, Default, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TrendValue {
    #[default]
    Avg,
    Min,
    Max,
}

impl TrendValue {
    /// The name in the answer (the label `trend`).
    pub fn name(self) -> &'static str {
        match self {
            TrendValue::Avg => "avg",
            TrendValue::Min => "min",
            TrendValue::Max => "max",
        }
    }

    /// The property of Zabbix's trend object.
    pub fn property(self) -> &'static str {
        match self {
            TrendValue::Avg => "value_avg",
            TrendValue::Min => "value_min",
            TrendValue::Max => "value_max",
        }
    }
}

/// A time as Zabbix writes it in an item (`31d`, `1h`, `90`), in seconds; `None` for a user
/// macro, which only Zabbix can resolve.
pub fn seconds(text: &str) -> Option<i64> {
    let text = text.trim();
    let (number, unit) = match text.char_indices().last()? {
        (_, c) if c.is_ascii_digit() => (text, 1),
        (at, 's') => (&text[..at], 1),
        (at, 'm') => (&text[..at], 60),
        (at, 'h') => (&text[..at], HOUR),
        (at, 'd') => (&text[..at], 24 * HOUR),
        (at, 'w') => (&text[..at], 7 * 24 * HOUR),
        _ => return None,
    };
    if !number.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    number.parse::<i64>().ok()?.checked_mul(unit)
}

/// How often the item is read, from its `delay` (`1m;50s/1-7,00:00-24:00`: the part before the
/// custom intervals); `None` where that says nothing (a macro, or 0 for items that are sent).
pub fn interval(item: &Item) -> Option<i64> {
    seconds(item.delay.as_str()?.split(';').next()?).filter(|s| *s > 0)
}

/// Whether the item, read as history type `history`, may have trends: a numeric item read in its
/// own type whose trends are not turned off.
pub fn available(item: &Item, history: u8) -> bool {
    matches!(history, 0 | 3)
        && item.value_type.parse() == Ok(history)
        && item.trends.as_str().and_then(seconds) != Some(0)
}

/// Whether the raw values of the range `from` to `till` (Unix seconds) are, by the item's own
/// setting, no longer kept: all of them, or for a range of a day or more its beginning. A range
/// as long as the setting is still kept: it was built a moment ago, by a clock that may differ,
/// and Zabbix deletes only about once an hour.
pub fn raw_is_gone(item: &Item, from: i64, till: i64, now: i64) -> bool {
    let Some(kept) = item.history.as_str().and_then(seconds) else { return false };
    let oldest = now - kept;
    kept == 0 || till < oldest || (from < oldest - HOUR && long_enough(from, till))
}

pub fn long_enough(from: i64, till: i64) -> bool {
    till - from >= MIN_RANGE
}

/// The raw values the items collect in the range by their intervals; items without a readable
/// interval count as none.
pub fn expected_rows<'a>(items: impl Iterator<Item = &'a Item>, from: i64, till: i64, now: i64) -> i64 {
    let span = (till.min(now) - from).max(0);
    items.filter_map(interval).map(|every| span / every).sum()
}

/// The first and the last hour, by their starts, that may have a trend in the range: those that
/// lie in it as a whole (`till` is its last second) and are over. The first lies after the last when there is none.
pub fn full_hours(from: i64, till: i64, now: i64) -> (i64, i64) {
    let first = (from + HOUR - 1).div_euclid(HOUR) * HOUR;
    let last = ((till + 1).min(now).div_euclid(HOUR) - 1) * HOUR;
    (first, last)
}

/// The `trend.get` parameters: it takes no sorting, so there is no limit either (a limit would
/// leave out hours at random); the range is cut to what fits beforehand.
pub fn params(itemids: &[&str], value: TrendValue, from: i64, till: i64) -> Value {
    json!({
        "output": ["itemid", "clock", value.property()],
        "itemids": itemids,
        "time_from": from,
        "time_till": till,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(value_type: &str, delay: &str, history: &str, trends: &str) -> Item {
        serde_json::from_value(json!({ "itemid": "1", "value_type": value_type, "delay": delay,
            "history": history, "trends": trends }))
        .unwrap()
    }

    #[test]
    fn times_read_as_zabbix_writes_them() {
        for (text, want) in [
            ("90", Some(90)),
            ("30s", Some(30)),
            ("5m", Some(300)),
            ("1h", Some(3_600)),
            ("31d", Some(2_678_400)),
            ("2w", Some(1_209_600)),
            ("0", Some(0)),
            ("{$HISTORY}", None),
            ("", None),
            ("d", None),
            ("-1d", None),
            ("1M", None),
            ("99999999999999999w", None),
        ] {
            assert_eq!(seconds(text), want, "{text}");
        }
        assert_eq!(interval(&item("0", "1m;50s/1-7,00:00-24:00", "31d", "365d")), Some(60));
        assert_eq!(interval(&item("0", "0", "31d", "365d")), None);
        assert_eq!(interval(&item("0", "{$DELAY}", "31d", "365d")), None);
    }

    #[test]
    fn only_numeric_items_in_their_own_type_have_trends() {
        assert!(available(&item("0", "60", "31d", "365d"), 0));
        assert!(available(&item("3", "60", "31d", "{$TRENDS}"), 3));
        assert!(!available(&item("0", "60", "31d", "0"), 0), "turned off");
        assert!(!available(&item("0", "60", "31d", "365d"), 3), "read as another type");
        assert!(!available(&item("4", "60", "31d", "0"), 4));
    }

    #[test]
    fn raw_values_are_gone_by_the_items_own_setting() {
        let now = 1_800_000_000;
        let day = 24 * HOUR;
        let kept = item("0", "60", "31d", "365d");
        assert!(!raw_is_gone(&kept, now - 30 * day, now, now));
        assert!(raw_is_gone(&kept, now - 32 * day, now, now));
        for later in [0, 1, 60, HOUR] {
            assert!(!raw_is_gone(&kept, now - 31 * day, now, now + later), "as long as kept, asked {later} s later");
        }
        assert!(raw_is_gone(&kept, now - 31 * day, now, now + HOUR + 1));
        assert!(raw_is_gone(&kept, now - 40 * day, now - 40 * day + HOUR, now), "a short range, all of it gone");
        let hour = item("0", "60", "1h", "365d");
        assert!(!raw_is_gone(&hour, now - 6 * HOUR, now, now), "a value per hour says little about six hours");
        assert!(raw_is_gone(&item("0", "60", "0", "365d"), now - HOUR, now, now), "never kept");
        assert!(!raw_is_gone(&item("0", "60", "{$H}", "365d"), now - 400 * day, now, now), "not known");
    }

    #[test]
    fn only_hours_that_lie_in_the_range_and_are_over_have_a_trend() {
        let till = 100 * HOUR + 1_800;
        assert_eq!(full_hours(90 * HOUR, till, till), (90 * HOUR, 99 * HOUR), "the hour 100 is running");
        let past = |till| full_hours(90 * HOUR + 5, till, till + 24 * HOUR);
        assert_eq!(past(till), (91 * HOUR, 99 * HOUR), "over by now, but the range ends within it");
        assert_eq!(past(100 * HOUR), (91 * HOUR, 99 * HOUR));
        assert_eq!(past(100 * HOUR - 1), (91 * HOUR, 99 * HOUR), "the hour's last second is in the range");
        assert_eq!(past(100 * HOUR - 2), (91 * HOUR, 98 * HOUR));
        let (first, last) = full_hours(100 * HOUR + 5, till, till);
        assert!(first > last, "none");
    }

    #[test]
    fn expected_rows_follow_the_interval() {
        let items = [item("0", "60", "31d", "365d"), item("0", "0", "31d", "365d")];
        assert_eq!(expected_rows(items.iter(), 0, HOUR, 2 * HOUR), 60);
        assert_eq!(expected_rows(items.iter(), 0, HOUR, 600), 10, "nothing is collected ahead of time");
    }
}
