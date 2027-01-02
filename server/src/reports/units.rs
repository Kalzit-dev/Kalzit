//! Values with their unit in a report, written as the UI writes them
//! (`ui/src/panels/fieldConfig/units.ts`): the unit catalog, automatic digits, scaled prefixes,
//! currencies, compact numbers and date units, in the report's language and time zone. A unit the
//! catalog does not know is never looked up by guess; `look::Options` leaves a stored one out.

use chrono::{DateTime, Datelike, NaiveDate, Utc};
use chrono_tz::Tz;

use super::model::ReportLanguage;
use super::range::local;

/// How a custom suffix is stored (`suffix:<text>`).
pub const CUSTOM_PREFIX: &str = "suffix:";
/// Most fraction digits the field options take (`MAX_DECIMALS`).
pub const MAX_DECIMALS: usize = 10;
/// Most fraction digits of an axis label (`MAX_TICK_DIGITS`).
const MAX_TICK_DIGITS: usize = 6;
/// Value and unit never wrap apart.
const NBSP: char = '\u{a0}';
/// The range of JavaScript dates; outside it a "time" is written as the number.
const MAX_TIME: f64 = 8.64e15;
const DAY_MS: i64 = 86_400_000;

/// What a value is written for: the report's language and time zone, and the moment it was made,
/// which relative times count from.
#[derive(Debug, Clone, Copy)]
pub struct At {
    pub zone: Tz,
    pub lang: ReportLanguage,
    pub now: i64,
}

/// How a field's values are written: its unit and decimals, as its options and overrides say.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Style {
    pub unit: Option<String>,
    pub decimals: Option<usize>,
}

impl Style {
    /// A number in this style, else in its `own` form.
    pub fn write(&self, v: f64, at: At, own: impl FnOnce() -> String) -> String {
        value(v, self.unit.as_deref(), self.decimals, at, own)
    }
}

/// The unit every style shares, for the one axis they are drawn on; none when they differ, since
/// one label cannot state two units.
pub fn shared_unit<'a>(mut styles: impl Iterator<Item = &'a Style>) -> Option<&'a str> {
    let unit = |s: &'a Style| s.unit.as_deref().filter(|u| !u.is_empty() && *u != "none");
    let first = unit(styles.next()?)?;
    styles.all(|s| unit(s) == Some(first)).then_some(first)
}

/// A written number and the symbol after it (may be empty).
#[derive(Debug, Clone, PartialEq, Eq)]
struct Formatted {
    text: String,
    suffix: String,
}

impl Formatted {
    fn join(self) -> String {
        if self.suffix.is_empty() || self.text.is_empty() {
            self.text
        } else {
            format!("{}{NBSP}{}", self.text, self.suffix)
        }
    }
}

/// The digits a number is written with.
#[derive(Debug, Clone, Copy)]
enum Digits {
    /// At least and at most this many fraction digits.
    Fraction(usize, usize),
    /// At most this many significant digits.
    Significant(usize),
}

/// Without decimals set: enough to tell values apart at their size (`autoDigits`).
fn digits(v: f64, decimals: Option<usize>) -> Digits {
    let a = v.abs();
    match decimals {
        Some(d) => Digits::Fraction(d, d),
        None if a >= 1000.0 => Digits::Fraction(0, 0),
        None if a == 0.0 || a >= 100.0 => Digits::Fraction(0, 1),
        None if a >= 1.0 => Digits::Fraction(0, 2),
        None => Digits::Significant(3),
    }
}

