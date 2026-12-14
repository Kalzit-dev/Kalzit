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

/// The options of one field that decide how a report draws it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Options {
    pub display_name: Option<String>,
    /// The field's own colour.
    pub color: Option<Rgb>,
    pub scheme: Option<String>,
    /// The colour of the thresholds' base step.
    pub threshold_base: Option<Rgb>,
    pub comparison: bool,
}

impl Options {
    fn from_map(map: &Map<String, Value>) -> Self {
        let threshold_base =
            map.get("thresholds").and_then(|t| t.get("steps")).and_then(Value::as_array).and_then(|steps| {
                // The first step with a known tone is the base (`parseThresholds`).
                steps.iter().find_map(|s| {
                    let tone = s.get("tone").and_then(Value::as_str).and_then(color_of)?;
                    Some(s.get("color").and_then(Value::as_str).and_then(hex).unwrap_or(tone))
                })
            });
        Self {
            display_name: map.get("displayName").and_then(Value::as_str).filter(|n| !n.is_empty()).map(str::to_string),
            color: map.get("color").and_then(Value::as_str).and_then(color_of),
            scheme: map.get("colorScheme").and_then(Value::as_str).map(str::to_string),
            threshold_base,
            comparison: map.get("comparison").and_then(Value::as_bool) == Some(true),
        }
    }

    /// The colour of series `index` of `count`, as `seriesColor` decides it.
    pub fn series_color(&self, index: usize, count: usize, mono: bool) -> Rgb {
        if let Some(c) = self.color {
            return c;
        }
        let scheme = self.scheme.as_deref();
        if scheme == Some("thresholds")
            && let Some(base) = self.threshold_base
        {
            return base;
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
                    let compiled = (!text.is_empty() && !crate::dashboards::pattern_syntax::refused_syntax(&text))
                        .then(|| regex::RegexBuilder::new(&text).size_limit(MAX_PATTERN_BYTES).build().ok())
                        .flatten();
                    Matcher::Pattern(compiled)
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
            Matcher::Pattern(Some(re)) => names.iter().any(|name| {
                let tested = match name.char_indices().nth(MAX_TESTED_CHARS) {
                    Some((at, _)) => &name[..at],
                    None => name,
                };
                re.is_match(tested)
            }),
            Matcher::Pattern(None) => false,
        }
    }

    /// The options in effect for a field (`fieldOptionsFor`); `also` is a further name the
    /// overrides may match, such as a pie slice's category (`rowOptions`).
    pub fn options_for(&self, name: &str, labels: Option<&BTreeMap<String, String>>, also: Option<&str>) -> Options {
        let full = ui_series_name(name, labels);
        let mut names = vec![name, full.as_str()];
        if let Some(also) = also {
            names.push(also);
        }
        let mut options = self.defaults.clone();
        for (matcher, properties) in &self.overrides {
            if Self::matches(matcher, &names) {
                for (key, value) in properties {
                    if value.is_null() {
                        options.remove(key);
                    } else {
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
        let a = config.options_for("a", None, None);
        assert_eq!((a.color, a.display_name.as_deref()), (Some(PALETTE[2]), Some("Alle")));
        assert_eq!(config.options_for("b", None, None).color, Some((0, 255, 0)));
        let labels = BTreeMap::from([("host".to_string(), "x".to_string())]);
        let c = config.options_for("cpu", Some(&labels), None);
        assert_eq!((c.color, c.display_name.as_deref()), (None, Some("X")));
        // A slice's name matches too.
        assert_eq!(config.options_for("value", None, Some("b")).color, Some((0, 255, 0)));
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
        assert_eq!(config.options_for("x", None, None).series_color(0, 2, false), (0x12, 0x34, 0x56));
    }
}
