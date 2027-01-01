//! How a report's charts colour and name their series, as the UI decides it
//! (`ui/src/panels/fieldConfig/fieldConfig.ts`, `seriesColor.ts`): the panel's field options
//! (`fieldConfig`) give every field its options, the defaults first, then every override that
//! matches the field's name (or its name with labels) in order, a later one winning property by
//! property and an explicit `null` clearing it. A series' colour is its own (a tone or a free
//! colour `#rrggbb`), else its colour scheme's (the threshold base step, one colour, a ramp step),
//! else the monochrome look for a lone series, else the palette by its place. The colours are the
//! light theme's (`ui/src/styles/tokens.css`) as sRGB, since a report is printed on white.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use super::units;
use crate::shapes::{Field, Unread};

pub type Rgb = (u8, u8, u8);

/// `--chart-1` to `--chart-8`.
pub const PALETTE: [Rgb; 8] = [
    (56, 128, 176),
    (107, 66, 2),
    (28, 97, 156),
    (198, 113, 91),
    (24, 89, 61),
    (77, 18, 80),
    (121, 95, 18),
    (40, 40, 44),
];
/// `--chart-mono` and `--chart-mono-compare`: a lone series and its comparison series.
pub const MONO: Rgb = (31, 31, 34);
pub const MONO_COMPARE: Rgb = (113, 113, 118);
/// `--tone-ok`, `--tone-warn`, `--tone-critical` and the neutral tone (`--border-strong`).
const OK: Rgb = (0, 110, 68);
const WARN: Rgb = (190, 125, 0);
const CRITICAL: Rgb = (108, 0, 3);
pub const NEUTRAL: Rgb = (121, 122, 128);
/// The colour schemes' ramps, five steps each (`--ramp-gyr-*`, `--ramp-blues-*`, `--ramp-grays-*`).
const RAMP_GYR: [Rgb; 5] = [(29, 125, 62), (93, 123, 15), (148, 109, 0), (177, 83, 0), (176, 43, 39)];
const RAMP_BLUES: [Rgb; 5] = [(87, 141, 178), (57, 119, 168), (26, 96, 158), (18, 74, 137), (17, 53, 112)];
const RAMP_GRAYS: [Rgb; 5] = [(134, 134, 137), (104, 104, 108), (77, 77, 80), (53, 53, 56), (31, 31, 34)];

/// Overrides the UI reads at most (`LIMITS.overrides`).
const MAX_OVERRIDES: usize = 50;
/// Characters of a name a pattern is tested on (`pattern.ts`, `MAX_TESTED_CHARS`).
const MAX_TESTED_CHARS: usize = 1000;
/// Largest compiled size of an override's pattern, as `panel_options` checks it.
const MAX_PATTERN_BYTES: usize = 10 * (1 << 20);

/// A tone's colour, or a free colour (`#rrggbb`) as itself.
pub fn color_of(value: &str) -> Option<Rgb> {
    let tone = match value {
        "ok" => OK,
        "warn" => WARN,
        "critical" => CRITICAL,
        "neutral" => NEUTRAL,
        _ => {
            if let Some(n) = value.strip_prefix("chart-").and_then(|n| n.parse::<usize>().ok())
                && (1..=PALETTE.len()).contains(&n)
            {
                return Some(PALETTE[n - 1]);
            }
            return hex(value);
        }
    };
    Some(tone)
}

fn hex(value: &str) -> Option<Rgb> {
    let digits = value.strip_prefix('#')?;
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let byte = |i: usize| u8::from_str_radix(&digits[i..i + 2], 16).ok();
    Some((byte(0)?, byte(2)?, byte(4)?))
}

/// A value mapping and the tone it gives (`ValueMapping`).
#[derive(Debug, Clone)]
enum Mapping {
    Value(String, Option<Rgb>),
    Range(Option<f64>, Option<f64>, Option<Rgb>),
    /// None: a pattern that does not compile matches nothing.
    Regex(Option<regex::Regex>, Option<Rgb>),
}

fn pattern(text: &str) -> Option<regex::Regex> {
    (!text.is_empty() && !crate::dashboards::pattern_syntax::refused_syntax(text))
        .then(|| regex::RegexBuilder::new(text).size_limit(MAX_PATTERN_BYTES).build().ok())
        .flatten()
}