/// Integer and fraction digits of `|v|`, rounded half up on its shortest decimal form, as `Intl`
/// does (1.005 to two digits is 1.01).
fn rounded(v: f64, d: Digits) -> (String, String) {
    let text = format!("{:e}", v.abs());
    let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
    let mut all: Vec<u8> = mantissa.bytes().filter(u8::is_ascii_digit).map(|b| b - b'0').collect();
    // Digits before the decimal point.
    let mut point = exponent.parse::<i32>().unwrap_or(0) + 1;
    let (min, keep) = match d {
        Digits::Fraction(min, max) => (min, point + max as i32),
        Digits::Significant(n) => (0, n as i32),
    };
    if keep < all.len() as i32 {
        let up = keep >= 0 && all[keep as usize] >= 5;
        all.truncate(keep.max(0) as usize);
        if up {
            let mut i = all.len();
            loop {
                if i == 0 {
                    all.insert(0, 1);
                    point += 1;
                    break;
                }
                i -= 1;
                if all[i] < 9 {
                    all[i] += 1;
                    break;
                }
                all[i] = 0;
            }
        }
    }
    let digit = |i: i32| usize::try_from(i).ok().and_then(|i| all.get(i)).map_or('0', |d| char::from(b'0' + d));
    let int: String = if point <= 0 { "0".into() } else { (0..point).map(digit).collect() };
    let mut frac: String = (point..(all.len() as i32).max(point)).map(digit).collect();
    while frac.len() > min && frac.ends_with('0') {
        frac.pop();
    }
    while frac.len() < min {
        frac.push('0');
    }
    (int, frac)
}

/// The number `rounded` gives, for picking a step after rounding.
fn rounded_value(v: f64, d: Digits) -> f64 {
    let (int, frac) = rounded(v, d);
    format!("{int}.{frac}0").parse().unwrap_or(v.abs())
}

/// `|v|` with the language's grouping (from `group_from` integer digits on) and decimal sign, and
/// whether a minus belongs before it.
fn magnitude(v: f64, d: Digits, lang: ReportLanguage, group_from: usize) -> (bool, String) {
    let (int, frac) = rounded(v, d);
    let (thousands, point) = match lang {
        ReportLanguage::De => ('.', ','),
        ReportLanguage::En => (',', '.'),
    };
    let negative = v < 0.0 && (int.bytes().any(|b| b != b'0') || frac.bytes().any(|b| b != b'0'));
    let mut out = String::new();
    for (i, c) in int.chars().enumerate() {
        if i > 0 && int.len() >= group_from && (int.len() - i).is_multiple_of(3) {
            out.push(thousands);
        }
        out.push(c);
    }
    if !frac.is_empty() {
        out.push(point);
        out.push_str(&frac);
    }
    (negative, out)
}

fn written(v: f64, d: Digits, lang: ReportLanguage) -> String {
    let (negative, text) = magnitude(v, d, lang, 4);
    if negative { format!("-{text}") } else { text }
}

fn number(v: f64, decimals: Option<usize>, lang: ReportLanguage) -> String {
    written(v, digits(v, decimals), lang)
}

/// Below this, six decimals leave fewer than three digits of a number.
const SMALL_NUMBER: f64 = 1e-4;
/// Below this, the zeros after the decimal sign are too many to count: a power of ten says it.
pub const TINY_NUMBER: f64 = 1e-9;

/// A number without a unit or decimals set, as the UI writes it (`formatPlainNumber`): at most six
/// decimals; one too small for them keeps its first six digits. Both pass `numbers.json`.
pub fn plain(v: f64, lang: ReportLanguage) -> String {
    let size = v.abs();
    if !v.is_finite() {
        "–".into()
    } else if size == 0.0 || size >= SMALL_NUMBER {
        written(v, Digits::Fraction(0, 6), lang)
    } else if size >= TINY_NUMBER {
        written(v, Digits::Significant(6), lang)
    } else {
        power(v, 6, lang)
    }
}

/// A number as at most `n` digits and a power of ten ("1.5E-12").
pub fn power(v: f64, n: usize, lang: ReportLanguage) -> String {
    let text = format!("{v:e}");
    let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
    let (mut mantissa, mut exponent) = (mantissa.parse().unwrap_or(v), exponent.parse::<i32>().unwrap_or(0));
    if rounded_value(mantissa, Digits::Significant(n)) >= 10.0 {
        (mantissa, exponent) = (mantissa.signum(), exponent + 1);
    }
    format!("{}E{exponent}", written(mantissa, Digits::Significant(n), lang))
}

/// The largest step not above the value, picked after rounding; zero takes the step of factor
/// `home`, the unit itself (`scaled`).
fn scaled(v: f64, steps: &[(f64, String)], home: f64, decimals: Option<usize>, lang: ReportLanguage) -> Formatted {
    let a = v.abs();
    let mut index = if a == 0.0 {
        steps.iter().position(|s| s.0 == home).unwrap_or(0)
    } else {
        steps.iter().rposition(|s| a >= s.0).unwrap_or(0)
    };
    while let Some(next) = steps.get(index + 1) {
        let scaled = v / steps[index].0;
        if rounded_value(scaled, digits(scaled, decimals)) < next.0 / steps[index].0 {
            break;
        }
        index += 1;
    }
    let (factor, symbol) = &steps[index];
    Formatted { text: number(v / factor, decimals, lang), suffix: symbol.clone() }
}

const IEC: [&str; 7] = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
const SI_BIG: [&str; 7] = ["", "k", "M", "G", "T", "P", "E"];

fn powers(base: f64, prefixes: &[&str], unit: &str) -> Vec<(f64, String)> {
    prefixes.iter().enumerate().map(|(i, p)| (base.powi(i as i32), format!("{p}{unit}"))).collect()
}

/// SI prefixes from nano to tera around a base unit.
fn si(unit: &str) -> Vec<(f64, String)> {
    [(1e-9, "n"), (1e-6, "µ"), (1e-3, "m"), (1.0, ""), (1e3, "k"), (1e6, "M"), (1e9, "G"), (1e12, "T")]
        .map(|(factor, prefix)| (factor, format!("{prefix}{unit}")))
        .to_vec()
}

/// A duration given in `factor` milliseconds.
fn duration(v: f64, factor: f64, decimals: Option<usize>, lang: ReportLanguage) -> Formatted {
    let day = 86_400_000.0;
    let steps = [
        (1e-6, "ns"),
        (1e-3, "µs"),
        (1.0, "ms"),
        (1000.0, "s"),
        (60_000.0, "min"),
        (3_600_000.0, "h"),
        (day, "d"),
        (7.0 * day, "w"),
        (365.0 * day, "y"),
    ]
    .map(|(f, s)| (f, s.to_string()));
    scaled(v * factor, &steps, factor, decimals, lang)
}

fn rate(v: f64, symbol: &str, decimals: Option<usize>, lang: ReportLanguage) -> Formatted {
    let Formatted { text, suffix } = scaled(v, &powers(1000.0, &SI_BIG, ""), 1.0, decimals, lang);
    Formatted { text: format!("{text}{suffix}"), suffix: symbol.into() }
}

fn percent(v: f64, decimals: Option<usize>, lang: ReportLanguage) -> Formatted {
    let text = number(v, decimals, lang);
    Formatted {
        text: if lang == ReportLanguage::De { format!("{text}{NBSP}%") } else { format!("{text}%") },
        suffix: String::new(),
    }
}

const CURRENCIES: [&str; 11] = ["EUR", "USD", "GBP", "CHF", "JPY", "CNY", "SEK", "NOK", "DKK", "PLN", "CZK"];

fn currency(v: f64, code: &str, decimals: Option<usize>, lang: ReportLanguage) -> String {
    let places = decimals.unwrap_or(if code == "JPY" { 0 } else { 2 });
    let (negative, text) = magnitude(v, Digits::Fraction(places, places), lang, 4);
    let sign = if negative { "-" } else { "" };
    let symbol = match code {
        "EUR" => "€",
        "USD" => "$",
        "GBP" => "£",
        "JPY" => "¥",
        "CNY" => "CN¥",
        other => other,
    };
    match lang {
        ReportLanguage::De => format!("{sign}{text}{NBSP}{symbol}"),
        // A code stands apart from the number, a symbol does not.
        ReportLanguage::En if symbol == code => format!("{sign}{symbol}{NBSP}{text}"),
        ReportLanguage::En => format!("{sign}{symbol}{text}"),
    }
}