/// The first `max` characters of a text, as patterns test it.
fn tested(text: &str) -> &str {
    match text.char_indices().nth(MAX_TESTED_CHARS) {
        Some((at, _)) => &text[..at],
        None => text,
    }
}

/// The options of one field that decide how a report draws it.
#[derive(Debug, Clone, Default)]
pub struct Options {
    pub display_name: Option<String>,
    /// The field's own colour.
    pub color: Option<Rgb>,
    pub scheme: Option<String>,
    /// The threshold steps: the base first (no value), then the others by value, each with its
    /// colour (its free colour, else its tone), as `parseThresholds` reads them.
    pub steps: Vec<(Option<f64>, Rgb)>,
    /// The steps compare where a value lies between min and max, 0 to 100.
    pub percentage: bool,
    mappings: Vec<Mapping>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub comparison: bool,
    /// The unit and decimals values are written with; an unknown stored unit is left out.
    pub style: units::Style,
}

impl Options {
    fn from_map(map: &Map<String, Value>) -> Self {
        let thresholds = map.get("thresholds");
        let mut steps: Vec<(Option<f64>, Rgb)> = Vec::new();
        for s in thresholds.and_then(|t| t.get("steps")).and_then(Value::as_array).into_iter().flatten().take(20) {
            let Some(tone) = s.get("tone").and_then(Value::as_str).and_then(color_of) else { continue };
            let color = s.get("color").and_then(Value::as_str).and_then(hex).unwrap_or(tone);
            if steps.is_empty() {
                steps.push((None, color));
            } else if let Some(v) = s.get("value").and_then(Value::as_f64) {
                steps.push((Some(v), color));
            }
        }
        if steps.len() > 1 {
            steps[1..].sort_by(|a, b| a.0.unwrap_or(0.0).total_cmp(&b.0.unwrap_or(0.0)));
        }
        let tone = |m: &Value| m.get("tone").and_then(Value::as_str).and_then(color_of);
        let text = |m: &Value, key: &str| m.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
        let mappings = map
            .get("mappings")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(100)
            .filter_map(|m| match m.get("type").and_then(Value::as_str)? {
                "value" => Some(Mapping::Value(text(m, "value"), tone(m))),
                "range" => Some(Mapping::Range(
                    m.get("from").and_then(Value::as_f64),
                    m.get("to").and_then(Value::as_f64),
                    tone(m),
                )),
                "regex" => Some(Mapping::Regex(pattern(&text(m, "pattern")), tone(m))),
                _ => None,
            })
            .collect();
        Self {
            display_name: map.get("displayName").and_then(Value::as_str).filter(|n| !n.is_empty()).map(str::to_string),
            color: map.get("color").and_then(Value::as_str).and_then(color_of),
            scheme: map.get("colorScheme").and_then(Value::as_str).map(str::to_string),
            steps,
            percentage: thresholds.and_then(|t| t.get("mode")).and_then(Value::as_str) == Some("percentage"),
            mappings,
            min: map.get("min").and_then(Value::as_f64),
            max: map.get("max").and_then(Value::as_f64),
            comparison: map.get("comparison").and_then(Value::as_bool) == Some(true),
            style: units::Style {
                unit: map.get("unit").and_then(Value::as_str).filter(|u| !u.is_empty()).map(str::to_string),
                decimals: map
                    .get("decimals")
                    .and_then(Value::as_f64)
                    .filter(|d| d.fract() == 0.0)
                    .map(|d| d.clamp(0.0, units::MAX_DECIMALS as f64) as usize),
            },
        }
    }