/// 1.3M, 1,3 Mio.: compact numbers as each language writes them.
fn compact(v: f64, decimals: Option<usize>, lang: ReportLanguage) -> String {
    let steps: &[(f64, &str)] = match lang {
        ReportLanguage::En => &[(1.0, ""), (1e3, "K"), (1e6, "M"), (1e9, "B"), (1e12, "T")],
        ReportLanguage::De => &[(1.0, ""), (1e6, "\u{a0}Mio."), (1e9, "\u{a0}Mrd."), (1e12, "\u{a0}Bio.")],
    };
    let d = decimals.map_or(Digits::Fraction(0, 1), |d| Digits::Fraction(d, d));
    let mut index = steps.iter().rposition(|s| v.abs() >= s.0).unwrap_or(0);
    while let Some(next) = steps.get(index + 1)
        && rounded_value(v / steps[index].0, d) >= next.0 / steps[index].0
    {
        index += 1;
    }
    let (negative, text) = magnitude(v / steps[index].0, d, lang, 5);
    format!("{}{text}{}", if negative { "-" } else { "" }, steps[index].1)
}

/// "vor 3 Stunden", "yesterday": `n` units from now (`Intl.RelativeTimeFormat`, numeric "auto").
fn relative(n: i64, unit: &str, lang: ReportLanguage) -> String {
    let de = lang == ReportLanguage::De;
    let word = match (unit, n, de) {
        ("second", 0, true) => "jetzt",
        ("second", 0, false) => "now",
        ("day", 0, true) => "heute",
        ("day", 0, false) => "today",
        ("day", -1, true) => "gestern",
        ("day", -1, false) => "yesterday",
        ("day", 1, true) => "morgen",
        ("day", 1, false) => "tomorrow",
        ("day", -2, true) => "vorgestern",
        ("day", 2, true) => "übermorgen",
        ("week", -1, true) => "letzte Woche",
        ("week", -1, false) => "last week",
        ("week", 1, true) => "nächste Woche",
        ("week", 1, false) => "next week",
        ("month", -1, true) => "letzten Monat",
        ("month", -1, false) => "last month",
        ("month", 1, true) => "nächsten Monat",
        ("month", 1, false) => "next month",
        ("year", -1, true) => "letztes Jahr",
        ("year", -1, false) => "last year",
        ("year", 1, true) => "nächstes Jahr",
        ("year", 1, false) => "next year",
        _ => "",
    };
    if !word.is_empty() {
        return word.into();
    }
    let count = number(n.unsigned_abs() as f64, Some(0), lang);
    let one = n.abs() == 1;
    if de {
        let (single, many) = match unit {
            "second" => ("Sekunde", "Sekunden"),
            "minute" => ("Minute", "Minuten"),
            "hour" => ("Stunde", "Stunden"),
            "day" => ("Tag", "Tagen"),
            "week" => ("Woche", "Wochen"),
            "month" => ("Monat", "Monaten"),
            _ => ("Jahr", "Jahren"),
        };
        format!("{} {count} {}", if n < 0 { "vor" } else { "in" }, if one { single } else { many })
    } else {
        let name = format!("{unit}{}", if one { "" } else { "s" });
        if n < 0 { format!("{count} {name} ago") } else { format!("in {count} {name}") }
    }
}

fn in_largest_unit(seconds: f64, smallest: &str, lang: ReportLanguage) -> String {
    let units = [
        ("year", 365.0 * 86_400.0),
        ("month", 30.0 * 86_400.0),
        ("week", 7.0 * 86_400.0),
        ("day", 86_400.0),
        ("hour", 3_600.0),
        ("minute", 60.0),
        ("second", 1.0),
    ];
    let (unit, size) =
        units.into_iter().find(|(unit, size)| seconds.abs() >= *size || *unit == smallest).unwrap_or(("second", 1.0));
    // Half a unit rounds towards the future, as `Math.round` does.
    relative((seconds / size + 0.5).floor() as i64, unit, lang)
}

/// A moment: `14.11.2026 08:00` or `2026-11-14 08:00`.
pub fn moment(ms: i64, at: At) -> String {
    let Some(t) = local(ms, at.zone) else { return ms.to_string() };
    match at.lang {
        ReportLanguage::De => t.format("%d.%m.%Y %H:%M").to_string(),
        ReportLanguage::En => t.format("%Y-%m-%d %H:%M").to_string(),
    }
}

fn iso(ms: i64, format: &str) -> Option<String> {
    DateTime::<Utc>::from_timestamp_millis(ms).map(|t| t.format(format).to_string())
}

/// Whether a moment is one a calendar can name; a source may send any number.
fn in_range(ms: i64) -> bool {
    ms.unsigned_abs() <= MAX_TIME as u64
}

/// A time under a date unit; none for any other unit, which says nothing about a time.
pub fn time(ms: i64, unit: &str, at: At) -> Option<String> {
    if !in_range(ms) {
        return None;
    }
    match unit {
        "dateIso" => iso(ms, "%Y-%m-%dT%H:%M:%S%.3fZ"),
        "fromNow" => Some(in_largest_unit((ms - at.now) as f64 / 1000.0, "second", at.lang)),
        "dateTime" => Some(moment(ms, at)),
        _ => None,
    }
}

/// A calendar day (its midnight in UTC) under a date unit: whole days from the day it is in the
/// report's time zone. "Date and time" adds nothing to a day without a time.
pub fn day(ms: i64, unit: &str, at: At) -> Option<String> {
    if !in_range(ms) {
        return None;
    }
    match unit {
        "dateIso" => iso(ms, "%Y-%m-%d"),
        "fromNow" => {
            let now = local(at.now, at.zone)?;
            let today = NaiveDate::from_ymd_opt(now.year(), now.month(), now.day())?.and_time(chrono::NaiveTime::MIN);
            let days = (ms - today.and_utc().timestamp_millis() + DAY_MS / 2).div_euclid(DAY_MS);
            Some(in_largest_unit((days * 86_400) as f64, "day", at.lang))
        }
        _ => None,
    }
}

fn custom_suffix(unit: &str) -> &str {
    unit.strip_prefix(CUSTOM_PREFIX).unwrap_or(unit)
}

/// A catalog unit's text for a number, or none for a unit the catalog does not have.
fn catalog(v: f64, unit: &str, decimals: Option<usize>, at: At) -> Option<Formatted> {
    let lang = at.lang;
    let plain = |symbol: &str| Formatted { text: number(v, decimals, lang), suffix: symbol.into() };
    let bare = |text: String| Formatted { text, suffix: String::new() };
    let steps = |steps: &[(f64, String)]| scaled(v, steps, 1.0, decimals, lang);
    Some(match unit {
        "none" => plain(""),
        "short" => bare(compact(v, decimals, lang)),
        "percent" => percent(v, decimals, lang),
        "percentunit" => percent(v * 100.0, decimals, lang),
        "ppm" => plain("ppm"),
        "bytes" => steps(&powers(1024.0, &IEC, "")),
        "decbytes" => steps(&powers(1000.0, &SI_BIG, "B")),
        "bits" => steps(&powers(1000.0, &SI_BIG, "b")),
        "bytesps" => steps(&powers(1024.0, &IEC, "/s")),
        "bitsps" => steps(&powers(1000.0, &SI_BIG, "b/s")),
        "ops" => rate(v, "ops/s", decimals, lang),
        "reqps" => rate(v, "req/s", decimals, lang),
        "rpm" => rate(v, "req/min", decimals, lang),
        "ns" => duration(v, 1e-6, decimals, lang),
        "us" => duration(v, 1e-3, decimals, lang),
        "ms" => duration(v, 1.0, decimals, lang),
        "s" => duration(v, 1000.0, decimals, lang),
        "m" => duration(v, 60_000.0, decimals, lang),
        "h" => duration(v, 3_600_000.0, decimals, lang),
        "d" => duration(v, 86_400_000.0, decimals, lang),
        "watt" => steps(&si("W")),
        "watthour" => steps(&si("Wh")),
        "volt" => steps(&si("V")),
        "ampere" => steps(&si("A")),
        "hertz" => steps(&si("Hz")),
        "celsius" => plain("°C"),
        "fahrenheit" => plain("°F"),
        "kelvin" => plain("K"),
        "dateTime" | "dateIso" | "fromNow" => {
            let written = (v.abs() <= MAX_TIME).then(|| time(v as i64, unit, at)).flatten();
            bare(written.unwrap_or_else(|| number(v, decimals, lang)))
        }
        _ => {
            let code = unit.strip_prefix("currency:").filter(|code| CURRENCIES.contains(code))?;
            bare(currency(v, code, decimals, lang))
        }
    })
}