    /// The colour a value's mapping or threshold step gives it (`displayValue`, `displayColor`):
    /// a mapping's tone wins over the step; none when neither gives one. `range` is the data's
    /// range for percentage steps; the field's min and max win over it (`rangeOf`).
    pub fn value_color(&self, raw: &Value, range: (f64, f64)) -> Option<Rgb> {
        let numeric = crate::analysis::steps::number_at(raw);
        if raw.is_null() || numeric.is_some_and(|v| !v.is_finite()) {
            return None;
        }
        let as_text = match raw {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        };
        let mapped = self.mappings.iter().find_map(|m| {
            let (hit, tone) = match m {
                Mapping::Value(wanted, tone) => {
                    let number = wanted.trim().parse::<f64>().ok().filter(|_| !wanted.trim().is_empty());
                    let hit = match (numeric, number) {
                        (Some(a), Some(b)) => a == b,
                        _ => &as_text == wanted,
                    };
                    (hit, tone)
                }
                Mapping::Range(from, to, tone) => {
                    let hit = numeric.is_some_and(|v| from.is_none_or(|f| v >= f) && to.is_none_or(|t| v <= t));
                    (hit, tone)
                }
                // A pattern says something about the value, which nobody knows for one not read.
                Mapping::Regex(re, tone) => {
                    let known = Unread::parse(&as_text).is_none();
                    (known && re.as_ref().is_some_and(|re| re.is_match(tested(&as_text))), tone)
                }
            };
            hit.then_some(*tone)
        });
        if let Some(Some(tone)) = mapped {
            return Some(tone);
        }
        let v = numeric?;
        let (base, rest) = self.steps.split_first()?;
        let position = if self.percentage {
            let (min, max) = (self.min.unwrap_or(range.0), self.max.unwrap_or(range.1));
            let span = if max - min == 0.0 { 1.0 } else { max - min };
            (v - min) / span * 100.0
        } else {
            v
        };
        let mut found = base.1;
        for (value, color) in rest {
            if value.is_some_and(|s| position >= s) {
                found = *color;
            }
        }
        Some(found)
    }

    /// The colour of series `index` of `count`, as `seriesColor` decides it.
    pub fn series_color(&self, index: usize, count: usize, mono: bool) -> Rgb {
        if let Some(c) = self.color {
            return c;
        }
        let scheme = self.scheme.as_deref();
        if scheme == Some("thresholds")
            && let Some((_, base)) = self.steps.first()
        {
            return *base;
        }
        let ramp = match scheme {
            Some("single") => return PALETTE[0],
            Some("greenYellowRed") => Some(&RAMP_GYR),
            Some("blues") => Some(&RAMP_BLUES),
            Some("grays") => Some(&RAMP_GRAYS),
            _ => None,
        };
        if let Some(ramp) = ramp {
            // Spread evenly along the ramp, the first and the last at its ends (`rampClass`).
            let step = if count <= 1 { 0 } else { ((index * 4) as f64 / (count - 1) as f64).round() as usize };
            return ramp[step.min(4)];
        }
        if self.comparison {
            return MONO_COMPARE;
        }
        if mono { MONO } else { PALETTE[index % PALETTE.len()] }
    }
}

enum Matcher {
    Name(String),
    /// None: a pattern that does not compile matches nothing, as in the UI.
    Pattern(Option<regex::Regex>),
}

/// A panel's `fieldConfig`, read defensively: what does not fit is left out.
pub struct FieldConfig {
    defaults: Map<String, Value>,
    overrides: Vec<(Matcher, Map<String, Value>)>,
}

/// A field's name with its labels as the UI writes it (`seriesName`): `up{job="api"}`.
pub fn ui_series_name(name: &str, labels: Option<&BTreeMap<String, String>>) -> String {
    let labels: Vec<String> = labels
        .into_iter()
        .flatten()
        .filter(|(k, _)| k.as_str() != "__name__")
        .map(|(k, v)| format!("{k}=\"{v}\""))
        .collect();
    if labels.is_empty() || name.contains('{') { name.to_string() } else { format!("{name}{{{}}}", labels.join(", ")) }
}

impl FieldConfig {
    pub fn parse(value: &Value) -> Self {
        let defaults = value.get("defaults").and_then(Value::as_object).cloned().unwrap_or_default();
        let overrides = value
            .get("overrides")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(MAX_OVERRIDES)
            .filter_map(|o| {
                let matcher = o.get("matcher")?;
                let text = matcher.get("value").and_then(Value::as_str).unwrap_or_default().to_string();
                let matcher = if matcher.get("type").and_then(Value::as_str) == Some("regex") {
                    Matcher::Pattern(pattern(&text))
                } else {
                    Matcher::Name(text)
                };
                let properties = o.get("properties").and_then(Value::as_object).cloned().unwrap_or_default();
                Some((matcher, properties))
            })
            .collect();
        Self { defaults, overrides }
    }