/// Whether the field options may name this unit: a catalog id or a custom suffix (`isKnownUnit`).
pub fn is_known(unit: &str) -> bool {
    let at = At { zone: Tz::UTC, lang: ReportLanguage::En, now: 0 };
    unit.starts_with(CUSTOM_PREFIX) || catalog(0.0, unit, None, at).is_some()
}

/// A number under its field's unit and decimals. Without either, and for a custom suffix without
/// decimals, the value keeps its `own` form.
fn value(v: f64, unit: Option<&str>, decimals: Option<usize>, at: At, own: impl FnOnce() -> String) -> String {
    let unit = unit.filter(|u| !u.is_empty() && *u != "none");
    if !v.is_finite() {
        return own();
    }
    if let Some(unit) = unit
        && let Some(formatted) = catalog(v, unit, decimals, at)
    {
        return formatted.join();
    }
    let text = if decimals.is_some() { number(v, decimals, at.lang) } else { own() };
    Formatted { text, suffix: unit.map_or("", custom_suffix).into() }.join()
}

/// The digits of a label written in English, grouping, signs of currencies and units dropped.
fn number_in(text: &str) -> Option<f64> {
    text.chars().filter(|c| c.is_ascii_digit() || matches!(c, '.' | '-')).collect::<String>().parse().ok()
}

fn distinct(labels: &[String]) -> bool {
    labels.iter().collect::<std::collections::BTreeSet<_>>().len() == labels.len()
}

/// The labels of an axis under a catalog unit, with the fewest digits that still write each tick
/// (`fewestDigits`); none for plain numbers and custom suffixes, whose digits the axis picks.
pub fn ticks(values: &[f64], unit: Option<&str>, at: At) -> Option<Vec<String>> {
    let unit = unit.filter(|u| *u != "none" && !u.starts_with(CUSTOM_PREFIX))?;
    let english = At { lang: ReportLanguage::En, ..at };
    catalog(0.0, unit, None, at)?;
    let text =
        |v: f64, decimals: Option<usize>| catalog(v, unit, decimals, at).map(Formatted::join).unwrap_or_default();
    if matches!(unit, "dateTime" | "dateIso" | "fromNow") {
        return Some(values.iter().map(|v| text(*v, None)).collect());
    }
    let shortest: Vec<String> = values
        .iter()
        .map(|v| {
            let reference = catalog(*v, unit, None, english);
            let fewest = (0..=MAX_TICK_DIGITS).find(|d| match (catalog(*v, unit, Some(*d), english), &reference) {
                (Some(a), Some(b)) => a.suffix == b.suffix && number_in(&a.text) == number_in(&b.text),
                _ => false,
            });
            text(*v, fewest)
        })
        .collect();
    if distinct(&shortest) {
        return Some(shortest);
    }
    let same = (0..=MAX_TICK_DIGITS)
        .map(|d| values.iter().map(|v| text(*v, Some(d))).collect::<Vec<_>>())
        .find(|labels| distinct(labels));
    Some(same.unwrap_or(shortest))
}

/// The custom suffix behind an axis label (or a unit's text a source sent); empty for catalog units.
pub fn tick_suffix(unit: Option<&str>) -> String {
    unit.filter(|u| u.starts_with(CUSTOM_PREFIX) || !is_known(u))
        .map(|u| format!("{NBSP}{}", custom_suffix(u)))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ReportLanguage::{De, En};

    const NOW: i64 = 1_792_670_400_000; // 2026-10-22 12:00 UTC

    fn at(lang: ReportLanguage) -> At {
        At { zone: Tz::UTC, lang, now: NOW }
    }

    /// As `shown` of `fieldConfig.test.ts`, with a space for the no-break space.
    fn shown(v: f64, unit: &str, lang: ReportLanguage, decimals: Option<usize>) -> String {
        value(v, Some(unit), decimals, at(lang), || number(v, decimals, lang)).replace(NBSP, " ")
    }

    /// The values of the UI's own tests (`ui/src/panels/fieldConfig/fieldConfig.test.ts`).
    #[test]
    fn units_read_as_in_the_ui() {
        for (v, unit, lang, decimals, text) in [
            (1536.0, "bytes", En, None, "1.5 KiB"),
            (1536.0, "bytes", De, None, "1,5 KiB"),
            (1_500_000.0, "decbytes", En, None, "1.5 MB"),
            (512.0, "bytes", En, None, "512 B"),
            (3.0 * 1024f64.powi(3), "bytes", En, Some(2), "3.00 GiB"),
            (2_500_000.0, "bitsps", De, None, "2,5 Mb/s"),
            (0.25, "ms", En, None, "250 µs"),
            (1500.0, "ms", En, None, "1.5 s"),
            (90.0, "s", De, None, "1,5 min"),
            (36.0, "h", En, None, "1.5 d"),
            (45.5, "percent", En, None, "45.5%"),
            (45.5, "percent", De, None, "45,5 %"),
            (0.25, "percentunit", En, None, "25%"),
            (1234.5, "currency:EUR", De, None, "1.234,50 €"),
            (1234.5, "currency:EUR", En, None, "€1,234.50"),
            (1234.5, "currency:USD", En, Some(0), "$1,235"),
            (1_250_000.0, "short", En, None, "1.3M"),
            (1_250_000.0, "short", De, None, "1,3 Mio."),
            (2500.0, "watt", En, None, "2.5 kW"),
            (0.004, "ampere", De, None, "4 mA"),
            (21.5, "celsius", De, None, "21,5 °C"),
            (1500.0, "reqps", En, None, "1.5k req/s"),
            (0.0, "reqps", En, None, "0 req/s"),
            (0.000_002, "watt", En, None, "2 µW"),
            (0.000_5, "s", En, None, "500 µs"),
            (2.0, "none", En, Some(2), "2.00"),
            (7.0, "suffix:Kerne", De, None, "7 Kerne"),
            (1_048_575.0, "bytes", En, None, "1 MiB"),
            (1023.9, "bytes", En, None, "1 KiB"),
            (999_999.0, "decbytes", En, None, "1 MB"),
            (1023.0, "bytes", En, None, "1,023 B"),
            (59_999.0, "ms", En, None, "1 min"),
            (1_792_670_400_000.0, "dateIso", En, None, "2026-10-22T12:00:00.000Z"),
            (1e20, "dateTime", En, None, "100,000,000,000,000,000,000"),
            (-9e15, "dateIso", En, None, "-9,000,000,000,000,000"),
        ] {
            assert_eq!(shown(v, unit, lang, decimals), text, "{v} {unit}");
        }
        for (unit, symbol) in [
            ("watt", "W"),
            ("watthour", "Wh"),
            ("volt", "V"),
            ("ampere", "A"),
            ("hertz", "Hz"),
            ("bytes", "B"),
            ("decbytes", "B"),
            ("bits", "b"),
            ("bytesps", "B/s"),
            ("bitsps", "b/s"),
            ("ns", "ns"),
            ("us", "µs"),
            ("ms", "ms"),
            ("s", "s"),
            ("m", "min"),
            ("h", "h"),
            ("d", "d"),
        ] {
            assert_eq!(shown(0.0, unit, En, None), format!("0 {symbol}"));
            assert_eq!(shown(0.0, unit, De, Some(1)), format!("0,0 {symbol}"));
        }
    }

    #[test]
    fn numbers_round_half_up_on_their_shortest_form() {
        assert_eq!(number(1.005, Some(2), En), "1.01");
        assert_eq!(number(2.5, Some(0), En), "3");
        assert_eq!(number(999.96, Some(1), En), "1,000.0");
        assert_eq!(number(0.0004, Some(2), De), "0,00");
        assert_eq!(number(-0.0004, Some(2), En), "0.00");
        assert_eq!(number(0.5, Some(0), En), "1");
        assert_eq!(number(0.001_234_5, None, En), "0.00123");
        assert_eq!(shown(-5.0, "currency:EUR", En, None), "-€5.00");
        assert_eq!(shown(5.0, "currency:SEK", En, None), "SEK 5.00");
        assert_eq!(shown(999_960.0, "short", En, None), "1M");
    }

    #[test]
    fn relative_times_and_days_read_in_the_language() {
        let hour = 3_600_000;
        assert_eq!(time(NOW - 3 * hour, "fromNow", at(En)).unwrap(), "3 hours ago");
        assert_eq!(time(NOW - 3 * hour, "fromNow", at(De)).unwrap(), "vor 3 Stunden");
        assert_eq!(time(NOW + 2 * DAY_MS, "fromNow", at(De)).unwrap(), "übermorgen");
        assert_eq!(time(NOW, "bytes", at(En)), None);
        // A day is counted by the calendar of the report's zone.
        let day_ms = 1_772_323_200_000; // 2026-03-01
        let on =
            |zone: Tz, hours: i64, lang| day(day_ms, "fromNow", At { zone, lang, now: day_ms + hours * hour }).unwrap();
        assert_eq!(on(Tz::UTC, 22, En), "today");
        assert_eq!(on(Tz::UTC, 22, De), "heute");
        assert_eq!(on(chrono_tz::Europe::Berlin, 23, En), "yesterday");
        assert_eq!(on(chrono_tz::America::New_York, 27, En), "today");
        assert_eq!(on(Tz::UTC, -49, En), "in 3 days");
        assert_eq!(day(day_ms, "dateIso", at(En)).unwrap(), "2026-03-01");
        // A source may send any number: no moment, no text, and no overflow.
        for ms in [i64::MIN, i64::MAX, 8_640_000_000_000_001] {
            assert_eq!(time(ms, "fromNow", at(En)), None);
            assert_eq!(day(ms, "fromNow", at(En)), None);
        }
    }

    #[test]
    fn axis_labels_take_the_fewest_digits() {
        let labels = |values: &[f64], unit: &str| -> Vec<String> {
            ticks(values, Some(unit), at(En)).unwrap().iter().map(|t| t.replace(NBSP, " ")).collect()
        };
        assert_eq!(labels(&[0.0, 500.0, 1000.0, 1500.0], "watt"), ["0 W", "500 W", "1 kW", "1.5 kW"]);
        assert_eq!(labels(&[40_000.0], "currency:EUR"), ["€40,000"]);
        assert_eq!(labels(&[2_000_000.0], "bytes"), ["1.91 MiB"]);
        assert_eq!(ticks(&[1.0], Some("suffix:€"), at(En)), None);
        assert_eq!(ticks(&[1.0], None, at(En)), None);
        assert_eq!(tick_suffix(Some("suffix:€")), "\u{a0}€");
        assert_eq!(tick_suffix(Some("watt")), "");
    }

    #[test]
    fn only_catalog_units_and_custom_suffixes_are_known() {
        assert!(is_known("bytes") && is_known("currency:EUR") && is_known("suffix:Kerne") && is_known("fromNow"));
        assert!(!is_known("currencyEUR") && !is_known("currency:XXX") && !is_known("kbytes"));
    }
}