    /// Whether an override applies to a field of this name and these labels.
    fn matches(matcher: &Matcher, names: &[&str]) -> bool {
        match matcher {
            Matcher::Name(n) => names.contains(&n.as_str()),
            Matcher::Pattern(Some(re)) => names.iter().any(|name| re.is_match(tested(name))),
            Matcher::Pattern(None) => false,
        }
    }

    /// The options in effect for a field (`fieldOptionsFor`), the unit its source sent the lowest;
    /// `also` is a further name the overrides may match, such as a pie slice's category
    /// (`rowOptions`).
    pub fn for_field(&self, field: &Field, also: Option<&str>) -> Options {
        self.options_for(&field.name, field.labels.as_ref(), field.unit.as_deref(), also)
    }

    fn options_for(
        &self,
        name: &str,
        labels: Option<&BTreeMap<String, String>>,
        unit: Option<&str>,
        also: Option<&str>,
    ) -> Options {
        let full = ui_series_name(name, labels);
        let mut names = vec![name, full.as_str()];
        if let Some(also) = also {
            names.push(also);
        }
        // A unit Kalzit does not know (an id another tool stored) counts as none (`shownFieldConfig`).
        let unknown =
            |key: &str, value: &Value| key == "unit" && value.as_str().is_some_and(|u| !units::is_known(u));
        let mut options = Map::new();
        if let Some(unit) = unit.filter(|u| !u.is_empty()) {
            options.insert("unit".into(), unit.into());
        }
        for (key, value) in &self.defaults {
            if !unknown(key, value) {
                options.insert(key.clone(), value.clone());
            }
        }
        for (matcher, properties) in &self.overrides {
            if Self::matches(matcher, &names) {
                for (key, value) in properties {
                    if value.is_null() {
                        options.remove(key);
                    } else if !unknown(key, value) {
                        options.insert(key.clone(), value.clone());
                    }
                }
            }
        }
        Options::from_map(&options)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn tones_and_free_colours_read_as_the_ui_draws_them() {
        assert_eq!(color_of("chart-1"), Some(PALETTE[0]));
        assert_eq!(color_of("chart-8"), Some(PALETTE[7]));
        assert_eq!(color_of("chart-9"), None);
        assert_eq!(color_of("ok"), Some(OK));
        assert_eq!(color_of("#FF8000"), Some((255, 128, 0)));
        assert_eq!(color_of("#ff80"), None);
        assert_eq!(color_of("red"), None);
    }

    #[test]
    fn overrides_apply_in_order_and_null_clears() {
        let config = FieldConfig::parse(&json!({
            "defaults": { "color": "chart-3", "displayName": "Alle" },
            "overrides": [
                { "matcher": { "type": "name", "value": "b" }, "properties": { "color": "#00ff00" } },
                { "matcher": { "type": "regex", "value": "^c" }, "properties": { "color": null, "displayName": null } },
                { "matcher": { "type": "name", "value": "cpu{host=\"x\"}" }, "properties": { "displayName": "X" } },
                { "matcher": { "type": "regex", "value": "(" }, "properties": { "color": "ok" } }
            ]
        }));
        let a = config.options_for("a", None, None, None);
        assert_eq!((a.color, a.display_name.as_deref()), (Some(PALETTE[2]), Some("Alle")));
        assert_eq!(config.options_for("b", None, None, None).color, Some((0, 255, 0)));
        let labels = BTreeMap::from([("host".to_string(), "x".to_string())]);
        let c = config.options_for("cpu", Some(&labels), None, None);
        assert_eq!((c.color, c.display_name.as_deref()), (None, Some("X")));
        // A slice's name matches too.
        assert_eq!(config.options_for("value", None, None, Some("b")).color, Some((0, 255, 0)));
    }

    #[test]
    fn units_follow_the_overrides_and_unknown_ones_count_as_none() {
        let config = FieldConfig::parse(&json!({
            "defaults": { "unit": "currencyEUR", "decimals": 1 },
            "overrides": [
                { "matcher": { "type": "name", "value": "size" }, "properties": { "unit": "bytes", "decimals": null } },
                { "matcher": { "type": "name", "value": "bare" }, "properties": { "unit": null } },
                { "matcher": { "type": "name", "value": "odd" }, "properties": { "unit": "kbytes" } }
            ]
        }));
        let of = |name: &str| {
            let o = config.options_for(name, None, Some("ms"), None);
            (o.style.unit, o.style.decimals)
        };
        // The source's own unit stays in effect where the stored one is unknown.
        assert_eq!(of("any"), (Some("ms".into()), Some(1)));
        assert_eq!(of("odd"), (Some("ms".into()), Some(1)));
        assert_eq!(of("size"), (Some("bytes".into()), None));
        assert_eq!(of("bare"), (None, Some(1)));
    }

    #[test]
    fn values_take_the_colour_of_their_mapping_then_their_threshold_step() {
        let config = FieldConfig::parse(&json!({ "defaults": {
            "thresholds": { "mode": "absolute", "steps": [
                { "value": null, "tone": "ok" }, { "value": 80, "tone": "critical" }, { "value": 50, "tone": "warn", "color": "#123456" }
            ] },
            "mappings": [{ "type": "value", "value": "7", "tone": "chart-2" }, { "type": "regex", "pattern": "^x", "tone": "neutral" }]
        } }));
        let o = config.options_for("v", None, None, None);
        let at = |v: Value| o.value_color(&v, (0.0, 100.0));
        assert_eq!(at(json!(7)), Some(PALETTE[1]));
        assert_eq!(at(json!(10)), Some(OK));
        assert_eq!(at(json!(60)), Some((0x12, 0x34, 0x56)));
        assert_eq!(at(json!(90)), Some(CRITICAL));
        assert_eq!(at(json!("xy")), Some(NEUTRAL));
        // A pattern says nothing about a value that was not read; its exact text does.
        let any = FieldConfig::parse(&json!({ "defaults": { "mappings": [
            { "type": "value", "value": "(binary, 2 B)", "tone": "warn" }, { "type": "regex", "pattern": ".", "tone": "ok" }
        ] } }));
        let mapped = |v: &str| any.options_for("v", None, None, None).value_color(&json!(v), (0.0, 1.0));
        assert_eq!((mapped("a"), mapped("(binary, 9 B)"), mapped("(binary, 2 B)")), (Some(OK), None, Some(WARN)));
        assert_eq!(at(Value::Null), None);
        let percent = FieldConfig::parse(&json!({ "defaults": { "max": 200,
            "thresholds": { "mode": "percentage", "steps": [{ "value": null, "tone": "ok" }, { "value": 50, "tone": "warn" }] } } }));
        let p = percent.options_for("v", None, None, None);
        assert_eq!(
            (p.value_color(&json!(90), (0.0, 100.0)), p.value_color(&json!(110), (0.0, 100.0))),
            (Some(OK), Some(WARN))
        );
        assert_eq!(
            FieldConfig::parse(&json!({})).options_for("v", None, None, None).value_color(&json!(1), (0.0, 1.0)),
            None
        );
    }

    #[test]
    fn series_colours_follow_the_scheme_then_the_palette() {
        let plain = Options::default();
        assert_eq!(plain.series_color(0, 1, true), MONO);
        assert_eq!(plain.series_color(9, 10, false), PALETTE[1]);
        let single = Options { scheme: Some("single".into()), ..Default::default() };
        assert_eq!(single.series_color(3, 4, false), PALETTE[0]);
        let ramp = Options { scheme: Some("blues".into()), ..Default::default() };
        assert_eq!((ramp.series_color(0, 3, false), ramp.series_color(2, 3, false)), (RAMP_BLUES[0], RAMP_BLUES[4]));
        let config = FieldConfig::parse(&json!({ "defaults": { "colorScheme": "thresholds",
            "thresholds": { "mode": "absolute", "steps": [{ "value": null, "tone": "warn", "color": "#123456" }] } } }));
        assert_eq!(config.options_for("x", None, None, None).series_color(0, 2, false), (0x12, 0x34, 0x56));
    }
}
