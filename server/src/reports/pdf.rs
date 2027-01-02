//! Kalzit's own PDF renderer for reports: no browser, no outside service, one binary on Windows
//! and Linux. It draws close to the UI, not pixel for pixel: A4 landscape, a cover with the
//! dashboard, time range and variable values, then one card per panel in the dashboard's order.
//!
//! Each result is drawn in its own shape: frames as time series, bars, a pie, stat values or
//! tables, every query of a panel in one chart as the UI draws it (bars of several queries stand
//! side by side per category, or stacked; series take their names and colours from the panel's
//! field options, `look`),
//! documents as an indented tree excerpt, graphs as a static layout of nodes and edges, a text
//! panel's Markdown with its headings, lists and tables (`text`), over several pages when it is
//! long. A panel
//! whose result the renderer cannot draw in its type, or that failed, gets a placeholder with the
//! reason; nothing is converted silently. Charts, tables and graphs are vector paths; text is
//! Instrument Sans (SIL Open Font License, `server/assets/fonts`), embedded as a subset.
//!
//! Everything is bounded: at most 8 series per chart, 25 table rows, 40 lines of documents and
//! 150 graph nodes per panel, and 300 lines of a text panel; what is left out is said under the
//! panel.

use std::collections::{BTreeMap, HashMap};
use std::fmt::Write as _;
use std::ops::Range;

use chrono::{NaiveDateTime, NaiveTime};
use chrono_tz::Tz;
use krilla::Document;
use krilla::color::rgb;
use krilla::geom::{Path, PathBuilder, Point};
use krilla::num::NormalizedF32;
use krilla::page::PageSettings;
use krilla::paint::{Fill, LineCap, LineJoin, Stroke, StrokeDash};
use krilla::surface::Surface;
use krilla::text::{Font, TextDirection};
use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};
use serde_json::Value;

use super::gather::{Content, Gathered, PanelOut, Results};
use super::look::{self, PALETTE, Rgb};
use super::markdown::Fill as TextFill;
use super::model::ReportLanguage;
use super::range::local;
use super::units::{self, At, Style};
use crate::analysis::steps::{NamedFrame, number_at};
use crate::shapes::{DocumentSet, FieldType, Frame, GraphSet, Unread, json_cell_text};

mod text;

use text::TextLayout;

static LATIN: &[u8] = include_bytes!("../../assets/fonts/instrument-sans-latin.ttf");
static LATIN_EXT: &[u8] = include_bytes!("../../assets/fonts/instrument-sans-latin-ext.ttf");

/// A4 landscape, in points.
const PAGE_W: f32 = 842.0;
const PAGE_H: f32 = 595.0;
const MARGIN: f32 = 36.0;
const FOOTER: f32 = 22.0;
const CARD_PAD: f32 = 12.0;
const CARD_HEAD: f32 = 26.0;
const GAP: f32 = 12.0;
const ROW_H: f32 = 15.0;
const LINE_H: f32 = 13.0;

pub const MAX_SERIES: usize = 8;
pub const MAX_TABLE_ROWS: usize = 25;
pub const MAX_DOCUMENT_LINES: usize = 40;
pub const MAX_GRAPH_NODES: usize = 150;
pub const MAX_GRAPH_EDGES: usize = 2000;
/// Documents a card shows the start of.
pub const MAX_DOCUMENTS: usize = 20;
pub const MAX_POINTS: usize = 2000;
pub const MAX_BARS: usize = 24;
/// The key of `Results::totals` that holds a bar panel's categories before the cut.
pub const BAR_CATEGORIES: &str = "#categories";
/// Rows of a pie's result of categories that are read; the slices beyond `MAX_SLICES` are summed.
pub const MAX_PIE_ROWS: usize = 1000;
/// Slices a pie shows; the smallest of the rest are summed into one "other" slice (as the UI).
const MAX_SLICES: usize = 20;
/// Results of one panel drawn as tables, one below the other.
const MAX_TABLES: usize = 3;
/// A pie's diameter with its room, in points.
const PIE_SIZE: f32 = 170.0;
/// Spans a trace's waterfall shows.
pub const MAX_SPANS: usize = 40;
/// Characters of one text the renderer looks at; longer text is cut before it is measured.
const MAX_TEXT_CHARS: usize = 256;
/// Characters of a text panel the renderer reads (the most a panel stores).
const MAX_PANEL_TEXT_CHARS: usize = 20_000;
/// How long rendering one report may take.
pub const RENDER_DEADLINE: std::time::Duration = std::time::Duration::from_secs(60);
const MAX_TEXT_LINES: usize = 30;

/// The UI's light theme (`ui/src/styles/tokens.css`), as sRGB.
const TEXT: Rgb = (23, 23, 26);
const MUTED: Rgb = (87, 87, 95);
const BORDER: Rgb = (225, 225, 228);
const GRID: Rgb = (238, 238, 241);
const SURFACE: Rgb = (255, 255, 255);
const BG: Rgb = (248, 248, 249);

/// A finished file.
pub struct Rendered {
    pub bytes: Vec<u8>,
    pub pages: usize,
}

/// The texts of the file, in the report's language.
struct Words {
    language: ReportLanguage,
    page: &'static str,
    of: &'static str,
    dashboard: &'static str,
    range: &'static str,
    variables: &'static str,
    /// A variable at "All" (`$__all`), as the dashboard's bar names it.
    all: &'static str,
    generated: &'static str,
    not_shown: &'static str,
    no_data: &'static str,
    /// A pie whose numbers are all zero or below.
    no_slice: &'static str,
    more_rows: &'static str,
    more_series: &'static str,
    more_documents: &'static str,
    more_nodes: &'static str,
    /// "4 Gruppen für 100.000 Knoten": one group, several groups, "for", "nodes".
    groups_for: (&'static str, &'static str, &'static str, &'static str),
    /// The name of the group of the rest ("14 weitere") and of nodes without a value.
    other_groups: &'static str,
    without: &'static str,
    more_edges: &'static str,
    more_spans: &'static str,
    more_bars: &'static str,
    /// Values left out at their bars: one, several.
    values_left_out: (&'static str, &'static str),
    more_results: &'static str,
    /// The pie slice that sums up the smallest ones.
    other_slice: &'static str,
    document: &'static str,
    more_text: &'static str,
    /// Values of variables shown as "…" in a text: one, several.
    long_values: (&'static str, &'static str),
    more_columns: &'static str,
    /// In the title of a card that goes on from the page before.
    continued: &'static str,
    not_drawn: &'static str,
    shape_mismatch: &'static str,
    /// A pick of another data source left the dashboard's ad hoc filters behind.
    filters_not_applied: &'static str,
}

const DE: Words = Words {
    language: ReportLanguage::De,
    page: "Seite",
    of: "von",
    dashboard: "Dashboard",
    range: "Zeitraum",
    variables: "Variablen",
    all: "Alle",
    generated: "Erstellt",
    not_shown: "Nicht dargestellt",
    no_data: "Keine Daten im Zeitraum.",
    no_slice: "Ein Kreisdiagramm zeigt nur Werte über null, und kein Kreisstück hat einen.",
    more_rows: "weitere Zeilen nicht gezeigt (vollständig in der CSV-Datei).",
    more_series: "weitere Reihen nicht gezeigt.",
    more_documents: "weitere Dokumente oder Zeilen nicht gezeigt.",
    more_nodes: "weitere Knoten nicht gezeigt.",
    groups_for: ("Gruppe", "Gruppen", "für", "Knoten"),
    other_groups: "weitere",
    without: "ohne",
    more_edges: "weitere Kanten nicht gezeigt.",
    more_spans: "weitere Spans nicht gezeigt; als Tabelle mit dem Schritt spanTable.",
    more_bars: "weitere Kategorien nicht gezeigt.",
    values_left_out: ("Wert hat an seinem Balken keinen Platz.", "Werte haben an ihren Balken keinen Platz."),
    more_results: "weitere Ergebnisse nicht gezeigt (vollständig in der CSV-Datei).",
    other_slice: "Sonstige",
    document: "Dokument",
    more_text: "weitere Textzeilen nicht gezeigt.",
    long_values: (
        "Variablenwert ist zu lang für den Text und steht als „…“ da.",
        "Variablenwerte sind zu lang für den Text und stehen als „…“ da.",
    ),
    more_columns: "weitere Spalten nicht gezeigt.",
    continued: "Fortsetzung",
    not_drawn: "Dieser Panel-Typ wird im PDF noch nicht gezeichnet; die Werte als Tabelle:",
    shape_mismatch: "Das Panel zeigt eine andere Form, als die Abfrage liefert",
    filters_not_applied: "Die Ad-hoc-Filter gelten für eine andere Datenquelle und schränken dieses Panel nicht ein.",
};

const EN: Words = Words {
    language: ReportLanguage::En,
    page: "Page",
    of: "of",
    dashboard: "Dashboard",
    range: "Time range",
    variables: "Variables",
    all: "All",
    generated: "Generated",
    not_shown: "Not shown",
    no_data: "No data in the time range.",
    no_slice: "A pie shows values above zero only, and no slice has one.",
    more_rows: "more rows not shown (all of them in the CSV file).",
    more_series: "more series not shown.",
    more_documents: "more documents or lines not shown.",
    more_nodes: "more nodes not shown.",
    groups_for: ("group", "groups", "for", "nodes"),
    other_groups: "more",
    without: "without",
    more_edges: "more relationships not shown.",
    more_spans: "more spans not shown; as a table with the spanTable step.",
    more_bars: "more categories not shown.",
    values_left_out: ("value does not fit at its bar.", "values do not fit at their bars."),
    more_results: "more results not shown (all of them in the CSV file).",
    other_slice: "Other",
    document: "Document",
    more_text: "more lines of text not shown.",
    long_values: (
        "variable value is too long for the text and shown as \"…\".",
        "variable values are too long for the text and shown as \"…\".",
    ),
    more_columns: "more columns not shown.",
    continued: "continued",
    not_drawn: "This panel type is not drawn in PDF files yet; its values as a table:",
    shape_mismatch: "The panel shows another result shape than the query returns",
    filters_not_applied: "The ad hoc filters belong to another data source and do not narrow this panel.",
};

fn words(lang: ReportLanguage) -> &'static Words {
    match lang {
        ReportLanguage::De => &DE,
        ReportLanguage::En => &EN,
    }
}

// ---------------------------------------------------------------------------------------------
// Fonts and text

#[derive(Clone, Copy, PartialEq, Eq)]
enum Weight {
    Regular,
    Semibold,
}

struct Face {
    pdf: Font,
    shaper: rustybuzz::Face<'static>,
}

/// Instrument Sans in two weights, each as the Latin file and the Latin Extended one for the
/// characters the first does not have.
struct Fonts {
    faces: [[Face; 2]; 2],
}

impl Fonts {
    fn load() -> Result<Self, String> {
        let face = |data: &'static [u8], weight: f32| -> Result<Face, String> {
            let tag = krilla::text::Tag::new(b"wght");
            let pdf = Font::new_variable(data.into(), 0, &[(tag, weight)]).ok_or("the report font cannot be read")?;
            let mut shaper = rustybuzz::Face::from_slice(data, 0).ok_or("the report font cannot be read")?;
            shaper.set_variation(rustybuzz::ttf_parser::Tag::from_bytes(b"wght"), weight);
            Ok(Face { pdf, shaper })
        };
        Ok(Self {
            faces: [[face(LATIN, 400.0)?, face(LATIN_EXT, 400.0)?], [face(LATIN, 600.0)?, face(LATIN_EXT, 600.0)?]],
        })
    }

    fn pair(&self, weight: Weight) -> &[Face; 2] {
        &self.faces[usize::from(weight == Weight::Semibold)]
    }

    /// The text in runs of one file each.
    fn runs<'t>(&self, text: &'t str, weight: Weight) -> Vec<(usize, &'t str)> {
        let pair = self.pair(weight);
        let mut out: Vec<(usize, &'t str)> = Vec::new();
        let mut start = 0;
        let mut current = None;
        for (i, c) in text.char_indices() {
            let which =
                if pair[0].shaper.glyph_index(c).is_some() || pair[1].shaper.glyph_index(c).is_none() { 0 } else { 1 };
            match current {
                Some(w) if w == which => {}
                Some(w) => {
                    out.push((w, &text[start..i]));
                    start = i;
                    current = Some(which);
                }
                None => current = Some(which),
            }
        }
        if let Some(w) = current {
            out.push((w, &text[start..]));
        }
        out
    }

    fn width(&self, text: &str, size: f32, weight: Weight) -> f32 {
        let pair = self.pair(weight);
        self.runs(&drawable(text), weight).into_iter().map(|(i, run)| advance(&pair[i].shaper, run, size)).sum()
    }

    /// `text` cut to fit `max` with an ellipsis: at most `MAX_TEXT_CHARS` characters are looked at,
    /// and the cut is found by halving, so a long cell costs a few shapings, not one per character.
    fn fit(&self, text: &str, max: f32, size: f32, weight: Weight) -> String {
        let chars: Vec<char> = text.chars().take(MAX_TEXT_CHARS + 1).collect();
        let whole = chars.len() <= MAX_TEXT_CHARS;
        if whole && self.width(text, size, weight) <= max {
            return text.to_string();
        }
        let with_ellipsis = |n: usize| chars[..n].iter().collect::<String>() + "…";
        // The longest prefix that fits with the ellipsis.
        let (mut lo, mut hi) = (0usize, chars.len().min(MAX_TEXT_CHARS));
        while lo < hi {
            let mid = (lo + hi).div_ceil(2);
            if self.width(&with_ellipsis(mid), size, weight) <= max {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        if lo == 0 && self.width("…", size, weight) > max { String::new() } else { with_ellipsis(lo) }
    }

    /// The largest size from `size` down to `least` at which `text` fits: a number is written
    /// smaller before it is cut.
    fn fit_size(&self, text: &str, max: f32, size: f32, least: f32, weight: Weight) -> f32 {
        let mut size = size;
        while size > least && self.width(text, size, weight) > max {
            size = (size - 0.5).max(least);
        }
        size
    }

    /// Lines of at most `max` wide, broken between words (a word longer than a line is cut).
    fn wrap(&self, text: &str, max: f32, size: f32, weight: Weight) -> Vec<String> {
        let mut lines = Vec::new();
        let text: String = text.chars().take(MAX_PANEL_TEXT_CHARS).collect();
        for paragraph in text.split('\n') {
            if lines.len() >= MAX_TEXT_LINES {
                break;
            }
            let mut line = String::new();
            for word in paragraph.split_whitespace() {
                if lines.len() >= MAX_TEXT_LINES {
                    break;
                }
                let word: String = word.chars().take(MAX_TEXT_CHARS).collect();
                let word = word.as_str();
                let candidate = if line.is_empty() { word.to_string() } else { format!("{line} {word}") };
                if self.width(&candidate, size, weight) <= max || line.is_empty() {
                    line = candidate;
                } else {
                    lines.push(std::mem::take(&mut line));
                    line = word.to_string();
                }
            }
            lines.push(self.fit(&line, max, size, weight));
        }
        lines
    }
}

fn advance(face: &rustybuzz::Face<'_>, text: &str, size: f32) -> f32 {
    let mut buffer = rustybuzz::UnicodeBuffer::new();
    buffer.push_str(text);
    buffer.guess_segment_properties();
    let shaped = rustybuzz::shape(face, &[], buffer);
    let units: i64 = shaped.glyph_positions().iter().map(|p| i64::from(p.x_advance)).sum();
    units as f32 * size / f32::from(face.units_per_em() as u16)
}

/// Text with the characters the fonts have: they hold no micro sign, and "us" and "uW" are its
/// plain spelling where a missing glyph would be drawn as an empty box.
fn drawable(text: &str) -> std::borrow::Cow<'_, str> {
    if text.contains(['\u{b5}', '\u{3bc}']) { text.replace(['\u{b5}', '\u{3bc}'], "u").into() } else { text.into() }
}

/// Text as one line: no control characters, tabs as spaces.
fn clean(text: &str) -> String {
    drawable(text)
        .chars()
        .filter_map(|c| {
            if c == '\t' || c == '\n' || c == '\r' {
                Some(' ')
            } else if c.is_control() {
                None
            } else {
                Some(c)
            }
        })
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Drawing

fn paint(c: Rgb) -> krilla::paint::Paint {
    rgb::Color::new(c.0, c.1, c.2).into()
}

fn fill(c: Rgb) -> Fill {
    Fill { paint: paint(c), opacity: NormalizedF32::ONE, rule: Default::default() }
}

fn stroke(c: Rgb, width: f32) -> Stroke {
    Stroke { paint: paint(c), width, line_cap: LineCap::Round, line_join: LineJoin::Round, ..Default::default() }
}

fn rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<Path> {
    let mut pb = PathBuilder::new();
    let r = r.min(w / 2.0).min(h / 2.0).max(0.0);
    pb.move_to(x + r, y);
    pb.line_to(x + w - r, y);
    pb.quad_to(x + w, y, x + w, y + r);
    pb.line_to(x + w, y + h - r);
    pb.quad_to(x + w, y + h, x + w - r, y + h);
    pb.line_to(x + r, y + h);
    pb.quad_to(x, y + h, x, y + h - r);
    pb.line_to(x, y + r);
    pb.quad_to(x, y, x + r, y);
    pb.close();
    pb.finish()
}

fn circle_path(cx: f32, cy: f32, r: f32) -> Option<Path> {
    const K: f32 = 0.552_284_8;
    let mut pb = PathBuilder::new();
    pb.move_to(cx + r, cy);
    pb.cubic_to(cx + r, cy + K * r, cx + K * r, cy + r, cx, cy + r);
    pb.cubic_to(cx - K * r, cy + r, cx - r, cy + K * r, cx - r, cy);
    pb.cubic_to(cx - r, cy - K * r, cx - K * r, cy - r, cx, cy - r);
    pb.cubic_to(cx + K * r, cy - r, cx + r, cy - K * r, cx + r, cy);
    pb.close();
    pb.finish()
}

struct Pen<'a, 'b> {
    s: &'a mut Surface<'b>,
    fonts: &'a Fonts,
}

impl Pen<'_, '_> {
    fn fill_path(&mut self, path: Option<Path>, c: Rgb) {
        if let Some(path) = path {
            self.s.set_stroke(None);
            self.s.set_fill(Some(fill(c)));
            self.s.draw_path(&path);
        }
    }

    fn stroke_path(&mut self, path: Option<Path>, c: Rgb, width: f32, dashed: bool) {
        if let Some(path) = path {
            self.s.set_fill(None);
            let mut st = stroke(c, width);
            if dashed {
                st.dash = Some(StrokeDash { array: vec![3.0, 3.0], offset: 0.0 });
            }
            self.s.set_stroke(Some(st));
            self.s.draw_path(&path);
            self.s.set_stroke(None);
        }
    }

    fn rect(&mut self, x: f32, y: f32, w: f32, h: f32, c: Rgb) {
        self.fill_path(rect_path(x, y, w.max(0.0), h.max(0.0), 0.0), c);
    }

    fn line(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, c: Rgb, width: f32) {
        let mut pb = PathBuilder::new();
        pb.move_to(x1, y1);
        pb.line_to(x2, y2);
        self.stroke_path(pb.finish(), c, width, false);
    }

    /// Text with its baseline at `y`.
    fn text(&mut self, x: f32, y: f32, size: f32, weight: Weight, c: Rgb, text: &str) {
        let text = clean(text);
        if text.is_empty() {
            return;
        }
        self.s.set_stroke(None);
        self.s.set_fill(Some(fill(c)));
        let pair = self.fonts.pair(weight);
        let mut x = x;
        for (i, run) in self.fonts.runs(&text, weight) {
            let face = &pair[i];
            self.s.draw_text(Point::from_xy(x, y), face.pdf.clone(), size, run, false, TextDirection::Auto);
            x += advance(&face.shaper, run, size);
        }
    }

    fn text_right(&mut self, right: f32, y: f32, size: f32, weight: Weight, c: Rgb, text: &str) {
        let w = self.fonts.width(&clean(text), size, weight);
        self.text(right - w, y, size, weight, c, text);
    }

    fn text_center(&mut self, center: f32, y: f32, size: f32, weight: Weight, c: Rgb, text: &str) {
        let w = self.fonts.width(&clean(text), size, weight);
        self.text(center - w / 2.0, y, size, weight, c, text);
    }
}

// ---------------------------------------------------------------------------------------------
// Values

fn group(digits: &str, sep: char) -> String {
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(sep);
        }
        out.push(c);
    }
    out
}

/// A number as the report's language writes it, with at most `decimals` places (fewer when they
/// are zeros).
fn number_with(v: f64, decimals: usize, lang: ReportLanguage) -> String {
    if !v.is_finite() {
        return "–".into();
    }
    let (thousands, point) = match lang {
        ReportLanguage::De => ('.', ','),
        ReportLanguage::En => (',', '.'),
    };
    let text = format!("{:.*}", decimals, v.abs());
    let (int, frac) = text.split_once('.').unwrap_or((&text, ""));
    let frac = frac.trim_end_matches('0');
    let mut out = String::new();
    if v < 0.0 && (int != "0" || !frac.is_empty()) {
        out.push('-');
    }
    out.push_str(&group(int, thousands));
    if !frac.is_empty() {
        out.push(point);
        out.push_str(frac);
    }
    out
}

/// The digits of an exact number (int64, decimal) as the UI writes them, every one kept: grouped,
/// with the language's decimal sign. Up to six places stay as the source gave them (12.50 stays
/// 12.50); longer ones lose the zeros at their end. Text that is no number stays as it is.
fn exact(text: &str, lang: ReportLanguage) -> String {
    let (sign, digits) = text.strip_prefix('-').map_or(("", text), |d| ("-", d));
    let (int, frac) = digits.split_once('.').map_or((digits, None), |(i, f)| (i, Some(f)));
    let number = |d: &str| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit());
    if !number(int) || frac.is_some_and(|f| !number(f)) {
        return text.to_string();
    }
    let (thousands, point) = match lang {
        ReportLanguage::De => ('.', ','),
        ReportLanguage::En => (',', '.'),
    };
    let mut out = format!("{sign}{}", group(int, thousands));
    let frac = frac.map(|f| if f.len() > 6 { f.trim_end_matches('0') } else { f });
    if let Some(frac) = frac.filter(|f| !f.is_empty()) {
        out.push(point);
        out.push_str(frac);
    }
    out
}

/// From here on an axis names its lines by a power of ten: written out, they would be wider than
/// the chart.
const HUGE_NUMBER: f64 = 1e21;

/// The labels of a value axis: under a catalog unit as the unit writes them, else plain numbers
/// with the digits the axis' step needs and a custom suffix.
fn axis_labels(ticks: &[f64], unit: Option<&str>, at: At) -> Vec<String> {
    units::ticks(ticks, unit, at).unwrap_or_else(|| {
        let suffix = units::tick_suffix(unit);
        let largest = ticks.iter().fold(0.0f64, |a, t| a.max(t.abs()));
        if largest > 0.0 && largest < units::TINY_NUMBER {
            return ticks.iter().map(|t| units::plain(*t, at.lang) + &suffix).collect();
        }
        if largest >= HUGE_NUMBER {
            let label = |t: &f64| if *t == 0.0 { "0".into() } else { units::power(*t, 16, at.lang) };
            return ticks.iter().map(|t| label(t) + &suffix).collect();
        }
        let decimals = decimals_for(ticks.get(1).map_or(1.0, |t| t - ticks[0]));
        ticks.iter().map(|t| number_with(*t, decimals, at.lang) + &suffix).collect()
    })
}

/// A value without a field type of its own (a reduced one, a bar's) in its field's style.
fn styled(v: f64, style: &Style, at: At) -> String {
    style.write(v, at, || units::plain(v, at.lang))
}

/// A table cell in its field's style (`displayValue`): numbers with unit and decimals, times and
/// dates under a date unit; a value that was not read, text and everything else as it is.
fn styled_cell(value: &Value, field_type: FieldType, style: &Style, at: At) -> String {
    let own = || cell(value, field_type, at.zone, at.lang);
    if value.is_null() || Unread::of(value).is_some() {
        return own();
    }
    let unit = style.unit.as_deref().unwrap_or_default();
    match field_type {
        t if is_numeric(t) => number_at(value).map_or_else(own, |v| style.write(v, at, own)),
        FieldType::Time => value.as_i64().and_then(|ms| units::time(ms, unit, at)).unwrap_or_else(own),
        FieldType::Date => value.as_i64().and_then(|ms| units::day(ms, unit, at)).unwrap_or_else(own),
        _ => own(),
    }
}

/// A moment for the cover and tables: `14.11.2026 08:00` or `2026-11-14 08:00`.
fn moment(ms: i64, zone: Tz, lang: ReportLanguage) -> String {
    units::moment(ms, At { zone, lang, now: 0 })
}

/// A cell's text without a unit.
fn cell(value: &Value, field_type: FieldType, zone: Tz, lang: ReportLanguage) -> String {
    if let Some(unread) = Unread::of(value) {
        return unread.text(lang == ReportLanguage::De);
    }
    match (value, field_type) {
        (Value::Null, _) => String::new(),
        (_, FieldType::Time) => value.as_i64().map_or_else(|| value.to_string(), |ms| moment(ms, zone, lang)),
        (_, FieldType::Date) => value.as_i64().and_then(chrono::DateTime::from_timestamp_millis).map_or_else(
            || value.to_string(),
            |d| d.format(if lang == ReportLanguage::De { "%d.%m.%Y" } else { "%Y-%m-%d" }).to_string(),
        ),
        (_, FieldType::Number) => number_at(value).map_or_else(|| value.to_string(), |n| units::plain(n, lang)),
        (_, FieldType::Int64 | FieldType::Decimal) => {
            value.as_str().map_or_else(|| exact(&value.to_string(), lang), |text| exact(text, lang))
        }
        (Value::String(s), _) => s.clone(),
        (Value::Bool(b), _) => b.to_string(),
        (other, _) => json_cell_text(other),
    }
}

fn is_numeric(t: FieldType) -> bool {
    matches!(t, FieldType::Number | FieldType::Int64 | FieldType::Decimal)
}

/// The field a frame goes by in time: its first time field, else its first date field, as the
/// panels and the alert rules choose it.
fn time_field(frame: &Frame) -> Option<&crate::shapes::Field> {
    let first = |t: FieldType| frame.fields().iter().find(|x| x.field_type == t);
    first(FieldType::Time).or_else(|| first(FieldType::Date))
}

/// A field's name with its labels (`up{job="api"}` reads `up job=api`).
fn series_name(frame_name: &str, field: &crate::shapes::Field, frames: usize) -> String {
    let mut name = field.name.clone();
    if let Some(labels) = &field.labels
        && !labels.is_empty()
    {
        let parts: Vec<String> = labels.iter().map(|(k, v)| format!("{k}={v}")).collect();
        name = format!("{name} {}", parts.join(", "));
    }
    if frames > 1 { format!("{frame_name}: {name}") } else { name }
}

// ---------------------------------------------------------------------------------------------
// What each panel shows

struct Series {
    name: String,
    points: Vec<(i64, Option<f64>)>,
    color: Rgb,
    style: Style,
}

/// How the bars of one category stand: side by side, on each other, or on each other to 100 %
/// (the bar panel's `stacking`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stacking {
    None,
    Normal,
    Percent,
}

struct BarSeries {
    name: String,
    /// One value per category.
    values: Vec<Option<f64>>,
    color: Rgb,
    style: Style,
}

struct BarData {
    categories: Vec<String>,
    /// Every series; the first `MAX_SERIES` are drawn.
    series: Vec<BarSeries>,
    /// Categories not shown.
    more: usize,
    /// Series not shown.
    more_series: usize,
    stacking: Stacking,
    /// Each bar's value at its end, or inside its part of a stack, where it fits.
    show_values: bool,
}

impl BarData {
    /// The series drawn.
    fn drawn(&self) -> &[BarSeries] {
        &self.series[..self.series.len() - self.more_series]
    }
}

struct Slice {
    name: String,
    value: f64,
    color: Rgb,
    style: Style,
}

/// One result drawn as a table: its reference id, the frame, and its rows before any cut.
struct TablePart<'g> {
    name: &'g str,
    frame: &'g Frame,
    /// How each field's values are written.
    styles: Vec<Style>,
    total: usize,
}

struct Stat {
    name: String,
    /// The reduced value with its type; an int64 keeps every digit.
    value: Option<(Value, FieldType)>,
    style: Style,
}

enum Body<'g> {
    /// A trace's spans as a waterfall: depth, label, start and duration within the trace, error.
    Trace {
        rows: Vec<SpanRow>,
        from: i64,
        to: i64,
        more: usize,
    },
    Lines {
        series: Vec<Series>,
        more: usize,
    },
    Bars(BarData),
    Pie {
        slices: Vec<Slice>,
        donut: bool,
    },
    Stats(Vec<Stat>),
    /// Every table result (at most `MAX_TABLES`); `more`: the results left out.
    Table {
        tables: Vec<TablePart<'g>>,
        more: usize,
        note: Option<&'static str>,
    },
    Documents {
        lines: Vec<(usize, String, String)>,
        more: usize,
    },
    Graph {
        graph: &'g GraphSet,
        nodes: usize,
        edges: usize,
        /// Its groups, when it is too large to draw node by node.
        groups: Option<&'g crate::graph_hold::groups::GraphSummary>,
    },
    /// A text panel, drawn by its lines (`TextLayout`).
    Text(&'g str),
    Placeholder {
        message: String,
        code: String,
    },
}

const FRAME_KINDS: &[&str] = &[
    "timeseries",
    "stat",
    "bar",
    "table",
    "gauge",
    "bargauge",
    "piechart",
    "heatmap",
    "histogram",
    "state-timeline",
    "status-history",
];
const DOCUMENT_KINDS: &[&str] = &["documents", "document", "schema", "distribution"];
const GRAPH_KINDS: &[&str] = &["network", "hierarchy", "path"];

fn shape_names(r: &Results) -> String {
    let mut names = Vec::new();
    if !r.frames.is_empty() {
        names.push("frame");
    }
    if !r.documents.is_empty() {
        names.push("documents");
    }
    if !r.graphs.is_empty() {
        names.push("graph");
    }
    if !r.traces.is_empty() {
        names.push("trace");
    }
    names.join(", ")
}

fn body<'g>(panel: &'g PanelOut, zone: Tz, w: &Words) -> Body<'g> {
    let results = match &panel.content {
        Content::Text(text) => return Body::Text(text),
        Content::Unavailable { code, message, params } => {
            let message = super::reasons::text(code, params, w.language).unwrap_or_else(|| message.clone());
            return Body::Placeholder { message, code: code.clone() };
        }
        Content::Results(r) => r,
    };
    let kind = panel.kind.as_str();
    if results.frames.is_empty() && results.documents.is_empty() && results.graphs.is_empty() {
        // A trace has one way to be drawn, whatever the panel: its waterfall.
        if let Some((name, trace)) = results.traces.first() {
            let total = results.totals.get(&format!("{name}#spans")).copied().unwrap_or(trace.spans.len());
            return trace_body(trace, total);
        }
        return Body::Placeholder { message: w.no_data.into(), code: "reports.no_data".into() };
    }
    if GRAPH_KINDS.contains(&kind) {
        if let Some((name, graph)) = results.graphs.first() {
            let nodes = results.totals.get(&format!("{name}#nodes")).copied().unwrap_or(graph.nodes.len());
            let edges = results.totals.get(&format!("{name}#edges")).copied().unwrap_or(graph.edges.len());
            return Body::Graph { graph, nodes, edges, groups: results.groups.get(name) };
        }
    } else if DOCUMENT_KINDS.contains(&kind) {
        if let Some((name, set)) = results.documents.first() {
            let total = results.totals.get(name).copied().unwrap_or(set.documents.len());
            let (lines, more) = document_lines(set, total, w);
            return Body::Documents { lines, more };
        }
        // The schema and distribution panels read a projection too; a table result is a table.
        if !results.frames.is_empty() {
            return table(results, &look::FieldConfig::parse(&panel.field_config), None);
        }
    } else if FRAME_KINDS.contains(&kind) && !results.frames.is_empty() {
        return frame_body(kind, panel, results, zone, w);
    }
    if !FRAME_KINDS.contains(&kind) && !DOCUMENT_KINDS.contains(&kind) && !GRAPH_KINDS.contains(&kind) {
        // A plugin's panel or a type the renderer does not know.
        if !results.frames.is_empty() {
            return table(results, &look::FieldConfig::parse(&panel.field_config), Some(w.not_drawn));
        }
    }
    Body::Placeholder {
        message: format!("{} ({}: {}).", w.shape_mismatch, kind, shape_names(results)),
        code: "reports.shape_mismatch".into(),
    }
}

/// Whether the renderer draws `panel` as a placeholder instead of its content, and why: a stable
/// code and an English text (the outcome of a report, Redesign089 D5). The same decision as the
/// drawing, so the outcome never says a panel is in the PDF when it is not.
pub fn placeholder(panel: &PanelOut) -> Option<(String, String)> {
    let en = words(ReportLanguage::En);
    match body(panel, chrono_tz::UTC, en) {
        Body::Placeholder { code, message } => {
            let message = match (&panel.content, code.as_str()) {
                (Content::Unavailable { .. }, _) => message,
                (_, "reports.no_data") => "no data in the time range".to_string(),
                (_, "reports.no_slice") => "no slice of the pie has a value above zero".to_string(),
                (Content::Results(r), "reports.shape_mismatch") => {
                    format!(
                        "the panel shows another result shape than the query returns ({}: {})",
                        panel.kind,
                        shape_names(r)
                    )
                }
                _ => message,
            };
            Some((code, message))
        }
        _ => None,
    }
}

fn frame_body<'g>(kind: &str, panel: &'g PanelOut, results: &'g Results, zone: Tz, w: &Words) -> Body<'g> {
    let frames = results.frames.len();
    let config = look::FieldConfig::parse(&panel.field_config);
    match kind {
        "timeseries" => {
            let mut series = Vec::new();
            let mut options = Vec::new();
            for f in &results.frames {
                let Some(time) = time_field(&f.frame) else { continue };
                for field in f.frame.fields().iter().filter(|x| is_numeric(x.field_type)) {
                    let mut points: Vec<(i64, Option<f64>)> = time
                        .values
                        .iter()
                        .zip(&field.values)
                        .filter_map(|(t, v)| Some((t.as_i64()?, number_at(v))))
                        .collect();
                    points.sort_by_key(|p| p.0);
                    if points.len() > MAX_POINTS {
                        let step = points.len().div_ceil(MAX_POINTS);
                        points = points.into_iter().step_by(step).collect();
                    }
                    let o = config.for_field(field, None);
                    let name = o.display_name.clone().unwrap_or_else(|| series_name(&f.name, field, frames));
                    series.push(Series { name, points, color: PALETTE[0], style: o.style.clone() });
                    options.push(o);
                }
            }
            if series.is_empty() {
                return table(results, &config, None);
            }
            // A lone series without a colour of its own takes the monochrome look, as in the UI.
            let count = series.len();
            for (i, (s, o)) in series.iter_mut().zip(&options).enumerate() {
                s.color = o.series_color(i, count, count == 1);
            }
            let more = count.saturating_sub(MAX_SERIES);
            series.truncate(MAX_SERIES);
            Body::Lines { series, more }
        }
        "bar" => match bar_data(panel, results, &config, zone, w.language) {
            Some(data) => Body::Bars(data),
            None => table(results, &config, None),
        },
        "piechart" => {
            let slices = pie_slices(panel, results, &config, zone, w);
            if slices.is_empty() {
                let fields = results.frames.iter().flat_map(|f| f.frame.fields());
                let numbers = fields.filter(|x| is_numeric(x.field_type));
                if numbers.flat_map(|x| &x.values).any(|v| number_at(v).is_some()) {
                    return Body::Placeholder { message: w.no_slice.into(), code: "reports.no_slice".into() };
                }
                return Body::Placeholder { message: w.no_data.into(), code: "reports.no_data".into() };
            }
            let donut = panel.options.get("pieType").and_then(Value::as_str) == Some("donut");
            Body::Pie { slices, donut }
        }
        "stat" | "gauge" | "bargauge" => {
            // Reduced while gathering already: each field holds the one value.
            let reducer = if results.reduced {
                "first"
            } else {
                panel.options.get("reducer").and_then(Value::as_str).unwrap_or("last")
            };
            let mut stats = Vec::new();
            for f in &results.frames {
                for field in f.frame.fields().iter().filter(|x| is_numeric(x.field_type)) {
                    stats.push(Stat {
                        name: series_name(&f.name, field, frames),
                        value: reduce_field(&f.frame, field, reducer),
                        style: config.for_field(field, None).style,
                    });
                }
            }
            if stats.is_empty() {
                return table(results, &config, None);
            }
            stats.truncate(12);
            Body::Stats(stats)
        }
        "table" => table(results, &config, None),
        _ => table(results, &config, Some(w.not_drawn)),
    }
}

/// The field a bar panel's result names its categories with: its first text field, else its
/// time field (`time_field`); none means the row numbers.
fn bar_label(frame: &Frame) -> Option<&crate::shapes::Field> {
    frame.fields().iter().find(|x| x.field_type == FieldType::String).or_else(|| time_field(frame))
}

/// The categories of a bar panel's results, as the UI's `barData` makes them.
pub struct BarCategories {
    /// Per category drawn (at most the `max` asked for), the result and row it was made from.
    pub origins: Vec<(usize, usize)>,
    /// Per result, the category of each of its rows (None for a row beyond `max`); None for a
    /// result without values, which takes no part.
    pub slots: Vec<Option<Vec<Option<usize>>>>,
    /// The categories of all results, those beyond `max` included.
    pub total: usize,
}

/// Every result with values takes part: results with the same category names share them, so
/// query A's "Nord" and query B's "Nord" stand in one group (a name a result has twice is matched
/// in order), and names only a later result has come after the others.
pub fn bar_categories(frames: &[NamedFrame], max: usize) -> BarCategories {
    let mut origins = Vec::new();
    let mut slots = Vec::with_capacity(frames.len());
    let mut known: HashMap<(String, usize, Option<usize>), Option<usize>> = HashMap::new();
    for (index, f) in frames.iter().enumerate() {
        if !f.frame.fields().iter().any(|x| is_numeric(x.field_type)) {
            slots.push(None);
            continue;
        }
        let label = bar_label(&f.frame);
        let mut seen: HashMap<String, usize> = HashMap::new();
        let mut rows = Vec::with_capacity(f.frame.rows());
        for row in 0..f.frame.rows() {
            let name = match label.and_then(|l| l.values.get(row)) {
                Some(Value::String(s)) => s.clone(),
                Some(other) => other.to_string(),
                None => (row + 1).to_string(),
            };
            let nth = seen.entry(name.clone()).or_insert(0);
            // A value that was not read is not taken for the one another result has.
            let own = Unread::parse(&name).is_some().then_some(index);
            let key = (name, *nth, own);
            *nth += 1;
            let slot = *known.entry(key).or_insert_with(|| {
                (origins.len() < max).then(|| {
                    origins.push((index, row));
                    origins.len() - 1
                })
            });
            rows.push(slot);
        }
        slots.push(Some(rows));
    }
    BarCategories { origins, slots, total: known.len() }
}

/// Names of several results' series: a name that repeats is told apart by its result's
/// reference id ("value (B)"), or its place among them when the ids repeat (`distinctSeriesNames`).
/// Names a display name fixed stay as they are.
fn distinct_names(names: &mut [String], fixed: &[bool], refs: &[&str]) {
    let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, name) in names.iter().enumerate() {
        if !fixed[i] {
            groups.entry(name.clone()).or_default().push(i);
        }
    }
    for (name, members) in groups {
        if members.len() < 2 {
            continue;
        }
        let ids: std::collections::BTreeSet<&str> = members.iter().map(|i| refs[*i]).collect();
        let by_ref = ids.len() == members.len();
        for (n, i) in members.iter().enumerate() {
            names[*i] = if by_ref { format!("{name} ({})", refs[*i]) } else { format!("{name} ({})", n + 1) };
        }
    }
}

/// The bars of every result, as the UI draws them (`barData`): each value field of each result is
/// one series with a bar per category.
fn bar_data(
    panel: &PanelOut,
    results: &Results,
    config: &look::FieldConfig,
    zone: Tz,
    lang: ReportLanguage,
) -> Option<BarData> {
    let cats = bar_categories(&results.frames, MAX_BARS);
    let mut names = Vec::new();
    let mut fixed = Vec::new();
    let mut refs = Vec::new();
    let mut options = Vec::new();
    let mut values = Vec::new();
    for (f, slots) in results.frames.iter().zip(&cats.slots) {
        let Some(slots) = slots else { continue };
        for field in f.frame.fields().iter().filter(|x| is_numeric(x.field_type)) {
            let o = config.for_field(field, None);
            let mut row_values = vec![None; cats.origins.len()];
            for (row, slot) in slots.iter().enumerate() {
                if let Some(slot) = slot {
                    row_values[*slot] = field.values.get(row).and_then(number_at);
                }
            }
            fixed.push(o.display_name.is_some());
            names.push(o.display_name.clone().unwrap_or_else(|| series_name("", field, 1)));
            refs.push(f.name.as_str());
            options.push(o);
            values.push(row_values);
        }
    }
    if names.is_empty() {
        return None;
    }
    if cats.slots.iter().flatten().count() > 1 {
        distinct_names(&mut names, &fixed, &refs);
    }
    // One series without a colour of its own is drawn in the monochrome look; several keep the
    // palette.
    let count = names.len();
    let series: Vec<BarSeries> = names
        .into_iter()
        .zip(values)
        .zip(&options)
        .enumerate()
        .map(|(i, ((name, values), o))| BarSeries {
            name,
            values,
            color: o.series_color(i, count, count == 1),
            style: o.style.clone(),
        })
        .collect();
    // Every series counts for the stacks (a share to 100 % is of all of them); the first
    // `MAX_SERIES` are drawn and the rest are named in a note.
    let more_series = count.saturating_sub(MAX_SERIES);
    let categories = cats
        .origins
        .iter()
        .map(|(f, row)| {
            let frame = &results.frames[*f].frame;
            match bar_label(frame).and_then(|l| l.values.get(*row).map(|v| (l, v))) {
                Some((l, v)) => cell(v, l.field_type, zone, lang),
                None => (row + 1).to_string(),
            }
        })
        .collect::<Vec<_>>();
    let total = results.totals.get(BAR_CATEGORIES).copied().unwrap_or(cats.total);
    let stacking = match panel.options.get("stacking").and_then(Value::as_str) {
        Some("normal") => Stacking::Normal,
        Some("percent") => Stacking::Percent,
        _ => Stacking::None,
    };
    Some(BarData {
        more: total.saturating_sub(categories.len()),
        categories,
        series,
        more_series,
        stacking,
        show_values: panel.options.get("showValues").and_then(Value::as_bool) == Some(true),
    })
}

/// A pie's result of categories: a text field, several rows and a value field; it gives one slice
/// per row. Every other result gives one slice per value field, reduced.
pub fn pie_by_rows(frame: &Frame) -> bool {
    frame.rows() > 1
        && frame.fields().iter().any(|x| x.field_type == FieldType::String)
        && frame.fields().iter().any(|x| is_numeric(x.field_type))
}

/// The slices of every result, as the UI's `pieSlices` makes them: negative and missing values
/// have no share of a whole and are left out; beyond `MAX_SLICES` the smallest are summed.
fn pie_slices(panel: &PanelOut, results: &Results, config: &look::FieldConfig, zone: Tz, w: &Words) -> Vec<Slice> {
    // Each slice: name, value, its options, and the colour its value's mapping or threshold step
    // gives it, which wins over the options' colours (`pieSlices`).
    let mut slices: Vec<(String, f64, look::Options, Option<Rgb>)> = Vec::new();
    let mut refs: Vec<&str> = Vec::new();
    for f in results.frames.iter().filter(|f| pie_by_rows(&f.frame)) {
        let fields = f.frame.fields();
        let (Some(label), Some(field)) = (
            fields.iter().find(|x| x.field_type == FieldType::String),
            fields.iter().find(|x| is_numeric(x.field_type)),
        ) else {
            continue;
        };
        for (raw, cell_value) in label.values.iter().zip(&field.values) {
            let Some(value) = number_at(cell_value).filter(|v| *v > 0.0) else { continue };
            let name = cell(raw, label.field_type, zone, w.language);
            // An override for the field colours all its slices, one for a name that slice.
            let o = config.for_field(field, Some(&name));
            let shown = o.value_color(cell_value, (0.0, 100.0));
            slices.push((name, value, o, shown));
            refs.push(f.name.as_str());
        }
    }
    // The same name from several results is told apart by the result ("Nord (A)").
    let mut from: BTreeMap<&str, std::collections::BTreeSet<&str>> = BTreeMap::new();
    for (i, (name, ..)) in slices.iter().enumerate() {
        from.entry(name.as_str()).or_default().insert(refs[i]);
    }
    let repeated: std::collections::BTreeSet<String> =
        from.into_iter().filter(|(_, r)| r.len() > 1).map(|(n, _)| n.to_string()).collect();
    for (i, slice) in slices.iter_mut().enumerate() {
        if repeated.contains(&slice.0) {
            slice.0 = format!("{} ({})", slice.0, refs[i]);
        }
    }
    let reducer =
        if results.reduced { "first" } else { panel.options.get("reducer").and_then(Value::as_str).unwrap_or("last") };
    for f in results.frames.iter().filter(|f| !pie_by_rows(&f.frame)) {
        for field in f.frame.fields().iter().filter(|x| is_numeric(x.field_type)) {
            let values = values_by_time(&f.frame, field);
            let Some(value) = reduce(&values, reducer).filter(|v| *v > 0.0) else { continue };
            let o = config.for_field(field, None);
            let name = o.display_name.clone().unwrap_or_else(|| series_name("", field, 1));
            // The field's range as a reduced value is shown against (`defaultRange`).
            let (lo, hi) = values.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), v| (a.min(*v), b.max(*v)));
            let range = (lo.min(0.0), if hi > 0.0 { hi } else { 1.0 });
            let shown = o.value_color(&Value::from(value), range);
            slices.push((name, value, o, shown));
        }
    }
    let mut other = None;
    if slices.len() > MAX_SLICES {
        slices.sort_by(|a, b| b.1.total_cmp(&a.1));
        let rest: f64 = slices[MAX_SLICES - 1..].iter().map(|s| s.1).sum();
        let style = slices[MAX_SLICES - 1].2.style.clone();
        slices.truncate(MAX_SLICES - 1);
        other = Some(Slice { name: w.other_slice.to_string(), value: rest, color: look::NEUTRAL, style });
    }
    let count = slices.len() + usize::from(other.is_some());
    slices
        .into_iter()
        .enumerate()
        .map(|(i, (name, value, o, shown))| Slice {
            name,
            value,
            color: shown.unwrap_or_else(|| o.series_color(i, count, false)),
            style: o.style,
        })
        .chain(other)
        .collect()
}

/// Every table result as a table (at most `MAX_TABLES`), each with its rows before any cut.
fn table<'g>(results: &'g Results, config: &look::FieldConfig, note: Option<&'static str>) -> Body<'g> {
    let tables = results
        .frames
        .iter()
        .take(MAX_TABLES)
        .map(|f| TablePart {
            name: &f.name,
            frame: &f.frame,
            styles: f.frame.fields().iter().map(|field| config.for_field(field, None).style).collect(),
            total: results.totals.get(&f.name).copied().unwrap_or(f.frame.rows()),
        })
        .collect();
    Body::Table { tables, more: results.frames.len().saturating_sub(MAX_TABLES), note }
}

/// Rows each table of a card shows: all of one, fewer when several share the card.
fn table_rows(tables: usize) -> usize {
    if tables <= 1 { MAX_TABLE_ROWS } else { (MAX_TABLE_ROWS / tables).max(5) }
}

/// The height of one table of a card: its name when there are several, its header and rows, and
/// the line under it.
fn table_height(part: &TablePart<'_>, tables: usize) -> f32 {
    let rows = part.frame.rows().min(table_rows(tables));
    let cut = part.total > rows;
    let head = if tables > 1 { 16.0 } else { 0.0 };
    head + ROW_H * (rows as f32 + 1.0) + note_h(usize::from(cut))
}

/// The values of a field in the order a reducer takes them: by time where the frame has a time
/// field, as the UI's `lastValue` and the alert rules do (a query may answer with its newest row
/// first), else by row. Rows without a time come before all others, rows of one time keep their
/// order. Each with its value as it was read.
fn rows_by_time<'f>(frame: &Frame, field: &'f crate::shapes::Field) -> Vec<(&'f Value, f64)> {
    let times = time_field(frame);
    let at = |row: usize| times.and_then(|t| t.values.get(row)?.as_f64()).unwrap_or(f64::NEG_INFINITY);
    let mut rows: Vec<(f64, &Value, f64)> =
        field.values.iter().enumerate().filter_map(|(row, v)| Some((at(row), v, number_at(v)?))).collect();
    rows.sort_by(|a, b| a.0.total_cmp(&b.0));
    rows.into_iter().map(|(_, raw, value)| (raw, value)).collect()
}

fn values_by_time(frame: &Frame, field: &crate::shapes::Field) -> Vec<f64> {
    rows_by_time(frame, field).into_iter().map(|(_, value)| value).collect()
}

/// A field as one value with its type, as the UI's `reduceField` gives it: a value that is one of
/// the field's stays as it was read, and a sum of int64 is exact, so 9007199254740993 is not shown
/// rounded. Everything else is a plain number.
pub fn reduce_field(frame: &Frame, field: &crate::shapes::Field, reducer: &str) -> Option<(Value, FieldType)> {
    let rows = rows_by_time(frame, field);
    let own = |raw: &Value| Some((raw.clone(), field.field_type));
    match reducer {
        "first" => return own(rows.first()?.0),
        "mean" | "avg" | "count" => {}
        "min" | "max" | "sum" | "total" if field.field_type == FieldType::Int64 => {
            let whole = |raw: &Value| raw.as_str().map_or_else(|| raw.to_string(), str::to_string).parse::<i128>().ok();
            if let Some(all) = rows.iter().map(|(raw, _)| whole(raw)).collect::<Option<Vec<i128>>>() {
                let value = match reducer {
                    "min" => all.into_iter().min()?,
                    "max" => all.into_iter().max()?,
                    _ => all.into_iter().sum(),
                };
                return Some((Value::String(value.to_string()), FieldType::Int64));
            }
        }
        // Of equal ones the first, as in the UI.
        "min" if field.field_type == FieldType::Decimal => {
            return own(rows.iter().reduce(|a, b| if b.1 < a.1 { b } else { a })?.0);
        }
        "max" if field.field_type == FieldType::Decimal => {
            return own(rows.iter().reduce(|a, b| if b.1 > a.1 { b } else { a })?.0);
        }
        "min" | "max" | "sum" | "total" => {}
        _ => return own(rows.last()?.0),
    }
    let values: Vec<f64> = rows.iter().map(|(_, value)| *value).collect();
    reduce(&values, reducer).map(|v| (Value::from(v), FieldType::Number))
}

fn reduce(values: &[f64], reducer: &str) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    Some(match reducer {
        "first" => values[0],
        "min" => values.iter().copied().fold(f64::INFINITY, f64::min),
        "max" => values.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        "mean" | "avg" => values.iter().sum::<f64>() / values.len() as f64,
        "sum" | "total" => values.iter().sum(),
        "count" => values.len() as f64,
        _ => values[values.len() - 1],
    })
}

// ---------------------------------------------------------------------------------------------
// Documents in their own key order

enum Doc {
    Null,
    Bool(bool),
    Number(String),
    Text(String),
    List(Vec<Doc>),
    Map(Vec<(String, Doc)>),
}

impl<'de> Deserialize<'de> for Doc {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = Doc;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("JSON")
            }
            fn visit_unit<E>(self) -> Result<Doc, E> {
                Ok(Doc::Null)
            }
            fn visit_none<E>(self) -> Result<Doc, E> {
                Ok(Doc::Null)
            }
            fn visit_bool<E>(self, v: bool) -> Result<Doc, E> {
                Ok(Doc::Bool(v))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Doc, E> {
                Ok(Doc::Number(v.to_string()))
            }
            fn visit_u64<E>(self, v: u64) -> Result<Doc, E> {
                Ok(Doc::Number(v.to_string()))
            }
            fn visit_f64<E>(self, v: f64) -> Result<Doc, E> {
                Ok(Doc::Number(v.to_string()))
            }
            fn visit_str<E>(self, v: &str) -> Result<Doc, E> {
                Ok(Doc::Text(v.to_string()))
            }
            fn visit_string<E>(self, v: String) -> Result<Doc, E> {
                Ok(Doc::Text(v))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Doc, A::Error> {
                let mut out = Vec::new();
                while let Some(item) = seq.next_element()? {
                    out.push(item);
                }
                Ok(Doc::List(out))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Doc, A::Error> {
                let mut out = Vec::new();
                while let Some((k, v)) = map.next_entry::<String, Doc>()? {
                    out.push((k, v));
                }
                Ok(Doc::Map(out))
            }
        }
        d.deserialize_any(V)
    }
}

impl Doc {
    /// A value typed by its database (`{"$type": "objectId", "value": "..."}`) as one line.
    fn typed(&self) -> Option<String> {
        let Doc::Map(entries) = self else { return None };
        if entries.len() != 2 {
            return None;
        }
        let ty = entries.iter().find(|(k, _)| k == "$type")?;
        let value = entries.iter().find(|(k, _)| k == "value")?;
        match (&ty.1, &value.1) {
            (Doc::Text(t), Doc::Text(v)) => Some(format!("{v} ({t})")),
            (Doc::Text(t), Doc::Null) => Some(format!("– ({t})")),
            _ => None,
        }
    }

    fn scalar(&self) -> Option<String> {
        match self {
            Doc::Null => Some("null".into()),
            Doc::Bool(b) => Some(b.to_string()),
            Doc::Number(n) => Some(n.clone()),
            Doc::Text(t) => Some(format!("\"{t}\"")),
            _ => self.typed(),
        }
    }

    fn lines(&self, depth: usize, key: String, out: &mut Vec<(usize, String, String)>, budget: usize) {
        if out.len() >= budget {
            return;
        }
        if let Some(text) = self.scalar() {
            out.push((depth, key, text));
            return;
        }
        match self {
            Doc::List(items) => {
                out.push((depth, key, format!("[{}]", items.len())));
                for (i, item) in items.iter().take(5).enumerate() {
                    item.lines(depth + 1, format!("[{i}]"), out, budget);
                }
                if items.len() > 5 && out.len() < budget {
                    out.push((depth + 1, "…".into(), String::new()));
                }
            }
            Doc::Map(entries) => {
                out.push((depth, key, format!("{{{}}}", entries.len())));
                for (k, v) in entries {
                    v.lines(depth + 1, k.clone(), out, budget);
                }
            }
            _ => {}
        }
    }
}

fn document_lines(set: &DocumentSet, total: usize, w: &Words) -> (Vec<(usize, String, String)>, usize) {
    let mut lines = Vec::new();
    let mut shown = 0;
    for (i, doc) in set.documents.iter().take(MAX_DOCUMENTS).enumerate() {
        if lines.len() >= MAX_DOCUMENT_LINES {
            break;
        }
        let parsed: Doc = serde_json::from_str(doc.get()).unwrap_or(Doc::Null);
        lines.push((0, format!("{} {}", w.document, i + 1), String::new()));
        match parsed {
            Doc::Map(entries) => {
                for (k, v) in entries {
                    v.lines(1, k, &mut lines, MAX_DOCUMENT_LINES);
                }
            }
            other => other.lines(1, String::new(), &mut lines, MAX_DOCUMENT_LINES),
        }
        shown += 1;
    }
    let cut = lines.len() >= MAX_DOCUMENT_LINES;
    lines.truncate(MAX_DOCUMENT_LINES);
    let more = total.max(set.documents.len()) - shown + usize::from(cut && shown > 0);
    (lines, more)
}

// ---------------------------------------------------------------------------------------------
// Layout

/// The height a body takes at width `w`.
fn body_height(body: &Body<'_>, fonts: &Fonts, w: f32) -> f32 {
    match body {
        Body::Lines { series, more } => {
            170.0 + legend_height(fonts, series.iter().map(|s| s.name.as_str()), w) + note_h(*more)
        }
        Body::Bars(b) => 190.0 + legend_height(fonts, b.drawn().iter().map(|s| s.name.as_str()), w) + bar_notes_h(b),
        Body::Pie { slices, .. } => pie_height(slices.len()),
        Body::Stats(stats) => 58.0 * stats.len().div_ceil(4) as f32,
        // Placed by their lines (`place_lines`), over several pages when they are long.
        Body::Text(_) | Body::Documents { .. } | Body::Trace { .. } => LINE_H,
        Body::Table { tables, more, note } => {
            tables.iter().map(|t| table_height(t, tables.len())).sum::<f32>()
                + note_h(*more)
                + if note.is_some() { 18.0 } else { 0.0 }
        }
        Body::Graph { groups: Some(_), .. } => 250.0 + 16.0,
        Body::Graph { graph, nodes, edges, .. } => {
            let cut = nodes.saturating_sub(graph.nodes.len().min(MAX_GRAPH_NODES))
                + edges.saturating_sub(graph.edges.len().min(MAX_GRAPH_EDGES));
            250.0 + note_h(cut) + 16.0
        }
        Body::Placeholder { .. } => 40.0,
    }
}

/// What is said under a panel's drawing about values that are not raw or exact.
fn value_notes<'p>(panel: &'p PanelOut, body: &Body<'_>) -> &'p [&'static str] {
    match (&panel.content, body) {
        // Nothing is drawn that the note could be about.
        (_, Body::Placeholder { .. }) => &[],
        (Content::Results(r), _) => &r.value_notes,
        _ => &[],
    }
}

/// The height of those notes.
fn value_notes_h(panel: &PanelOut, body: &Body<'_>) -> f32 {
    LINE_H * value_notes(panel, body).len() as f32
}

fn note_h(more: usize) -> f32 {
    if more > 0 { 16.0 } else { 0.0 }
}

/// The notes under bars: categories and series not shown, and room for the values left out.
fn bar_notes_h(b: &BarData) -> f32 {
    note_h(b.more) + note_h(b.more_series) + note_h(usize::from(b.show_values))
}

/// A pie and its legend beside it, a line per slice.
fn pie_height(slices: usize) -> f32 {
    PIE_SIZE.max(14.0 * slices as f32 + 8.0)
}

fn legend_height<'a>(fonts: &Fonts, names: impl Iterator<Item = &'a str>, w: f32) -> f32 {
    let mut rows = 1;
    let mut x = 0.0;
    for name in names {
        let item = 16.0 + fonts.width(&fonts.fit(name, 200.0, 8.0, Weight::Regular), 8.0, Weight::Regular) + 12.0;
        if x > 0.0 && x + item > w {
            rows += 1;
            x = 0.0;
        }
        x += item;
    }
    14.0 * rows as f32 + 4.0
}

/// One page's cards: the card and its top.
struct Placed {
    card: usize,
    y: f32,
    h: f32,
    /// The lines of its body this card shows (`Lines`); empty for a body placed as a whole.
    lines: Range<usize>,
}

/// The heights a page has for cards, from the top.
struct Room {
    top: f32,
    bottom: f32,
}

/// A body that is a list of lines, so that a card may hold a part of it.
trait Lines {
    fn len(&self) -> usize;
    /// The height of a card's body that shows the lines of `range`.
    fn height(&self, range: Range<usize>) -> f32;
    /// Where a card with `room` for lines has to end when it begins at `start`; after `start`,
    /// so that every card shows something.
    fn split(&self, start: usize, room: f32) -> usize;
}

impl Lines for TextLayout {
    fn len(&self) -> usize {
        self.len()
    }

    fn height(&self, range: Range<usize>) -> f32 {
        self.height(range)
    }

    fn split(&self, start: usize, room: f32) -> usize {
        self.split(start, room)
    }
}

/// The rows of a table, a document tree or a waterfall: all of one height, under a head that
/// every part repeats and over the note about what is left out, which only the last one has.
struct Rows {
    head: f32,
    row: f32,
    count: usize,
    note: f32,
}

impl Rows {
    /// The rows of `body`, when it is one list of them. Several tables share one card.
    fn of(body: &Body<'_>) -> Option<Rows> {
        match body {
            Body::Table { tables, more, note } if tables.len() == 1 => {
                let count = tables[0].frame.rows().min(table_rows(1));
                Some(Rows {
                    head: ROW_H + if note.is_some() { 18.0 } else { 0.0 },
                    row: ROW_H,
                    count,
                    note: note_h(usize::from(tables[0].total > count)) + note_h(*more),
                })
            }
            Body::Documents { lines, more } => {
                Some(Rows { head: 0.0, row: LINE_H, count: lines.len(), note: note_h(*more) })
            }
            Body::Trace { rows, more, .. } => {
                Some(Rows { head: 14.0, row: ROW_H, count: rows.len(), note: note_h(*more) })
            }
            _ => None,
        }
    }
}

impl Lines for Rows {
    fn len(&self) -> usize {
        self.count
    }

    fn height(&self, range: Range<usize>) -> f32 {
        let note = if range.end >= self.count { self.note } else { 0.0 };
        self.head + self.row * range.len() as f32 + note
    }

    fn split(&self, start: usize, room: f32) -> usize {
        let fit = ((room - self.head + 0.01) / self.row).floor().max(1.0) as usize;
        let end = (start + fit).min(self.count);
        // The last rows and the note under them stay together.
        if end == self.count && end > start + 1 && self.height(start..end) > room + 0.01 { end - 1 } else { end }
    }
}

/// Places `card`, whose body is `text`, at `y`, on the last page or a new one: whole where a page
/// holds it, otherwise in parts, each a card of its own. Every part has room for the notes on
/// the panel's values, `notes_h` high. Returns where the next card may start.
fn place_lines(
    pages: &mut Vec<Vec<Placed>>,
    card: usize,
    text: &dyn Lines,
    notes_h: f32,
    mut y: f32,
    room: &Room,
) -> f32 {
    let frame = CARD_HEAD + 2.0 * CARD_PAD + notes_h;
    let height = |lines: Range<usize>| text.height(lines).max(LINE_H) + frame;
    let whole = height(0..text.len());
    let mut start = 0;
    loop {
        let page = pages.last_mut().expect("one page at least");
        let left = room.bottom - y;
        // Behind another card a body that fits on a page of its own goes there whole, and a long
        // one does not start in the last few lines of a page.
        let fits = whole <= left;
        let better_below = whole <= room.bottom - room.top || left < frame + 5.0 * LINE_H;
        if start == 0 && !fits && !page.is_empty() && better_below {
            pages.push(Vec::new());
            y = room.top;
            continue;
        }
        let end = text.split(start, left - frame);
        let h = height(start..end);
        page.push(Placed { card, y, h, lines: start..end });
        if end >= text.len() {
            return y + h + GAP;
        }
        start = end;
        pages.push(Vec::new());
        y = room.top;
    }
}

// ---------------------------------------------------------------------------------------------
// The document

/// What the cover says besides the panels.
pub struct Cover<'a> {
    pub title: &'a str,
    pub generated_at: i64,
}

/// A variable's value as the cover and text panels write it.
fn variable_text(value: &Value, w: &Words) -> String {
    match value {
        v if crate::dashboards::variables::is_all(v) => w.all.to_string(),
        Value::String(s) => s.clone(),
        Value::Array(items) => {
            let parts: Vec<String> =
                items.iter().map(|i| i.as_str().map_or_else(|| i.to_string(), str::to_string)).collect();
            parts.join(", ")
        }
        other => other.to_string(),
    }
}

/// The PDF file of `g`, within [`RENDER_DEADLINE`].
pub fn render(g: &Gathered, cover: &Cover<'_>, lang: ReportLanguage) -> Result<Rendered, String> {
    render_until(g, cover, lang, std::time::Instant::now() + RENDER_DEADLINE)
}

/// The PDF file of `g`, or an error once `deadline` passed (looked at for every card).
pub fn render_until(
    g: &Gathered,
    cover: &Cover<'_>,
    lang: ReportLanguage,
    deadline: std::time::Instant,
) -> Result<Rendered, String> {
    let late = || {
        (std::time::Instant::now() > deadline)
            .then(|| format!("rendering took longer than {} seconds", RENDER_DEADLINE.as_secs()))
    };
    let fonts = Fonts::load()?;
    let w = words(lang);
    let content_w = PAGE_W - 2.0 * MARGIN;
    let body_w = content_w - 2.0 * CARD_PAD;
    let bodies: Vec<Body<'_>> = g.panels.iter().map(|p| body(p, g.zone, w)).collect();
    let named = g.constants.iter().chain(&g.variables).map(|(name, v)| (name.clone(), variable_text(v, w)));
    let fill = TextFill::new(named.collect());
    let mut texts: Vec<Option<TextLayout>> = Vec::with_capacity(bodies.len());
    for (panel, b) in g.panels.iter().zip(&bodies) {
        if let Some(e) = late() {
            return Err(e);
        }
        texts.push(match b {
            Body::Text(source) => {
                let plain = panel.options.get("mode").and_then(Value::as_str) == Some("plain");
                Some(TextLayout::new(&fonts, source, plain, &fill, body_w, w))
            }
            _ => None,
        });
    }
    // The cover's lines.
    let mut cover_lines: Vec<(Weight, f32, Rgb, String)> =
        vec![(Weight::Semibold, 18.0, TEXT, cover.title.to_string())];
    cover_lines.push((Weight::Regular, 9.5, MUTED, format!("{}: {}", w.dashboard, g.dashboard_title)));
    cover_lines.push((
        Weight::Regular,
        9.5,
        MUTED,
        format!(
            "{}: {} – {} ({})",
            w.range,
            moment(g.range.from, g.zone, lang),
            moment(g.range.to, g.zone, lang),
            g.zone.name()
        ),
    ));
    // A text box nobody filled in says nothing on the cover.
    let shown = || g.variables.iter().filter(|(_, v)| v.as_str() != Some(""));
    if shown().next().is_some() {
        let values: Vec<String> = shown().map(|(name, v)| format!("{name} = {}", variable_text(v, w))).collect();
        for (i, line) in
            fonts.wrap(&values.join(" · "), content_w, 9.5, Weight::Regular).into_iter().take(3).enumerate()
        {
            let text = if i == 0 { format!("{}: {line}", w.variables) } else { line };
            cover_lines.push((Weight::Regular, 9.5, MUTED, text));
        }
    }
    cover_lines.push((
        Weight::Regular,
        9.5,
        MUTED,
        format!("{}: {}", w.generated, moment(cover.generated_at, g.zone, lang)),
    ));
    let cover_h = 26.0 + 14.0 * (cover_lines.len() - 1) as f32 + 8.0;

    // Pages: the cover on the first, then the cards, each whole on one page but for those made of
    // lines, which go on over the next pages where one does not hold them.
    let top = MARGIN;
    let bottom = PAGE_H - MARGIN - FOOTER;
    let max_card = bottom - top;
    let mut pages: Vec<Vec<Placed>> = vec![Vec::new()];
    let mut y = top + cover_h + GAP;
    for (i, b) in bodies.iter().enumerate() {
        if let Some(e) = late() {
            return Err(e);
        }
        let notes_h = value_notes_h(&g.panels[i], b);
        let rows = Rows::of(b);
        let lines = texts[i].as_ref().map(|t| t as &dyn Lines).or(rows.as_ref().map(|r| r as &dyn Lines));
        if let Some(lines) = lines {
            y = place_lines(&mut pages, i, lines, notes_h, y, &Room { top, bottom });
            continue;
        }
        let h = (body_height(b, &fonts, body_w) + notes_h + CARD_HEAD + 2.0 * CARD_PAD).min(max_card);
        // Also when the cover alone leaves too little room: no card reaches into the footer.
        if y + h > bottom && y > top {
            pages.push(Vec::new());
            y = top;
        }
        pages.last_mut().expect("one page at least").push(Placed { card: i, y, h, lines: 0..0 });
        y += h + GAP;
    }
    let total = pages.len();
    let at = At { zone: g.zone, lang, now: cover.generated_at };

    let mut document = Document::new();
    document.set_metadata(
        krilla::metadata::Metadata::new()
            .title(cover.title.to_string())
            .language(lang.as_str().to_string())
            .creator("Kalzit".to_string()),
    );
    for (n, placed) in pages.iter().enumerate() {
        let settings = PageSettings::from_wh(PAGE_W, PAGE_H).ok_or("the page size is not valid")?;
        let mut page = document.start_page_with(settings);
        {
            let mut surface = page.surface();
            let mut pen = Pen { s: &mut surface, fonts: &fonts };
            pen.rect(0.0, 0.0, PAGE_W, PAGE_H, BG);
            if n == 0 {
                let mut cy = top + 18.0;
                for (i, (weight, size, color, text)) in cover_lines.iter().enumerate() {
                    let fitted = fonts.fit(text, content_w, *size, *weight);
                    pen.text(MARGIN, cy, *size, *weight, *color, &fitted);
                    cy += if i == 0 { 22.0 } else { 14.0 };
                }
            }
            for p in placed {
                if let Some(e) = late() {
                    return Err(e);
                }
                let text = texts[p.card].as_ref();
                let (panel, body) = (&g.panels[p.card], &bodies[p.card]);
                draw_card(&mut pen, panel, body, text, p.lines.clone(), MARGIN, p.y, content_w, p.h, at, w);
            }
            let footer = format!("Kalzit · {} · {} {} {} {}", cover.title, w.page, n + 1, w.of, total);
            let footer = fonts.fit(&footer, content_w, 8.0, Weight::Regular);
            pen.text(MARGIN, PAGE_H - MARGIN + 6.0, 8.0, Weight::Regular, MUTED, &footer);
            surface.finish();
        }
        page.finish();
    }
    let bytes = document.finish().map_err(|e| format!("the PDF file could not be written: {e:?}"))?;
    Ok(Rendered { bytes, pages: total })
}

#[expect(clippy::too_many_arguments, reason = "a card's place and what it needs to draw")]
fn draw_card(
    pen: &mut Pen<'_, '_>,
    panel: &PanelOut,
    body: &Body<'_>,
    text: Option<&TextLayout>,
    lines: Range<usize>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    at: At,
    words: &Words,
) {
    let lang = at.lang;
    pen.fill_path(rect_path(x, y, w, h, 6.0), SURFACE);
    pen.stroke_path(rect_path(x, y, w, h, 6.0), BORDER, 0.75, false);
    let title = if panel.title.trim().is_empty() { panel.kind.clone() } else { panel.title.clone() };
    // A card that goes on from the page before says so, also behind a title that is cut.
    let continued = if lines.start > 0 { format!(" ({})", words.continued) } else { String::new() };
    let suffix_w = pen.fonts.width(&continued, 11.0, Weight::Semibold);
    let fitted = pen.fonts.fit(&title, w - 2.0 * CARD_PAD - suffix_w, 11.0, Weight::Semibold);
    pen.text(x + CARD_PAD, y + CARD_PAD + 10.0, 11.0, Weight::Semibold, TEXT, &(fitted + &continued));
    let bx = x + CARD_PAD;
    let by = y + CARD_PAD + CARD_HEAD;
    let bw = w - 2.0 * CARD_PAD;
    let notes_h = value_notes_h(panel, body);
    let bh = h - CARD_HEAD - 2.0 * CARD_PAD - notes_h;
    for (i, code) in value_notes(panel, body).iter().enumerate() {
        let text = super::value_notes::text(code, lang).unwrap_or(code);
        let fitted = pen.fonts.fit(text, bw, 8.0, Weight::Regular);
        let line = y + h - CARD_PAD - notes_h + LINE_H * (i + 1) as f32 - 3.0;
        pen.text(bx, line, 8.0, Weight::Regular, MUTED, &fitted);
    }
    // Said at the card's foot: the panel ran on a picked source without the dashboard's filters.
    if matches!(&panel.content, Content::Results(r) if r.filters_not_applied) {
        let fitted = pen.fonts.fit(words.filters_not_applied, bw, 7.5, Weight::Regular);
        pen.text(bx, y + h - 4.0, 7.5, Weight::Regular, MUTED, &fitted);
    }
    match body {
        Body::Lines { series, more } => draw_lines(pen, series, *more, bx, by, bw, bh, at, words),
        Body::Bars(b) => draw_bars(pen, b, bx, by, bw, bh, at, words),
        Body::Pie { slices, donut } => draw_pie(pen, slices, *donut, bx, by, bw, at),
        Body::Stats(stats) => draw_stats(pen, stats, bx, by, bw, at),
        Body::Table { tables, more, note } => draw_tables(pen, tables, lines, *more, *note, bx, by, bw, bh, at, words),
        Body::Documents { lines: all, more } => {
            let more = if lines.end >= all.len() { *more } else { 0 };
            draw_documents(pen, &all[lines], more, bx, by, bw, words)
        }
        Body::Graph { graph, groups: Some(summary), .. } => {
            draw_groups(pen, graph, summary, bx, by, bw, bh, lang, words)
        }
        Body::Graph { graph, nodes, edges, groups: None } => {
            draw_graph(pen, graph, *nodes, *edges, bx, by, bw, bh, words)
        }
        Body::Trace { rows, from, to, more } => {
            let more = if lines.end >= rows.len() { *more } else { 0 };
            draw_trace(pen, &rows[lines], *from, *to, more, bx, by, bw, lang, words)
        }
        Body::Text(_) => {
            if let Some(layout) = text {
                layout.draw(pen, lines, bx, by);
            }
        }
        Body::Placeholder { message, code } => {
            pen.stroke_path(rect_path(bx, by, bw, 34.0, 4.0), BORDER, 0.75, true);
            let text = format!("{}: {message}", words.not_shown);
            let fitted = pen.fonts.fit(&text, bw - 16.0, 9.0, Weight::Regular);
            pen.text(bx + 8.0, by + 14.0, 9.0, Weight::Regular, TEXT, &fitted);
            pen.text(bx + 8.0, by + 27.0, 7.5, Weight::Regular, MUTED, code);
        }
    }
}

fn note(pen: &mut Pen<'_, '_>, x: f32, y: f32, more: usize, text: &str) {
    if more > 0 {
        pen.text(x, y, 8.0, Weight::Regular, MUTED, &format!("{more} {text}"));
    }
}

fn nice_step(span: f64, n: f64) -> f64 {
    let raw = (span / n).max(f64::MIN_POSITIVE);
    let mag = 10f64.powf(raw.log10().floor());
    let norm = raw / mag;
    let nice = if norm < 1.5 {
        1.0
    } else if norm < 3.0 {
        2.0
    } else if norm < 7.0 {
        5.0
    } else {
        10.0
    };
    nice * mag
}

/// A value axis over `lo..hi` with about five ticks: the rounded ends and the ticks.
fn value_axis(lo: f64, hi: f64) -> (f64, f64, Vec<f64>) {
    let size = lo.abs().max(hi.abs());
    // Values so close together that numbers hold no ticks between them (0.3 and 0.1 + 0.2) are
    // drawn as the one value they are, with room on both sides.
    let one = hi <= lo || nice_step(span(lo, hi), 4.0) <= size * f64::EPSILON * 8.0;
    let room = if !one {
        0.0
    } else if size == 0.0 {
        1.0
    } else {
        size * 0.1
    };
    // Next to the largest number there is no room left: the ends stop there.
    let (lo, hi) = ((lo - room).max(f64::MIN), (hi + room).min(f64::MAX));
    let step = nice_step(span(lo, hi), 4.0);
    let (first, last) = ((lo / step).floor(), (hi / step).ceil());
    // Counted, not added up: adding a step to a large number may leave it as it is.
    let ticks = (0..=(last - first).clamp(1.0, 19.0) as usize).map(|i| (first + i as f64) * step);
    ((first * step).max(f64::MIN), (last * step).min(f64::MAX), ticks.filter(|t| t.is_finite()).collect())
}

/// The distance of two numbers, at most the largest number.
fn span(lo: f64, hi: f64) -> f64 {
    (hi - lo).min(f64::MAX)
}

/// Where `v` stands between an axis' ends, 0 to 1.
fn share_of_axis(v: f64, lo: f64, hi: f64) -> f32 {
    // Halves, where the distance itself is too large for a number.
    let part = if (hi - lo).is_finite() { (v - lo) / (hi - lo) } else { (v / 2.0 - lo / 2.0) / (hi / 2.0 - lo / 2.0) };
    part.clamp(0.0, 1.0) as f32
}

/// The places a tick needs under an axis' `step`.
fn decimals_for(step: f64) -> usize {
    // The logarithm of 0.001 may come out a hair above three.
    if step >= 1.0 { 0 } else { ((-step.log10() - 1e-9).ceil() as usize).min(20) }
}

/// Time ticks over `from..to` at round local times.
fn time_ticks(from: i64, to: i64, zone: Tz) -> (Vec<i64>, &'static str) {
    const MIN: i64 = 60_000;
    const DAY: i64 = 1440 * MIN;
    let span = (to - from).max(1);
    let steps = [
        MIN,
        5 * MIN,
        15 * MIN,
        30 * MIN,
        60 * MIN,
        180 * MIN,
        360 * MIN,
        720 * MIN,
        DAY,
        2 * DAY,
        7 * DAY,
        14 * DAY,
        30 * DAY,
        91 * DAY,
        365 * DAY,
    ];
    // Labels that name a day or a month stand at most once in each, or two would read alike.
    let least = if span <= 2 * DAY {
        MIN
    } else if span <= 200 * DAY {
        DAY
    } else {
        91 * DAY
    };
    let step = steps.iter().copied().find(|s| *s >= least && span / s <= 6).unwrap_or(365 * DAY);
    let format = if span <= 2 * DAY {
        "%H:%M"
    } else if span <= 200 * DAY {
        "day"
    } else {
        "month"
    };
    let mut ticks = Vec::new();
    let Some(start) = local(from, zone) else { return (ticks, format) };
    if step < DAY {
        let minutes = i64::from(start.and_utc().timestamp() as i32 % 86_400 / 60).max(0);
        let step_min = step / MIN;
        let first_min = (minutes + step_min - 1) / step_min * step_min;
        let mut t = from - minutes * MIN + first_min * MIN - i64::from(start.and_utc().timestamp_subsec_millis());
        // Seconds of `from` within its minute.
        t -= i64::from(chrono::Timelike::second(&start)) * 1000;
        while t <= to && ticks.len() < 12 {
            if t >= from {
                ticks.push(t);
            }
            t += step;
        }
    } else {
        let days = step / DAY;
        let mut date = start.date();
        if NaiveDateTime::new(date, NaiveTime::MIN) < start {
            date = date.succ_opt().unwrap_or(date);
        }
        while ticks.len() < 12 {
            let Some(t) = super::schedule::instant(NaiveDateTime::new(date, NaiveTime::MIN), zone) else { break };
            if t > to {
                break;
            }
            ticks.push(t);
            let Some(next) = date.checked_add_signed(chrono::Duration::days(days)) else { break };
            date = next;
        }
    }
    (ticks, format)
}

fn tick_label(ms: i64, format: &str, zone: Tz, lang: ReportLanguage) -> String {
    let Some(t) = local(ms, zone) else { return String::new() };
    match (format, lang) {
        ("day", ReportLanguage::De) => t.format("%d.%m.").to_string(),
        ("day", ReportLanguage::En) => t.format("%b %-d").to_string(),
        ("month", ReportLanguage::De) => t.format("%m.%Y").to_string(),
        ("month", ReportLanguage::En) => t.format("%b %Y").to_string(),
        (f, _) => t.format(f).to_string(),
    }
}

fn draw_legend<'a>(
    pen: &mut Pen<'_, '_>,
    items: impl Iterator<Item = (&'a str, Rgb)>,
    x: f32,
    y: f32,
    w: f32,
    bars: bool,
) {
    let (mut lx, mut ly) = (x, y);
    for (name, color) in items {
        let name = pen.fonts.fit(name, 200.0, 8.0, Weight::Regular);
        let item = 16.0 + pen.fonts.width(&name, 8.0, Weight::Regular) + 12.0;
        if lx > x && lx + item > x + w {
            lx = x;
            ly += 14.0;
        }
        if bars {
            pen.rect(lx, ly - 6.0, 10.0, 7.0, color);
        } else {
            pen.line(lx, ly - 3.0, lx + 11.0, ly - 3.0, color, 2.0);
        }
        pen.text(lx + 15.0, ly, 8.0, Weight::Regular, MUTED, &name);
        lx += item;
    }
}

/// The points with no neighbour to draw a line to: a series of one row, or a value between two
/// gaps. They are drawn as points, as in the UI.
fn lone_points(points: &[(i64, Option<f64>)]) -> impl Iterator<Item = (i64, f64)> {
    let value = |i: Option<usize>| i.and_then(|i| points.get(i)).and_then(|p| p.1);
    points.iter().enumerate().filter_map(move |(i, (t, v))| {
        let alone = value(i.checked_sub(1)).is_none() && value(Some(i + 1)).is_none();
        v.filter(|_| alone).map(|v| (*t, v))
    })
}

#[expect(clippy::too_many_arguments, reason = "a chart's place and what it needs to draw")]
fn draw_lines(
    pen: &mut Pen<'_, '_>,
    series: &[Series],
    more: usize,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    at: At,
    words: &Words,
) {
    let legend_h = legend_height(pen.fonts, series.iter().map(|s| s.name.as_str()), w);
    let chart_h = (h - legend_h - note_h(more)).max(60.0);
    let values = series.iter().flat_map(|s| s.points.iter().filter_map(|p| p.1));
    let (lo, hi) = values.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), v| (a.min(v), b.max(v)));
    let times = series.iter().flat_map(|s| s.points.iter().map(|p| p.0));
    let (t0, t1) = times.fold((i64::MAX, i64::MIN), |(a, b), t| (a.min(t), b.max(t)));
    if !lo.is_finite() || t0 > t1 {
        pen.text(x, y + 12.0, 9.0, Weight::Regular, MUTED, words.no_data);
        return;
    }
    let (lo, hi, ticks) = value_axis(lo, hi);
    let labels = axis_labels(&ticks, units::shared_unit(series.iter().map(|s| &s.style)), at);
    let label_w = labels.iter().map(|t| pen.fonts.width(t, 7.5, Weight::Regular)).fold(0.0f32, f32::max) + 6.0;
    let (px, pw) = (x + label_w, w - label_w);
    let (py, ph) = (y, chart_h - 16.0);
    let sx = |t: i64| px + if t1 == t0 { pw / 2.0 } else { (t - t0) as f32 / (t1 - t0) as f32 * pw };
    let sy = |v: f64| py + ph - share_of_axis(v, lo, hi) * ph;
    for (t, label) in ticks.iter().zip(&labels) {
        let ty = sy(*t);
        pen.line(px, ty, px + pw, ty, GRID, 0.5);
        pen.text_right(px - 4.0, ty + 2.5, 7.5, Weight::Regular, MUTED, label);
    }
    let (tticks, format) = time_ticks(t0, t1, at.zone);
    for t in tticks {
        let tx = sx(t);
        pen.line(tx, py + ph, tx, py + ph + 3.0, BORDER, 0.5);
        pen.text_center(tx, py + ph + 12.0, 7.5, Weight::Regular, MUTED, &tick_label(t, format, at.zone, at.lang));
    }
    pen.line(px, py + ph, px + pw, py + ph, BORDER, 0.75);
    for s in series {
        let mut pb = PathBuilder::new();
        let mut open = false;
        let mut any = false;
        for (t, v) in &s.points {
            match v {
                Some(v) => {
                    if open {
                        pb.line_to(sx(*t), sy(*v));
                    } else {
                        pb.move_to(sx(*t), sy(*v));
                        open = true;
                    }
                    any = true;
                }
                None => open = false,
            }
        }
        if any {
            pen.stroke_path(pb.finish(), s.color, 1.5, false);
        }
        for (t, v) in lone_points(&s.points) {
            pen.fill_path(circle_path(sx(t), sy(v), 2.0), s.color);
        }
    }
    draw_legend(pen, series.iter().map(|s| (s.name.as_str(), s.color)), x, y + chart_h + 10.0, w, false);
    note(pen, x, y + chart_h + legend_h + 10.0, more, words.more_series);
}

/// Where each value's bar runs, per series and category (`barSegments`): side by side every bar
/// stands on zero; stacked, positive values pile up from zero and negative ones down from it, in
/// the series' order; to 100 % each value's share of its category's total (of the absolute
/// values). Missing values have no bar.
fn bar_segments(series: &[BarSeries], categories: usize, stacking: Stacking) -> Vec<Vec<Option<(f64, f64)>>> {
    let mut out: Vec<Vec<Option<(f64, f64)>>> = series.iter().map(|_| Vec::with_capacity(categories)).collect();
    for row in 0..categories {
        let value = |s: &BarSeries| s.values.get(row).copied().flatten().filter(|v| v.is_finite());
        let total: f64 =
            if stacking == Stacking::Percent { series.iter().filter_map(value).map(f64::abs).sum() } else { 0.0 };
        let (mut up, mut down) = (0.0, 0.0);
        for (s, segments) in series.iter().zip(out.iter_mut()) {
            let Some(v) = value(s) else {
                segments.push(None);
                continue;
            };
            let part = match stacking {
                Stacking::None => {
                    segments.push(Some((0.0, v)));
                    continue;
                }
                Stacking::Normal => v,
                Stacking::Percent if total == 0.0 => 0.0,
                Stacking::Percent => v / total * 100.0,
            };
            if part >= 0.0 {
                segments.push(Some((up, up + part)));
                up += part;
            } else {
                segments.push(Some((down, down + part)));
                down += part;
            }
        }
    }
    out
}

/// Black or white text, whichever stands out more on a fill of `c` (`freeColorVars`).
fn text_on(c: Rgb) -> Rgb {
    let lin = |v: u8| {
        let v = f64::from(v) / 255.0;
        if v <= 0.040_45 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    let light = 0.2126 * lin(c.0) + 0.7152 * lin(c.1) + 0.0722 * lin(c.2);
    if 1.05 / (light + 0.05) > (light + 0.05) / 0.05 { SURFACE } else { TEXT }
}

/// Size of a value's text at its bar.
const BAR_VALUE_SIZE: f32 = 7.0;
/// Room above a bar (or below a negative one) for its value.
const BAR_VALUE_ROOM: f32 = 11.0;

#[expect(clippy::too_many_arguments, reason = "a chart's place and what it needs to draw")]
fn draw_bars(pen: &mut Pen<'_, '_>, b: &BarData, x: f32, y: f32, w: f32, h: f32, at: At, words: &Words) {
    let legend_h = legend_height(pen.fonts, b.drawn().iter().map(|s| s.name.as_str()), w);
    let chart_h = (h - legend_h - bar_notes_h(b)).max(60.0);
    let n = b.categories.len();
    // Stacks and shares from every series; the axis spans the parts drawn.
    let drawn = b.drawn();
    let segments = bar_segments(&b.series, n, b.stacking);
    let ends = segments[..drawn.len()].iter().flatten().flatten().flat_map(|(from, to)| [*from, *to]);
    let (lo, hi) = ends.fold((0.0f64, 0.0f64), |(a, c), v| (a.min(v), c.max(v)));
    let (lo, hi, ticks) = if b.stacking == Stacking::Percent && lo >= 0.0 {
        (0.0, 100.0, vec![0.0, 25.0, 50.0, 75.0, 100.0])
    } else {
        value_axis(lo, hi)
    };
    let labels = if b.stacking == Stacking::Percent {
        ticks.iter().map(|t| format!("{} %", number_with(*t, 0, at.lang))).collect()
    } else {
        axis_labels(&ticks, units::shared_unit(drawn.iter().map(|s| &s.style)), at)
    };
    let label_w = labels.iter().map(|t| pen.fonts.width(t, 7.5, Weight::Regular)).fold(0.0f32, f32::max) + 6.0;
    let (px, pw) = (x + label_w, w - label_w);
    // Values at the bars' ends keep room above the highest bar and below the lowest.
    let at_ends = b.show_values && b.stacking == Stacking::None;
    let top_room = if at_ends && hi > 0.0 { BAR_VALUE_ROOM } else { 0.0 };
    let bottom_room = if at_ends && lo < 0.0 { BAR_VALUE_ROOM } else { 0.0 };
    let (py, ph) = (y + top_room, chart_h - 18.0 - top_room - bottom_room);
    let sy = |v: f64| py + ph - share_of_axis(v, lo, hi) * ph;
    for (t, label) in ticks.iter().zip(&labels) {
        pen.line(px, sy(*t), px + pw, sy(*t), GRID, 0.5);
        pen.text_right(px - 4.0, sy(*t) + 2.5, 7.5, Weight::Regular, MUTED, label);
    }
    let slot = pw / n.max(1) as f32;
    let groups = if b.stacking == Stacking::None { drawn.len().max(1) } else { 1 };
    // The group takes most of the category's width; its bars share it.
    let step = (slot * 0.8 / groups as f32).min(if groups == 1 { 40.0 } else { 28.0 });
    let bar_w = if groups > 1 && step >= 8.0 { step - 1.5 } else { step * 0.92 };
    let mut left_out = 0usize;
    for (ci, category) in b.categories.iter().enumerate() {
        let cx = px + slot * (ci as f32 + 0.5);
        let start = cx - step * groups as f32 / 2.0;
        for (si, s) in drawn.iter().enumerate() {
            let Some((from, to)) = segments[si].get(ci).copied().flatten() else { continue };
            let bx = start + step * if groups > 1 { si as f32 } else { 0.0 } + (step - bar_w) / 2.0;
            let (top, bottom) = (sy(from.max(to)), sy(from.min(to)));
            pen.rect(bx, top, bar_w, bottom - top, s.color);
            if !b.show_values {
                continue;
            }
            let Some(v) = s.values.get(ci).copied().flatten() else { continue };
            if b.stacking == Stacking::None {
                // Straight above the bar (below a negative one) while it fits the bar's slot.
                let text = styled(v, &s.style, at);
                if pen.fonts.width(&text, BAR_VALUE_SIZE, Weight::Regular) <= step {
                    let ty = if v >= 0.0 { top - 3.0 } else { bottom + 8.0 };
                    pen.text_center(bx + bar_w / 2.0, ty, BAR_VALUE_SIZE, Weight::Regular, TEXT, &text);
                } else {
                    left_out += 1;
                }
                continue;
            }
            // Inside its part of the stack; a part without height carries none.
            if bottom - top <= 0.0 {
                continue;
            }
            let text = if b.stacking == Stacking::Percent {
                format!("{} %", number_with((to - from).abs(), 0, at.lang))
            } else {
                styled(v, &s.style, at)
            };
            let tw = pen.fonts.width(&text, BAR_VALUE_SIZE, Weight::Regular);
            if tw + 4.0 <= bar_w && bottom - top >= 10.0 {
                let ty = (top + bottom) / 2.0 + 2.5;
                pen.text_center(bx + bar_w / 2.0, ty, BAR_VALUE_SIZE, Weight::Regular, text_on(s.color), &text);
            } else {
                left_out += 1;
            }
        }
        let label = pen.fonts.fit(category, slot - 2.0, 7.5, Weight::Regular);
        pen.text_center(cx, py + ph + bottom_room + 11.0, 7.5, Weight::Regular, MUTED, &label);
    }
    pen.line(px, sy(0.0), px + pw, sy(0.0), BORDER, 0.75);
    draw_legend(pen, drawn.iter().map(|s| (s.name.as_str(), s.color)), x, y + chart_h + 10.0, w, true);
    let mut ny = y + chart_h + legend_h + 10.0;
    for (more, text) in [
        (b.more, words.more_bars),
        (b.more_series, words.more_series),
        (left_out, if left_out == 1 { words.values_left_out.0 } else { words.values_left_out.1 }),
    ] {
        if more > 0 {
            note(pen, x, ny, more, text);
            ny += 16.0;
        }
    }
}

/// A slice of a circle (a ring for a donut) from angle `a0` to `a1`, as a path of short lines.
fn slice_path(cx: f32, cy: f32, r: f32, hole: f32, a0: f32, a1: f32) -> Option<Path> {
    let steps = (((a1 - a0) / 0.05).ceil() as usize).max(1);
    let at = |a: f32, radius: f32| (cx + radius * a.cos(), cy + radius * a.sin());
    let mut pb = PathBuilder::new();
    if hole > 0.0 {
        let (sx, sy) = at(a0, hole);
        pb.move_to(sx, sy);
    } else {
        pb.move_to(cx, cy);
    }
    for i in 0..=steps {
        let (px, py) = at(a0 + (a1 - a0) * i as f32 / steps as f32, r);
        pb.line_to(px, py);
    }
    if hole > 0.0 {
        for i in (0..=steps).rev() {
            let (px, py) = at(a0 + (a1 - a0) * i as f32 / steps as f32, hole);
            pb.line_to(px, py);
        }
    }
    pb.close();
    pb.finish()
}

/// The pie (or ring) on the left, starting at the top and running clockwise, and beside it a
/// legend with each slice's value and share.
fn draw_pie(pen: &mut Pen<'_, '_>, slices: &[Slice], donut: bool, x: f32, y: f32, w: f32, at: At) {
    let total: f64 = slices.iter().map(|s| s.value).sum();
    let r = PIE_SIZE / 2.0 - 6.0;
    let (cx, cy) = (x + r + 4.0, y + r + 4.0);
    let hole = if donut { r * 0.6 } else { 0.0 };
    let mut angle = -std::f32::consts::FRAC_PI_2;
    for s in slices {
        let sweep = if total > 0.0 { (s.value / total) as f32 * std::f32::consts::TAU } else { 0.0 };
        if sweep > 0.0 {
            pen.fill_path(slice_path(cx, cy, r, hole, angle, angle + sweep), s.color);
        }
        angle += sweep;
    }
    let lx = x + PIE_SIZE + 20.0;
    let lw = (x + w - lx).max(80.0);
    let share = |s: &Slice| if total > 0.0 { s.value / total * 100.0 } else { 0.0 };
    let values: Vec<String> = slices
        .iter()
        .map(|s| format!("{} · {} %", styled(s.value, &s.style, at), number_with(share(s), 1, at.lang)))
        .collect();
    // The values take the room they need, up to half the legend; the names the rest.
    let widest = values.iter().map(|v| pen.fonts.width(v, 8.0, Weight::Regular)).fold(0.0f32, f32::max);
    let value_w = (widest + 0.5).clamp(90.0f32.min(lw / 3.0), lw / 2.0);
    for (i, (s, value)) in slices.iter().zip(&values).enumerate() {
        let ly = y + 12.0 + 14.0 * i as f32;
        pen.rect(lx, ly - 6.0, 10.0, 7.0, s.color);
        let value = pen.fonts.fit(value, value_w, 8.0, Weight::Regular);
        let name = pen.fonts.fit(&s.name, lw - value_w - 30.0, 8.0, Weight::Regular);
        pen.text(lx + 15.0, ly, 8.0, Weight::Regular, TEXT, &name);
        pen.text_right(lx + lw, ly, 8.0, Weight::Regular, MUTED, &value);
    }
}

fn draw_stats(pen: &mut Pen<'_, '_>, stats: &[Stat], x: f32, y: f32, w: f32, at: At) {
    let cell_w = w / 4.0;
    for (i, s) in stats.iter().enumerate() {
        let cx = x + cell_w * (i % 4) as f32;
        let cy = y + 58.0 * (i / 4) as f32;
        let value = s.value.as_ref().map_or_else(|| "–".to_string(), |(v, t)| styled_cell(v, *t, &s.style, at));
        let size = pen.fonts.fit_size(&value, cell_w - 10.0, 22.0, 9.0, Weight::Semibold);
        let value = pen.fonts.fit(&value, cell_w - 10.0, size, Weight::Semibold);
        pen.text(cx, cy + 24.0, size, Weight::Semibold, PALETTE[i % PALETTE.len()], &value);
        let name = pen.fonts.fit(&s.name, cell_w - 10.0, 8.0, Weight::Regular);
        pen.text(cx, cy + 40.0, 8.0, Weight::Regular, MUTED, &name);
    }
}

/// The card's tables one below the other, each with its result's name when there are several; of
/// a single one the rows `lines`.
#[expect(clippy::too_many_arguments, reason = "the tables' place and what they need to draw")]
fn draw_tables(
    pen: &mut Pen<'_, '_>,
    tables: &[TablePart<'_>],
    lines: Range<usize>,
    more: usize,
    lead: Option<&str>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    at: At,
    words: &Words,
) {
    let (mut y, bottom) = (y, y + h);
    if let Some(lead) = lead {
        let fitted = pen.fonts.fit(lead, w, 8.5, Weight::Regular);
        pen.text(x, y + 9.0, 8.5, Weight::Regular, MUTED, &fitted);
        y += 18.0;
    }
    let max_rows = table_rows(tables.len());
    // The tables that fit whole, the first always; those that do not are counted in the note.
    let all: f32 = tables.iter().map(|t| table_height(t, tables.len())).sum();
    let reserve = if more > 0 || y + all > bottom + 0.5 { 16.0 } else { 0.0 };
    let (mut shown, mut need) = (0, 0.0);
    for part in tables {
        let h = table_height(part, tables.len());
        if shown > 0 && y + need + h > bottom - reserve {
            break;
        }
        need += h;
        shown += 1;
    }
    for part in &tables[..shown] {
        let mut th = table_height(part, tables.len()).min(bottom - reserve - y);
        if tables.len() > 1 {
            let name = pen.fonts.fit(part.name, w, 8.5, Weight::Semibold);
            pen.text(x, y + 10.0, 8.5, Weight::Semibold, TEXT, &name);
            y += 16.0;
            th -= 16.0;
        }
        // Several tables: as many rows as the card holds.
        let fit = (((th - 16.0) / ROW_H).floor().max(0.0) as usize).saturating_sub(1).max(1);
        let limit = part.frame.rows().min(max_rows);
        let rows = if tables.len() == 1 { lines.clone() } else { 0..limit.min(fit) };
        let last = tables.len() > 1 || rows.end >= limit;
        draw_table(pen, part, rows, last, x, y, w, at, words);
        y += th;
    }
    let more = more + tables.len() - shown;
    if more > 0 {
        note(pen, x, y + 11.0, more, words.more_results);
    }
}

/// The rows `rows` of a table under its header; the `last` part says what is left out.
#[expect(clippy::too_many_arguments, reason = "a table's place and what it needs to draw")]
fn draw_table(
    pen: &mut Pen<'_, '_>,
    part: &TablePart<'_>,
    rows: Range<usize>,
    last: bool,
    x: f32,
    y: f32,
    w: f32,
    at: At,
    words: &Words,
) {
    let (frame, total, lang) = (part.frame, part.total, at.lang);
    let fields = frame.fields();
    // As many columns as fit at 70 points each.
    let max_cols = ((w / 70.0).floor() as usize).max(1);
    let cols: Vec<&crate::shapes::Field> = fields.iter().take(max_cols).collect();
    if cols.is_empty() {
        pen.text(x, y + 10.0, 9.0, Weight::Regular, MUTED, words.no_data);
        return;
    }
    let col_w = w / cols.len() as f32;
    for (c, f) in cols.iter().enumerate() {
        let cx = x + col_w * c as f32 + 4.0;
        let name = pen.fonts.fit(&f.name, col_w - 8.0, 8.0, Weight::Semibold);
        if is_numeric(f.field_type) {
            pen.text_right(cx + col_w - 8.0, y + 10.0, 8.0, Weight::Semibold, TEXT, &name);
        } else {
            pen.text(cx, y + 10.0, 8.0, Weight::Semibold, TEXT, &name);
        }
    }
    pen.line(x, y + ROW_H, x + w, y + ROW_H, BORDER, 0.75);
    for (n, r) in rows.clone().enumerate() {
        let ry = y + ROW_H * (n as f32 + 1.0);
        if r % 2 == 1 {
            pen.rect(x, ry, w, ROW_H, BG);
        }
        for (c, f) in cols.iter().enumerate() {
            let cx = x + col_w * c as f32 + 4.0;
            let text = styled_cell(&f.values[r], f.field_type, &part.styles[c], at);
            if is_numeric(f.field_type) {
                let size = pen.fonts.fit_size(&text, col_w - 8.0, 8.0, 6.0, Weight::Regular);
                let text = pen.fonts.fit(&text, col_w - 8.0, size, Weight::Regular);
                pen.text_right(cx + col_w - 8.0, ry + 10.5, size, Weight::Regular, TEXT, &text);
            } else {
                let text = pen.fonts.fit(&text, col_w - 8.0, 8.0, Weight::Regular);
                pen.text(cx, ry + 10.5, 8.0, Weight::Regular, TEXT, &text);
            }
        }
    }
    if !last {
        return;
    }
    let hidden_cols = fields.len() - cols.len();
    let more = total.max(frame.rows()) - rows.end;
    let ny = y + ROW_H * (rows.len() as f32 + 1.0) + 11.0;
    if more > 0 {
        note(pen, x, ny, more, words.more_rows);
    } else if hidden_cols > 0 {
        let text = match lang {
            ReportLanguage::De => {
                format!("{hidden_cols} weitere Spalten nicht gezeigt (vollständig in der CSV-Datei).")
            }
            ReportLanguage::En => format!("{hidden_cols} more columns not shown (all of them in the CSV file)."),
        };
        pen.text(x, ny, 8.0, Weight::Regular, MUTED, &text);
    }
}

fn draw_documents(
    pen: &mut Pen<'_, '_>,
    lines: &[(usize, String, String)],
    more: usize,
    x: f32,
    y: f32,
    w: f32,
    words: &Words,
) {
    let mut ly = y + 9.0;
    for (depth, key, value) in lines {
        let lx = x + 14.0 * *depth as f32;
        if *depth == 0 {
            pen.text(lx, ly, 8.5, Weight::Semibold, MUTED, key);
        } else if value.is_empty() {
            pen.text(lx, ly, 8.5, Weight::Regular, TEXT, key);
        } else {
            let key_text = format!("{key}: ");
            let kw = pen.fonts.width(&key_text, 8.5, Weight::Semibold);
            pen.text(lx, ly, 8.5, Weight::Semibold, TEXT, &key_text);
            let fitted = pen.fonts.fit(value, (x + w - lx - kw).max(20.0), 8.5, Weight::Regular);
            pen.text(lx + kw, ly, 8.5, Weight::Regular, MUTED, &fitted);
        }
        ly += LINE_H;
    }
    note(pen, x, ly + 2.0, more, words.more_documents);
}

/// A caption for a node: its name, title or label property, else its first label, else its id.
fn caption(node: &crate::shapes::Node) -> String {
    for key in ["name", "title", "label", "caption", "id"] {
        if let Some(Value::String(s)) = node.properties.get(key) {
            return s.clone();
        }
    }
    node.properties
        .values()
        .find_map(|v| v.as_str().map(str::to_string))
        .or_else(|| node.labels.first().cloned())
        .unwrap_or_else(|| node.id.clone())
}

/// Positions in the unit square: a force-directed layout from fixed starting points, so the same
/// graph always looks the same.
pub fn layout(n: usize, edges: &[(usize, usize)]) -> Vec<(f32, f32)> {
    if n == 0 {
        return Vec::new();
    }
    let mut pos: Vec<(f32, f32)> = (0..n)
        .map(|i| {
            let a = i as f32 / n as f32 * std::f32::consts::TAU;
            let r = 0.35 + 0.05 * (i % 3) as f32;
            (0.5 + r * a.cos(), 0.5 + r * a.sin())
        })
        .collect();
    let k = (1.0 / n as f32).sqrt();
    let iterations = 150;
    for step in 0..iterations {
        let temperature = 0.08 * (1.0 - step as f32 / iterations as f32) + 0.002;
        let mut disp = vec![(0.0f32, 0.0f32); n];
        for i in 0..n {
            for j in (i + 1)..n {
                let (dx, dy) = (pos[i].0 - pos[j].0, pos[i].1 - pos[j].1);
                let d = (dx * dx + dy * dy).sqrt().max(0.001);
                let f = k * k / d;
                disp[i].0 += dx / d * f;
                disp[i].1 += dy / d * f;
                disp[j].0 -= dx / d * f;
                disp[j].1 -= dy / d * f;
            }
        }
        for &(a, b) in edges {
            if a == b {
                continue;
            }
            let (dx, dy) = (pos[a].0 - pos[b].0, pos[a].1 - pos[b].1);
            let d = (dx * dx + dy * dy).sqrt().max(0.001);
            let f = d * d / k;
            disp[a].0 -= dx / d * f;
            disp[a].1 -= dy / d * f;
            disp[b].0 += dx / d * f;
            disp[b].1 += dy / d * f;
        }
        for i in 0..n {
            let (dx, dy) = disp[i];
            let d = (dx * dx + dy * dy).sqrt().max(0.0001);
            pos[i].0 += dx / d * d.min(temperature);
            pos[i].1 += dy / d * d.min(temperature);
        }
    }
    // Fitted to the unit square.
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for p in &pos {
        x0 = x0.min(p.0);
        y0 = y0.min(p.1);
        x1 = x1.max(p.0);
        y1 = y1.max(p.1);
    }
    let (sw, sh) = ((x1 - x0).max(0.0001), (y1 - y0).max(0.0001));
    pos.into_iter().map(|p| if n == 1 { (0.5, 0.5) } else { ((p.0 - x0) / sw, (p.1 - y0) / sh) }).collect()
}

#[expect(clippy::too_many_arguments, reason = "a graph's place and what it needs to draw")]
fn draw_graph(
    pen: &mut Pen<'_, '_>,
    graph: &GraphSet,
    total_nodes: usize,
    total_edges: usize,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    words: &Words,
) {
    let nodes: Vec<&crate::shapes::Node> = graph.nodes.iter().take(MAX_GRAPH_NODES).collect();
    let index: BTreeMap<&str, usize> = nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect();
    let edges: Vec<(usize, usize)> = graph
        .edges
        .iter()
        .filter_map(|e| Some((*index.get(e.from.as_str())?, *index.get(e.to.as_str())?)))
        .take(MAX_GRAPH_EDGES)
        .collect();
    let total_nodes = total_nodes.max(graph.nodes.len());
    let total_edges = total_edges.max(graph.edges.len());
    let more = total_nodes - nodes.len();
    let more_edges = total_edges.saturating_sub(edges.len());
    let area_h = (h - 16.0 - note_h(more + more_edges)).max(80.0);
    if nodes.is_empty() {
        pen.text(x, y + 12.0, 9.0, Weight::Regular, MUTED, words.no_data);
        return;
    }
    let pos = layout(nodes.len(), &edges);
    let pad = 24.0;
    let at = |i: usize| (x + pad + pos[i].0 * (w - 2.0 * pad), y + 10.0 + pos[i].1 * (area_h - 20.0));
    for &(a, b) in &edges {
        let (p, q) = (at(a), at(b));
        pen.line(p.0, p.1, q.0, q.1, (190, 190, 196), 0.6);
    }
    let labels: Vec<&str> = graph.schema.labels.iter().map(String::as_str).collect();
    let color = |n: &crate::shapes::Node| {
        let i = n.labels.first().and_then(|l| labels.iter().position(|x| x == l)).unwrap_or(0);
        PALETTE[i % PALETTE.len()]
    };
    let r = if nodes.len() > 60 { 3.0 } else { 5.0 };
    for (i, n) in nodes.iter().enumerate() {
        let (cx, cy) = at(i);
        pen.fill_path(circle_path(cx, cy, r), color(n));
        if nodes.len() <= 60 {
            let text = pen.fonts.fit(&caption(n), 90.0, 7.0, Weight::Regular);
            pen.text_center(cx, cy + r + 8.0, 7.0, Weight::Regular, TEXT, &text);
        }
    }
    let mut lx = x;
    let ly = y + area_h + 10.0;
    for (i, label) in labels.iter().take(8).enumerate() {
        pen.fill_path(circle_path(lx + 4.0, ly - 3.0, 3.5), PALETTE[i % PALETTE.len()]);
        let text = pen.fonts.fit(label, 140.0, 8.0, Weight::Regular);
        pen.text(lx + 11.0, ly, 8.0, Weight::Regular, MUTED, &text);
        lx += 22.0 + pen.fonts.width(&text, 8.0, Weight::Regular);
    }
    let mut counts = String::new();
    let _ = write!(counts, "{total_nodes} · {total_edges}");
    pen.text_right(x + w, ly, 8.0, Weight::Regular, MUTED, &counts);
    if more > 0 {
        note(pen, x, ly + 16.0, more, words.more_nodes);
    } else {
        note(pen, x, ly + 16.0, more_edges, words.more_edges);
    }
}

/// A graph too large to draw node by node, as its groups (Graph087 frame 16, "Bericht"): a disc
/// per group, sized by its nodes, in the colour of the label it stands under, with its name and
/// exact count; a line per bundle, wider with more edges; and the line "4 Gruppen für 100.000
/// Knoten" below.
#[expect(clippy::too_many_arguments, reason = "the groups' place and what they need to draw")]
fn draw_groups(
    pen: &mut Pen<'_, '_>,
    graph: &GraphSet,
    summary: &crate::graph_hold::groups::GraphSummary,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    lang: ReportLanguage,
    words: &Words,
) {
    use crate::graph_hold::groups::GroupKind;
    let groups: Vec<_> = summary.groups.iter().take(MAX_GRAPH_NODES).collect();
    if groups.is_empty() {
        pen.text(x, y + 12.0, 9.0, Weight::Regular, MUTED, words.no_data);
        return;
    }
    let area_h = (h - 16.0).max(80.0);
    let index: BTreeMap<&str, usize> = groups.iter().enumerate().map(|(i, g)| (g.id.as_str(), i)).collect();
    let edges: Vec<(usize, usize)> = summary
        .bundles
        .iter()
        .filter_map(|b| Some((*index.get(b.from.as_str())?, *index.get(b.to.as_str())?)))
        .collect();
    let pos = layout(groups.len(), &edges);
    let biggest = groups.iter().map(|g| g.nodes).max().unwrap_or(1).max(1) as f32;
    let radius = |n: usize| 6.0 + 18.0 * ((n as f32) / biggest).sqrt();
    let pad = 34.0;
    let at = |i: usize| (x + pad + pos[i].0 * (w - 2.0 * pad), y + 26.0 + pos[i].1 * (area_h - 56.0));
    let most = summary.bundles.iter().map(|b| b.edges).max().unwrap_or(1).max(1) as f32;
    for b in &summary.bundles {
        let (Some(&a), Some(&c)) = (index.get(b.from.as_str()), index.get(b.to.as_str())) else { continue };
        let (p, q) = (at(a), at(c));
        let width = 0.6 + 3.4 * ((b.edges as f32).ln_1p() / most.ln_1p());
        pen.line(p.0, p.1, q.0, q.1, (190, 190, 196), width);
    }
    let labels: Vec<&str> = graph.schema.labels.iter().map(String::as_str).collect();
    for (i, g) in groups.iter().enumerate() {
        let (cx, cy) = at(i);
        let root = g.id.strip_prefix("g:").and_then(|rest| rest.split('/').next()).unwrap_or_default();
        let tone = labels.iter().position(|l| *l == root).unwrap_or(0);
        pen.fill_path(circle_path(cx, cy, radius(g.nodes)), PALETTE[tone % PALETTE.len()]);
        let name = match g.kind {
            GroupKind::Other => {
                format!("{} {}", number_with(g.values.unwrap_or(0) as f64, 0, lang), words.other_groups)
            }
            GroupKind::None => match &g.key {
                Some(key) => format!("{} {key}", words.without),
                None => words.without.to_string(),
            },
            _ => g.caption.clone(),
        };
        let text = format!("{name} {}", number_with(g.nodes as f64, 0, lang));
        let text = pen.fonts.fit(&text, 140.0, 7.5, Weight::Regular);
        pen.text_center(cx, cy + radius(g.nodes) + 9.0, 7.5, Weight::Regular, TEXT, &text);
    }
    let (one, many, for_word, nodes_word) = words.groups_for;
    let count = summary.groups.len();
    let line = format!(
        "{} {} {for_word} {} {nodes_word}",
        number_with(count as f64, 0, lang),
        if count == 1 { one } else { many },
        number_with(summary.totals.nodes as f64, 0, lang),
    );
    pen.text(x, y + area_h + 10.0, 8.0, Weight::Regular, MUTED, &line);
}

/// One span of a waterfall.
struct SpanRow {
    depth: usize,
    label: String,
    start: i64,
    duration: f64,
    error: bool,
}

/// The spans in tree order (each after its parent, children by start), with their depth.
fn trace_body(trace: &crate::shapes::TraceSet, total: usize) -> Body<'_> {
    use std::collections::HashMap;
    let spans = &trace.spans;
    let ids: std::collections::HashSet<(&str, &str)> =
        spans.iter().map(|s| (s.trace_id.as_str(), s.span_id.as_str())).collect();
    let mut children: HashMap<(&str, &str), Vec<usize>> = HashMap::new();
    let mut roots = Vec::new();
    for (i, s) in spans.iter().enumerate() {
        match s.parent_span_id.as_deref().filter(|p| ids.contains(&(s.trace_id.as_str(), p))) {
            Some(p) => children.entry((s.trace_id.as_str(), p)).or_default().push(i),
            // A parent the source did not send makes the span a root here.
            None => roots.push(i),
        }
    }
    let by_start = |list: &mut Vec<usize>| list.sort_by_key(|i| (spans[*i].start, *i));
    by_start(&mut roots);
    for list in children.values_mut() {
        by_start(list);
    }
    let mut rows = Vec::new();
    let mut stack: Vec<(usize, usize)> = roots.iter().rev().map(|i| (*i, 0)).collect();
    while let Some((i, depth)) = stack.pop() {
        if rows.len() >= MAX_SPANS {
            break;
        }
        let s = &spans[i];
        rows.push(SpanRow {
            depth: depth.min(12),
            label: format!("{} · {}", s.service, s.operation),
            start: s.start,
            duration: s.duration.max(0.0),
            error: s.status == crate::shapes::SpanStatus::Error,
        });
        if let Some(list) = children.get(&(s.trace_id.as_str(), s.span_id.as_str())) {
            stack.extend(list.iter().rev().map(|c| (*c, depth + 1)));
        }
    }
    let from = spans.iter().map(|s| s.start).min().unwrap_or(0);
    let to = spans.iter().map(|s| s.start.saturating_add(s.duration.max(0.0).ceil() as i64)).max().unwrap_or(from);
    Body::Trace { more: total.max(spans.len()).saturating_sub(rows.len()), rows, from, to }
}

/// A duration in microseconds as people read it.
fn span_duration(us: f64, lang: ReportLanguage) -> String {
    if us >= 1_000_000.0 {
        format!("{} s", number_with(us / 1_000_000.0, 2, lang))
    } else if us >= 1000.0 {
        format!("{} ms", number_with(us / 1000.0, 1, lang))
    } else {
        format!("{} µs", number_with(us, 0, lang))
    }
}

/// The waterfall: a label column with the spans indented by depth, a bar per span within the
/// trace's time, red-toned for errors, and the duration after the bar.
#[expect(clippy::too_many_arguments, reason = "a waterfall's place and what it needs to draw")]
fn draw_trace(
    pen: &mut Pen<'_, '_>,
    rows: &[SpanRow],
    from: i64,
    to: i64,
    more: usize,
    x: f32,
    y: f32,
    w: f32,
    lang: ReportLanguage,
    words: &Words,
) {
    const ERROR: Rgb = (198, 61, 47);
    let label_w = (w * 0.38).min(300.0);
    let (bx, bw) = (x + label_w + 8.0, w - label_w - 70.0);
    let span = (to - from).max(1) as f64;
    pen.text_right(bx + bw, y + 9.0, 7.5, Weight::Regular, MUTED, &span_duration(span, lang));
    pen.text(bx, y + 9.0, 7.5, Weight::Regular, MUTED, "0");
    for (i, r) in rows.iter().enumerate() {
        let ry = y + 14.0 + ROW_H * i as f32;
        if i % 2 == 1 {
            pen.rect(x, ry, w, ROW_H, BG);
        }
        let indent = 8.0 * r.depth as f32;
        let label = pen.fonts.fit(&r.label, label_w - indent, 8.0, Weight::Regular);
        pen.text(x + indent, ry + 10.5, 8.0, Weight::Regular, if r.error { ERROR } else { TEXT }, &label);
        let start = ((r.start - from) as f64 / span) as f32 * bw;
        let len = ((r.duration / span) as f32 * bw).max(1.5);
        pen.fill_path(
            rect_path(bx + start, ry + 4.0, len.min(bw - start).max(1.5), ROW_H - 8.0, 1.5),
            if r.error { ERROR } else { PALETTE[0] },
        );
        pen.text(bx + bw + 6.0, ry + 10.5, 7.5, Weight::Regular, MUTED, &span_duration(r.duration, lang));
    }
    note(pen, x, y + 14.0 + ROW_H * rows.len() as f32 + 11.0, more, words.more_spans);
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::steps::NamedFrame;
    use crate::shapes::{Edge, Field, GraphSchema, Node, OrderedJson, TimeRange};
    use serde_json::json;

    const HOUR: i64 = 3_600_000;
    const T0: i64 = 1_800_000_000_000;

    fn field(name: &str, field_type: FieldType, values: Vec<Value>) -> Field {
        Field { name: name.into(), field_type, unit: None, values, labels: None }
    }

    fn frame(fields: Vec<Field>) -> Results {
        Results {
            frames: vec![NamedFrame { name: "A".into(), frame: Frame::new(fields).unwrap() }],
            ..Default::default()
        }
    }

    fn panel(id: &str, kind: &str, title: &str, content: Content) -> PanelOut {
        PanelOut {
            id: id.into(),
            title: title.into(),
            kind: kind.into(),
            options: json!({}),
            field_config: Value::Null,
            content,
        }
    }

    fn series() -> Results {
        let times: Vec<Value> = (0..48).map(|i| json!(T0 + i * HOUR)).collect();
        frame(vec![
            field("time", FieldType::Time, times),
            field("Lager Nord", FieldType::Number, (0..48).map(|i| json!(f64::from(i) * 1.5)).collect()),
            field(
                "Lager Süd",
                FieldType::Number,
                (0..48).map(|i| if i == 10 { Value::Null } else { json!(40 - i) }).collect(),
            ),
        ])
    }

    fn documents() -> Results {
        let docs = (0..12)
            .map(|i| {
                OrderedJson::from_text(format!(
                    r#"{{"bestellung": {i}, "kunde": {{"name": "Müller {i}", "ort": "Köln"}}, "posten": [1, 2]}}"#
                ))
                .unwrap()
            })
            .collect();
        Results {
            documents: vec![(
                "A".into(),
                DocumentSet {
                    documents: docs,
                    schema: vec![],
                    next_cursor: None,
                    truncated: None,
                    notices: vec![],
                    executed_query: None,
                    distributable: false,
                },
            )],
            ..Default::default()
        }
    }

    fn graph() -> Results {
        let node = |id: &str, label: &str, name: &str| Node {
            id: id.into(),
            labels: vec![label.into()],
            properties: [("name".to_string(), json!(name))].into(),
        };
        let edge = |id: &str, from: &str, to: &str| Edge {
            id: id.into(),
            edge_type: "LIEFERT".into(),
            from: from.into(),
            to: to.into(),
            properties: Default::default(),
        };
        Results {
            graphs: vec![(
                "A".into(),
                GraphSet {
                    nodes: vec![
                        node("1", "Lieferant", "Acme"),
                        node("2", "Lager", "Nordlager"),
                        node("3", "Lager", "Suedlager"),
                    ],
                    edges: vec![edge("e1", "1", "2"), edge("e2", "1", "3")],
                    paths: None,
                    schema: GraphSchema { labels: vec!["Lieferant".into(), "Lager".into()], ..Default::default() },
                    truncated: None,
                    notices: None,
                    suggested: None,
                },
            )],
            ..Default::default()
        }
    }

    fn gathered(panels: Vec<PanelOut>) -> Gathered {
        Gathered {
            dashboard_title: "Lager".into(),
            range: TimeRange { from: T0, to: T0 + 48 * HOUR },
            zone: chrono_tz::Europe::Berlin,
            variables: [("region".to_string(), json!("nord"))].into(),
            constants: Default::default(),
            panels,
        }
    }

    /// The text of every page, without the spaces the extraction may put between glyphs.
    fn text_of(bytes: &[u8]) -> (usize, String) {
        let doc = lopdf::Document::load_mem(bytes).expect("a valid PDF file");
        let pages: Vec<u32> = doc.get_pages().keys().copied().collect();
        let text = doc.extract_text(&pages).expect("text");
        (pages.len(), text.chars().filter(|c| !c.is_whitespace()).collect())
    }

    fn render_all(panels: Vec<PanelOut>, lang: ReportLanguage) -> (Rendered, String) {
        let g = gathered(panels);
        let rendered = render(&g, &Cover { title: "Wochenbericht", generated_at: T0 }, lang).unwrap();
        assert!(rendered.bytes.starts_with(b"%PDF-"));
        let (pages, text) = text_of(&rendered.bytes);
        assert_eq!(pages, rendered.pages);
        (rendered, text)
    }

    #[test]
    fn values_that_are_not_raw_or_exact_are_said_under_the_panel() {
        let noted = |results: Results| Results { value_notes: vec!["values.hourly_avg"], ..results };
        let chart = panel("p1", "timeseries", "Last", Content::Results(noted(series())));
        let (_, text) = render_all(vec![chart], ReportLanguage::De);
        assert!(text.contains("MittelwertejeStunde,keineRohwerte."), "{text}");
        let plain = panel("p1", "timeseries", "Last", Content::Results(series()));
        let (_, text) = render_all(vec![plain], ReportLanguage::De);
        assert!(!text.contains("Mittelwerte"), "{text}");
        // A placeholder shows no values.
        let wrong = panel("p1", "timeseries", "Last", Content::Results(noted(documents())));
        let (_, text) = render_all(vec![wrong], ReportLanguage::En);
        assert!(text.contains("reports.shape_mismatch") && !text.contains("Hourlyaverages"), "{text}");
    }

    #[test]
    fn every_part_of_a_table_has_room_for_the_notes_on_its_values() {
        let rows = Rows { head: ROW_H, row: ROW_H, count: 60, note: 16.0 };
        let room = Room { top: 36.0, bottom: 537.0 };
        for notes_h in [0.0, LINE_H, 2.0 * LINE_H] {
            let mut pages = vec![Vec::new()];
            let end = place_lines(&mut pages, 0, &rows, notes_h, 130.0, &room);
            assert!(pages.len() > 1 && end > room.top);
            for card in pages.iter().flatten() {
                let body = rows.height(card.lines.clone());
                let left = card.h - CARD_HEAD - 2.0 * CARD_PAD - body;
                assert!((left - notes_h).abs() < 0.01, "{left} for notes of {notes_h}");
                assert!(card.y + card.h <= room.bottom + 0.01, "{} at {}", card.h, card.y);
            }
        }
    }

    #[test]
    fn every_part_of_a_table_says_that_its_values_are_not_raw() {
        let results = Results { value_notes: vec!["values.hourly_avg"], ..wide_frame(40) };
        let table = panel("p1", "table", "Last", Content::Results(results));
        let (rendered, text) = render_all(vec![table], ReportLanguage::De);
        assert_eq!(rendered.pages, 2);
        assert_eq!(text.matches("MittelwertejeStunde").count(), 2, "{text}");
        for i in 0..MAX_TABLE_ROWS {
            assert_eq!(text.matches(&format!("Region{i:02}")).count(), 1, "row {i} once in {text}");
        }
    }

    #[test]
    fn every_shape_renders_with_its_text() {
        let table = frame(vec![
            field("Region", FieldType::String, (0..40).map(|i| json!(format!("Region{i}"))).collect()),
            field("Umsatz", FieldType::Number, (0..40).map(|i| json!(i * 1000)).collect()),
        ]);
        let bars = frame(vec![
            field("Region", FieldType::String, vec![json!("Nord"), json!("Sued")]),
            field("Umsatz", FieldType::Number, vec![json!(12.5), json!(-3)]),
        ]);
        let stat = frame(vec![field("Offen", FieldType::Number, vec![json!(1), json!(42)])]);
        let panels = vec![
            panel("p1", "timeseries", "Bestand", Content::Results(series())),
            panel("p2", "bar", "Regionen", Content::Results(bars)),
            panel("p3", "stat", "Offen", Content::Results(stat)),
            panel("p4", "table", "Umsatztabelle", Content::Results(table)),
            panel("p5", "documents", "Bestellungen", Content::Results(documents())),
            panel("p6", "network", "Lieferkette", Content::Results(graph())),
            panel("p7", "text", "Hinweis", Content::Text("# Lesehilfe\nDie Zahlen sind vorläufig.".into())),
            panel(
                "p8",
                "piechart",
                "Anteile",
                Content::Unavailable {
                    code: "steps.timeout".into(),
                    message: "the steps took too long".into(),
                    params: Default::default(),
                },
            ),
            panel("p9", "timeseries", "Falsche Form", Content::Results(documents())),
        ];
        let (rendered, text) = render_all(panels, ReportLanguage::De);
        assert!(rendered.pages >= 3, "{} pages", rendered.pages);
        for expected in [
            "Wochenbericht",
            "Dashboard:Lager",
            "region=nord",
            "Bestand",
            "LagerNord",
            "Regionen",
            "42",
            "Region0",
            "weitereZeilen",
            "Dokument1",
            "Müller0",
            "Nordlager",
            "Lesehilfe",
            "vorläufig",
            "Nichtdargestellt",
            "steps.timeout",
            "reports.shape_mismatch",
            "Seite1von",
        ] {
            assert!(text.contains(expected), "{expected} missing in {text}");
        }
    }

    /// F4: the marks of a text panel's Markdown are drawn, not printed, and its variables filled
    /// in; plain text stays as typed.
    #[test]
    fn text_panels_draw_their_markdown() {
        let source = "# Lage in $region\n**Größe** und *Maß*, `SELECT 1`, [Handbuch](/dashboards/abc)\n\n\
                      - Straße\n- Übersicht\n\n> Achtung\n\n| Ort | Menge |\n|---|---|\n| Köln | 7 |\n\n<b>roh</b>";
        let markdown = panel("t1", "text", "Notiz", Content::Text(source.into()));
        let mut plain = panel("t2", "text", "Roh", Content::Text("**so** $region".into()));
        plain.options = json!({ "mode": "plain" });
        let (rendered, text) = render_all(vec![markdown, plain], ReportLanguage::De);
        assert_eq!(rendered.pages, 1);
        for expected in [
            "Lageinnord",
            "GrößeundMaß,SELECT1,Handbuch",
            "•Straße",
            "Achtung",
            "OrtMenge",
            "Köln7",
            "<b>roh</b>",
            "**so**nord",
        ] {
            assert!(text.contains(expected), "{expected} missing in {text}");
        }
        for mark in ["#", "`", "](", "|", "/dashboards"] {
            assert!(!text.contains(mark), "{mark} printed in {text}");
        }
        // Text only: nothing in the file can be clicked.
        let doc = lopdf::Document::load_mem(&rendered.bytes).unwrap();
        assert!(doc.get_pages().values().all(|id| !doc.get_dictionary(*id).unwrap().has(b"Annots")));
    }

    /// A text longer than a page goes on over the next ones, whole and in order.
    #[test]
    fn long_texts_go_on_over_the_pages() {
        let source: String = (0..60).map(|i| format!("## Teil{i}\nAbsatz{i} mit Text.\n\n")).collect();
        let panels = vec![
            panel("p1", "timeseries", "Bestand", Content::Results(series())),
            panel("p2", "text", "Bericht", Content::Text(source)),
            panel("p3", "timeseries", "Danach", Content::Results(series())),
        ];
        let (rendered, text) = render_all(panels, ReportLanguage::De);
        assert!(rendered.pages >= 4, "{} pages", rendered.pages);
        assert_eq!(text.matches("Bericht(Fortsetzung)").count() + 1, text.matches("Bericht").count());
        let mut at = 0;
        for i in 0..60 {
            let part = format!("Teil{i}Absatz{i}mitText.");
            at += text[at..].find(&part).unwrap_or_else(|| panic!("{part} missing or out of order in {text}"));
        }
        assert!(text[at..].contains("Danach"));
        assert!(!text.contains("nichtgezeigt"), "{text}");
    }

    #[test]
    fn english_files_and_many_panels_flow_onto_pages() {
        let panels: Vec<PanelOut> = (0..12)
            .map(|i| panel(&format!("p{i}"), "timeseries", &format!("Chart{i}"), Content::Results(series())))
            .collect();
        let (rendered, text) = render_all(panels, ReportLanguage::En);
        assert!(rendered.pages >= 6, "{} pages", rendered.pages);
        assert!(
            text.contains("Chart11") && text.contains(&format!("Page{}of{}", rendered.pages, rendered.pages)),
            "{text}"
        );
        let empty =
            render_all(vec![panel("p", "table", "Leer", Content::Results(Results::default()))], ReportLanguage::En).1;
        assert!(empty.contains("Nodatainthetimerange"), "{empty}");
    }

    /// The cases the UI passes too (`ui/src/panels/numbers.test.ts`).
    #[test]
    fn numbers_read_as_the_panels_write_them() {
        let cases: Vec<Value> = serde_json::from_str(include_str!("numbers.json")).unwrap();
        assert!(cases.len() > 30);
        for case in cases {
            let field_type: FieldType = serde_json::from_value(case["type"].clone()).unwrap();
            for (lang, expected) in [(ReportLanguage::En, &case["en"]), (ReportLanguage::De, &case["de"])] {
                assert_eq!(json!(cell(&case["value"], field_type, Tz::UTC, lang)), *expected, "{case}");
            }
        }
        assert_eq!(units::plain(f64::NAN, ReportLanguage::En), "–");
    }

    #[test]
    fn a_single_value_keeps_every_digit_of_an_int64() {
        let values = |values: [&str; 3]| field("Zähler", FieldType::Int64, values.map(|v| json!(v)).into());
        let counters = || values(["9007199254740993", "9007199254740997", "9007199254740995"]);
        for (reducer, expected) in [
            ("last", "9.007.199.254.740.995"),
            ("min", "9.007.199.254.740.993"),
            ("max", "9.007.199.254.740.997"),
            ("sum", "27.021.597.764.222.985"),
        ] {
            let content = Content::Results(frame(vec![counters()]));
            let mut out = PanelOut { options: json!({ "reducer": reducer }), ..panel("p", "stat", "Zähler", content) };
            // Before and after the report keeps only the one value.
            for _ in 0..2 {
                let Body::Stats(stats) = body(&out, Tz::UTC, &DE) else { panic!("stats") };
                let (value, field_type) = stats[0].value.as_ref().unwrap();
                assert_eq!(cell(value, *field_type, Tz::UTC, ReportLanguage::De), expected, "{reducer}");
                crate::reports::gather::trim(&mut out);
            }
            // Written smaller where it is long, never cut.
            let (_, text) = render_all(vec![out], ReportLanguage::De);
            assert!(text.contains(expected), "{reducer}: {text}");
        }
        let price = field("Preis", FieldType::Decimal, vec![json!("12.50"), json!("7.10")]);
        let f = Frame::new(vec![price]).unwrap();
        assert_eq!(reduce_field(&f, &f.fields()[0], "max"), Some((json!("12.50"), FieldType::Decimal)));
        assert_eq!(reduce_field(&f, &f.fields()[0], "sum"), Some((json!(19.6), FieldType::Number)));
    }

    #[test]
    fn long_numbers_are_whole_in_tables_and_pies() {
        let value = 1_234_567.891_234;
        for kind in ["table", "piechart", "stat"] {
            let content = Content::Results(frame(vec![numbers("a", &[value]), numbers("b", &[2.0])]));
            let (_, text) = render_all(vec![panel("p", kind, "Lang", content)], ReportLanguage::En);
            assert!(text.contains("1,234,567.891234"), "{kind}: {text}");
        }
    }

    /// A bar panel's names of days follow the report's language, and its time field goes first.
    #[test]
    fn bars_are_named_by_time_in_the_reports_language() {
        let day = field("day", FieldType::Date, vec![json!(0)]);
        let time = field("time", FieldType::Time, vec![json!(T0)]);
        let names = |fields: Vec<Field>, words: &Words| {
            let out = panel("p", "bar", "Tage", Content::Results(frame(fields)));
            let Body::Bars(b) = body(&out, Tz::UTC, words) else { panic!("bars") };
            b.categories
        };
        let v = || numbers("v", &[1.0]);
        assert_eq!(names(vec![day.clone(), v()], &DE), ["01.01.1970"]);
        assert_eq!(names(vec![day.clone(), v()], &EN), ["1970-01-01"]);
        assert_eq!(names(vec![day, time, v()], &DE), [moment(T0, Tz::UTC, ReportLanguage::De)]);
    }

    /// What tables and the other panels write for a field under its options, as the UI does.
    #[test]
    fn values_follow_their_fields_unit_and_decimals() {
        let config = look::FieldConfig::parse(&json!({
            "defaults": { "unit": "bytes" },
            "overrides": [
                { "matcher": { "type": "name", "value": "last" }, "properties": { "unit": "percent", "decimals": 1 } },
                { "matcher": { "type": "name", "value": "price" }, "properties": { "unit": "currency:EUR" } },
                { "matcher": { "type": "name", "value": "iso" }, "properties": { "unit": "dateIso" } },
                { "matcher": { "type": "name", "value": "seen" }, "properties": { "unit": "fromNow" } },
                { "matcher": { "type": "name", "value": "cores" }, "properties": { "unit": "suffix:Kerne" } },
                { "matcher": { "type": "name", "value": "bare" }, "properties": { "unit": null } },
                { "matcher": { "type": "name", "value": "odd" }, "properties": { "unit": "furlongs" } }
            ]
        }));
        let noon = 1_792_670_400_000i64; // 2026-10-22 12:00 UTC
        let text = |name: &str, t: FieldType, v: Value, lang| {
            let at = At { zone: chrono_tz::Europe::Berlin, lang, now: noon + 3 * HOUR };
            let style = config.for_field(&field(name, t, vec![]), None).style;
            styled_cell(&v, t, &style, at).replace('\u{a0}', " ")
        };
        use FieldType::{Date, Int64, Number, String as Text, Time};
        use ReportLanguage::{De, En};
        for (name, t, v, lang, expected) in [
            ("size", Number, json!(1536), De, "1,5 KiB"),
            ("size", Int64, json!("1536"), En, "1.5 KiB"),
            ("last", Number, json!(85), De, "85,0 %"),
            ("price", Number, json!(1234.5), De, "1.234,50 €"),
            ("iso", Time, json!(noon), De, "2026-10-22T12:00:00.000Z"),
            ("iso", Date, json!(1_772_323_200_000i64), De, "2026-03-01"),
            ("seen", Time, json!(noon), De, "vor 3 Stunden"),
            ("seen", Time, json!(noon), En, "3 hours ago"),
            // A number unit says nothing about a time: it stays a time in the report's zone.
            ("any", Time, json!(noon), De, "22.10.2026 14:00"),
            ("any", Text, json!("1536"), De, "1536"),
            ("any", Number, Value::Null, De, ""),
            ("cores", Number, json!(7), De, "7 Kerne"),
            // A suffix or no unit keeps every digit of a large whole number.
            ("cores", Int64, json!("9007199254740993"), De, "9.007.199.254.740.993 Kerne"),
            ("bare", Int64, json!("9007199254740993"), De, "9.007.199.254.740.993"),
            // A unit nobody knows is never written; the default stays.
            ("odd", Number, json!(1536), De, "1,5 KiB"),
        ] {
            assert_eq!(text(name, t, v, lang), expected, "{name}");
        }
    }

    #[test]
    fn every_panel_writes_its_units_into_the_file() {
        let options = json!({
            "defaults": { "unit": "bytes" },
            "overrides": [
                { "matcher": { "type": "name", "value": "Anteil" }, "properties": { "unit": "percent", "decimals": 1 } },
                { "matcher": { "type": "name", "value": "Stand" }, "properties": { "unit": "fromNow" } }
            ]
        });
        let with = |kind: &str, extra: Value, fields: Vec<Field>| PanelOut {
            options: extra,
            field_config: options.clone(),
            ..panel("p", kind, kind, Content::Results(frame(fields)))
        };
        let names = || field("Name", FieldType::String, vec![json!("a"), json!("b")]);
        let sizes = || field("Belegt", FieldType::Number, vec![json!(1536), json!(3072)]);
        let share = || field("Anteil", FieldType::Number, vec![json!(85), json!(40)]);
        let text = |p: PanelOut| render_all(vec![p], ReportLanguage::De).1;

        let stand = field("Stand", FieldType::Time, vec![json!(T0 - 3 * HOUR), json!(T0 - 5 * HOUR)]);
        let table = text(with("table", json!({}), vec![names(), sizes(), share(), stand]));
        for expected in ["1,5KiB", "3KiB", "85,0%", "vor3Stunden"] {
            assert!(table.contains(expected), "{expected}: {table}");
        }
        assert!(!table.contains("fromNow") && !table.contains("bytes"));
        let stat = text(with("stat", json!({ "reducer": "last" }), vec![sizes(), share()]));
        assert!(stat.contains("3KiB") && stat.contains("40,0%"), "{stat}");
        let pie = text(with("piechart", json!({}), vec![names(), sizes()]));
        assert!(pie.contains("1,5KiB·33,3%"), "{pie}");
        let bar = text(with("bar", json!({ "showValues": true }), vec![names(), sizes()]));
        assert!(bar.contains("1,5KiB") && bar.contains("3KiB"), "{bar}");
        let times = field("time", FieldType::Time, vec![json!(T0), json!(T0 + HOUR)]);
        let line = text(with("timeseries", json!({}), vec![times.clone(), sizes()]));
        assert!(line.contains("KiB"), "{line}");
        // The fonts hold no micro sign: it is spelled, not drawn as an empty box.
        let small = field("Zeit", FieldType::Number, vec![json!(0.000_5)]);
        let micro = PanelOut {
            field_config: json!({ "defaults": { "unit": "s" } }),
            ..panel("m", "table", "Zeiten", Content::Results(frame(vec![small])))
        };
        let micro = text(micro);
        assert!(micro.contains("500us"), "{micro}");
        // Two units on one axis: the axis states none.
        let mixed = text(with("timeseries", json!({}), vec![times, sizes(), share()]));
        assert!(!mixed.contains("KiB") && !mixed.contains('%'), "{mixed}");
    }

    #[test]
    fn value_axes_are_round() {
        let (lo, hi, ticks) = value_axis(3.2, 97.0);
        assert_eq!((lo, hi), (0.0, 100.0));
        assert_eq!(ticks, [0.0, 20.0, 40.0, 60.0, 80.0, 100.0]);
        let (lo, hi, _) = value_axis(5.0, 5.0);
        assert!(lo < 5.0 && hi > 5.0);
    }

    /// The labels of an axis over two values, and its ends.
    fn axis_of(lo: f64, hi: f64) -> (f64, f64, Vec<String>) {
        let (start, end, ticks) = value_axis(lo, hi);
        let at = At { zone: Tz::UTC, lang: ReportLanguage::En, now: 0 };
        (start, end, axis_labels(&ticks, None, at))
    }

    #[test]
    fn small_numbers_never_read_as_zero() {
        for (v, en, de) in [
            (0.000_000_1, "0.0000001", "0,0000001"),
            (-0.000_012_34, "-0.00001234", "-0,00001234"),
            (0.000_999_6, "0.001", "0,001"),
            (1.5e-12, "1.5E-12", "1,5E-12"),
            (0.0, "0", "0"),
            (0.25, "0.25", "0,25"),
        ] {
            assert_eq!(units::plain(v, ReportLanguage::En), en);
            assert_eq!(units::plain(v, ReportLanguage::De), de);
        }
        let small = || Content::Results(frame(vec![numbers("Anteil", &[0.000_000_1])]));
        for kind in ["table", "stat", "histogram"] {
            let (_, text) = render_all(vec![panel("p", kind, "Klein", small())], ReportLanguage::En);
            assert!(text.contains("0.0000001"), "{kind}: {text}");
        }
    }

    #[test]
    fn an_axis_names_every_tick_once() {
        for (lo, hi) in [
            (0.3, 0.1 + 0.2),
            (1.7e18, 1.7e18 + 256.0),
            (1.7e18, 1.7e18),
            (-1.7e18 - 256.0, -1.7e18),
            (0.0, 0.000_000_4),
            (0.0, 4e-12),
            (1e-7, 1e-7),
            (0.0, 1.0),
            (1_000_000.0, 1_000_000.5),
            (0.0, 0.0),
            (5.0, 5.0),
            // Next to the largest number.
            (0.0, f64::MAX),
            (f64::MAX, f64::MAX),
            (f64::MIN, f64::MAX),
            (f64::MIN, f64::MIN),
        ] {
            let (start, end, labels) = axis_of(lo, hi);
            assert!(start <= lo && hi <= end && start < end, "{lo} to {hi}: {start} to {end}");
            let distinct: std::collections::BTreeSet<&String> = labels.iter().collect();
            assert_eq!(distinct.len(), labels.len(), "{lo} to {hi}: {labels:?}");
            assert!((2..=12).contains(&labels.len()), "{lo} to {hi}: {labels:?}");
        }
        for v in [f64::MIN, 0.0, f64::MAX] {
            let (start, end, labels) = axis_of(v, v);
            assert!(start.is_finite() && end.is_finite(), "{v}: {start} to {end}");
            assert!(labels.iter().all(|l| l.len() < 24), "{labels:?}");
            assert!((0.0..=1.0).contains(&share_of_axis(v, start, end)));
        }
        assert_eq!(share_of_axis(0.0, f64::MIN, f64::MAX), 0.5);
        assert_eq!(axis_of(0.0, 0.000_000_4).2, ["0", "0.0000001", "0.0000002", "0.0000003", "0.0000004"]);
    }

    #[test]
    fn a_time_axis_names_each_day_and_month_once() {
        let zone = chrono_tz::Europe::Berlin;
        for hours in [49, 72, 83, 100, 24 * 30, 24 * 200, 24 * 201, 24 * 209, 24 * 400] {
            let (ticks, format) = time_ticks(T0, T0 + hours * HOUR, zone);
            let labels: Vec<String> = ticks.iter().map(|t| tick_label(*t, format, zone, ReportLanguage::De)).collect();
            let distinct: std::collections::BTreeSet<&String> = labels.iter().collect();
            assert!(!labels.is_empty(), "{hours} hours");
            assert_eq!(distinct.len(), labels.len(), "{hours} hours: {labels:?}");
        }
    }

    #[test]
    fn a_point_without_a_neighbour_is_drawn() {
        let alone = |values: &[Option<f64>]| {
            let points: Vec<(i64, Option<f64>)> = values.iter().enumerate().map(|(i, v)| (i as i64, *v)).collect();
            lone_points(&points).map(|p| p.0).collect::<Vec<_>>()
        };
        assert_eq!(alone(&[Some(1.0)]), [0]);
        assert_eq!(alone(&[Some(1.0), None, Some(2.0), None, Some(3.0), Some(4.0)]), [0, 2]);
        assert!(alone(&[Some(1.0), Some(2.0)]).is_empty());
        let one = frame(vec![field("time", FieldType::Time, vec![json!(T0)]), numbers("Bestand", &[7.0])]);
        let config = json!({ "defaults": { "color": "#12ab34" } });
        let out = PanelOut { field_config: config, ..panel("p", "timeseries", "Eins", Content::Results(one)) };
        let Body::Lines { series, .. } = body(&out, chrono_tz::UTC, &EN) else { panic!("lines") };
        let color = series[0].color;
        let (rendered, _) = render_all(vec![out], ReportLanguage::De);
        assert!(fill_colors(&rendered.bytes).contains(&color), "{color:?}");
    }

    #[test]
    fn a_pie_without_a_value_above_zero_says_so() {
        let pie = |values: Vec<Value>, reducer: &str| {
            let content = Content::Results(frame(vec![field("v", FieldType::Number, values)]));
            PanelOut { options: json!({ "reducer": reducer }), ..panel("p", "piechart", "Pie", content) }
        };
        let code = |p: &PanelOut| placeholder(p).map(|(code, _)| code);
        let sum = pie(vec![json!(5), json!(-10)], "sum");
        assert_eq!(code(&sum).as_deref(), Some("reports.no_slice"));
        assert!(render_all(vec![sum], ReportLanguage::De).1.contains("nurWerteübernull"));
        assert_eq!(code(&pie(vec![Value::Null], "last")).as_deref(), Some("reports.no_data"));
        assert_eq!(code(&pie(vec![json!(5)], "last")), None);
    }

    /// A query may answer with its newest row first.
    #[test]
    fn the_last_value_is_the_one_with_the_latest_time() {
        let times = |values: &[Option<i64>]| field("time", FieldType::Time, values.iter().map(|v| json!(v)).collect());
        let last = |fields: Vec<Field>| {
            let results = frame(fields);
            let f = &results.frames[0].frame;
            let number = f.fields().iter().find(|x| x.field_type == FieldType::Number).unwrap();
            reduce(&values_by_time(f, number), "last")
        };
        let falling = || vec![times(&[Some(T0 + HOUR), Some(T0)]), numbers("v", &[69.0, 10.0])];
        assert_eq!(last(falling()), Some(69.0));
        // Of two at one time the later row; a row without a time only when no other has one.
        assert_eq!(last(vec![times(&[Some(T0), Some(T0), None]), numbers("v", &[1.0, 2.0, 3.0])]), Some(2.0));
        assert_eq!(last(vec![times(&[None, None]), numbers("v", &[1.0, 2.0])]), Some(2.0));
        assert_eq!(last(vec![numbers("v", &[69.0, 10.0])]), Some(10.0));
        // A time field goes before a date field, whichever comes first.
        let day = field("day", FieldType::Date, vec![json!(0), json!(86_400_000)]);
        assert_eq!(last([vec![day], falling()].concat()), Some(69.0));
        // So it is on the card, and in what is kept of a result while the report is gathered.
        for kind in ["stat", "gauge", "bargauge", "piechart"] {
            let make = || panel("p", kind, kind, Content::Results(frame(falling())));
            let card = render_all(vec![make()], ReportLanguage::De).1;
            assert!(card.contains("69"), "{kind}: {card}");
            let mut out = make();
            crate::reports::gather::trim(&mut out);
            let Content::Results(kept) = &out.content else { unreachable!() };
            assert_eq!(kept.frames[0].frame.fields()[0].values, [json!(69.0)], "{kind}");
        }
    }

    /// Rows with the newest first are the same line: they are put in time order.
    #[test]
    fn rows_in_falling_time_order_make_the_same_line() {
        let line = |order: [i64; 3]| {
            let times = order.iter().map(|h| json!(T0 + h * HOUR)).collect();
            let values: Vec<f64> = order.iter().map(|h| *h as f64).collect();
            let out = frame(vec![field("time", FieldType::Time, times), numbers("a", &values)]);
            let out = panel("p", "timeseries", "Linie", Content::Results(out));
            let Body::Lines { series, .. } = body(&out, chrono_tz::UTC, &EN) else { panic!("lines") };
            series[0].points.clone()
        };
        assert_eq!(line([2, 1, 0]), line([0, 1, 2]));
    }

    #[test]
    fn the_layout_is_stable_and_inside_the_square() {
        let edges = [(0, 1), (1, 2), (2, 0), (2, 3)];
        let a = layout(4, &edges);
        assert_eq!(a, layout(4, &edges));
        assert!(a.iter().all(|(x, y)| (0.0..=1.0).contains(x) && (0.0..=1.0).contains(y)));
        assert_eq!(layout(1, &[]), [(0.5, 0.5)]);
    }

    #[test]
    fn documents_keep_their_key_order_and_typed_values() {
        let set = DocumentSet {
            documents: vec![
                crate::shapes::OrderedJson::from_text(
                    r#"{"zeta": 1, "alpha": {"$type": "objectId", "value": "65f0"}, "items": [{"sku": "A-1"}]}"#.into(),
                )
                .unwrap(),
            ],
            schema: vec![],
            next_cursor: None,
            truncated: None,
            notices: vec![],
            executed_query: None,
            distributable: false,
        };
        let (lines, more) = document_lines(&set, 1, &EN);
        let keys: Vec<&str> = lines.iter().map(|l| l.1.as_str()).collect();
        assert_eq!(keys, ["Document 1", "zeta", "alpha", "items", "[0]", "sku"]);
        assert_eq!(lines[2].2, "65f0 (objectId)");
        assert_eq!(more, 0);
    }

    #[test]
    fn a_value_that_was_not_read_says_so_in_the_reports_language() {
        let binary = crate::shapes::binary_cell(12);
        let text = |v: &Value, lang| cell(v, FieldType::String, Tz::UTC, lang);
        assert_eq!(text(&binary, ReportLanguage::De), "(binär, 12 B)");
        assert_eq!(text(&binary, ReportLanguage::En), "(binary, 12 B)");
        assert_eq!(text(&Value::Null, ReportLanguage::De), "");
    }

    #[test]
    fn a_huge_cell_does_not_stall_rendering() {
        let big = "x".repeat(200 * 1024);
        let words = (0..20_000).map(|i| format!("Wort{i}")).collect::<Vec<_>>().join(" ");
        let table = frame(vec![field("Notiz", FieldType::String, vec![json!(big.clone()), json!(big.clone())])]);
        let panels = vec![
            panel("p1", "table", &big, Content::Results(table)),
            panel("p2", "text", "Text", Content::Text(format!("{big}\n{words}"))),
        ];
        let started = std::time::Instant::now();
        let (rendered, _) = render_all(panels, ReportLanguage::En);
        assert!(rendered.pages >= 1);
        assert!(started.elapsed() < std::time::Duration::from_secs(20), "took {:?}", started.elapsed());
        // A deadline that passed fails the rendering.
        let g = gathered(vec![panel("p", "table", "T", Content::Results(series()))]);
        let past = std::time::Instant::now() - std::time::Duration::from_secs(1);
        let e = render_until(&g, &Cover { title: "T", generated_at: T0 }, ReportLanguage::En, past).err().unwrap();
        assert!(e.contains("longer than"), "{e}");
    }

    #[test]
    fn cut_results_keep_their_counts_for_the_notes() {
        let rows = 40;
        let mut out = panel(
            "p",
            "table",
            "T",
            Content::Results(frame(vec![field("n", FieldType::Number, (0..rows).map(|i| json!(i)).collect())])),
        );
        crate::reports::gather::trim(&mut out);
        let Content::Results(r) = &out.content else { unreachable!() };
        assert_eq!((r.frames[0].frame.rows(), r.totals["A"]), (MAX_TABLE_ROWS, 40));
        let (_, text) = render_all(vec![out], ReportLanguage::En);
        assert!(text.contains("15morerowsnotshown"), "{text}");
        let mut stat = panel(
            "s",
            "stat",
            "S",
            Content::Results(frame(vec![field("v", FieldType::Number, vec![json!(1), json!(5)])])),
        );
        stat.options = json!({ "reducer": "max" });
        crate::reports::gather::trim(&mut stat);
        let (_, text) = render_all(vec![stat], ReportLanguage::En);
        assert!(text.contains('5'), "{text}");
    }

    fn span(
        id: &str,
        parent: Option<&str>,
        service: &str,
        start: i64,
        duration: f64,
        error: bool,
    ) -> crate::shapes::Span {
        crate::shapes::Span {
            trace_id: "4bf92f3577b34da6a3ce929d0e0e4736".into(),
            span_id: id.into(),
            parent_span_id: parent.map(str::to_string),
            service: service.into(),
            operation: format!("op-{id}"),
            start,
            duration,
            status: if error { crate::shapes::SpanStatus::Error } else { crate::shapes::SpanStatus::Ok },
            status_message: None,
            kind: Default::default(),
            attributes: Default::default(),
            resource: Default::default(),
            scope: None,
            events: vec![],
            links: vec![],
        }
    }

    #[test]
    fn traces_draw_as_a_waterfall_in_tree_order() {
        let trace = crate::shapes::TraceSet {
            spans: vec![
                span("a1", None, "frontend", 1_000, 50_000.0, false),
                span("c3", Some("a1"), "lager", 30_000, 5_000.0, true),
                span("b2", Some("a1"), "checkout", 2_000, 20_000.0, false),
                span("d4", Some("b2"), "db", 3_000, 1_500.0, false),
            ],
            ..Default::default()
        };
        let Body::Trace { rows, from, to, more } = trace_body(&trace, 10) else { panic!("a waterfall") };
        let labels: Vec<(usize, &str)> = rows.iter().map(|r| (r.depth, r.label.as_str())).collect();
        assert_eq!(labels, [(0, "frontend · op-a1"), (1, "checkout · op-b2"), (2, "db · op-d4"), (1, "lager · op-c3")]);
        assert!(rows[3].error);
        assert_eq!((from, to, more), (1_000, 51_000, 6));
        let results = Results { traces: vec![("A".into(), trace)], ..Default::default() };
        let (_, text) =
            render_all(vec![panel("t", "table", "Checkout-Trace", Content::Results(results))], ReportLanguage::En);
        for expected in ["Checkout-Trace", "frontend·op-a1", "lager·op-c3", "50ms"] {
            assert!(text.contains(expected), "{expected} missing in {text}");
        }
    }

    /// Results of several queries, by reference id.
    fn queries(frames: Vec<(&str, Vec<Field>)>) -> Results {
        Results {
            frames: frames
                .into_iter()
                .map(|(name, fields)| NamedFrame { name: name.into(), frame: Frame::new(fields).unwrap() })
                .collect(),
            ..Default::default()
        }
    }

    fn regions(names: &[&str]) -> Field {
        field("Region", FieldType::String, names.iter().map(|n| json!(n)).collect())
    }

    fn numbers(name: &str, values: &[f64]) -> Field {
        field(name, FieldType::Number, values.iter().map(|v| json!(v)).collect())
    }

    /// The fill colours a page's drawing commands set, as sRGB bytes.
    fn fill_colors(bytes: &[u8]) -> Vec<Rgb> {
        let doc = lopdf::Document::load_mem(bytes).expect("a valid PDF file");
        let mut out = Vec::new();
        for page in doc.get_pages().values() {
            let content = doc.get_and_decode_page_content(*page).expect("the page's content");
            for op in content.operations {
                if !matches!(op.operator.as_str(), "rg" | "sc" | "scn") || op.operands.len() != 3 {
                    continue;
                }
                let c: Vec<u8> = op
                    .operands
                    .iter()
                    .filter_map(|o| o.as_float().ok())
                    .map(|v| (v * 255.0).round().clamp(0.0, 255.0) as u8)
                    .collect();
                if let [r, g, b] = c[..] {
                    out.push((r, g, b));
                }
            }
        }
        out
    }

    #[test]
    fn bars_of_every_query_share_their_categories() {
        let results = queries(vec![
            ("A", vec![regions(&["Nord", "Süd"]), numbers("Umsatz", &[10.0, 20.0])]),
            ("B", vec![regions(&["Süd", "West"]), numbers("Umsatz", &[5.0, 7.0])]),
            ("C", vec![regions(&["Nord"]), numbers("Kosten", &[3.0])]),
        ]);
        let out = panel("p", "bar", "Regionen", Content::Results(results));
        let Body::Bars(b) = body(&out, chrono_tz::UTC, &EN) else { panic!("bars") };
        assert_eq!(b.categories, ["Nord", "Süd", "West"]);
        let names: Vec<&str> = b.series.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["Umsatz (A)", "Umsatz (B)", "Kosten"]);
        let values: Vec<&[Option<f64>]> = b.series.iter().map(|s| s.values.as_slice()).collect();
        assert_eq!(
            values,
            [&[Some(10.0), Some(20.0), None][..], &[None, Some(5.0), Some(7.0)][..], &[Some(3.0), None, None][..]]
        );
        let colors: Vec<Rgb> = b.series.iter().map(|s| s.color).collect();
        assert_eq!(colors, PALETTE[..3]);
        assert_eq!((b.more, b.more_series, b.stacking, b.show_values), (0, 0, Stacking::None, false));
    }

    #[test]
    fn bars_of_values_that_were_not_read_are_not_shared_between_queries() {
        let results = queries(vec![
            ("A", vec![regions(&["(binary, 16 B)", "Nord"]), numbers("a", &[1.0, 2.0])]),
            ("B", vec![regions(&["(binary, 16 B)", "Nord"]), numbers("b", &[3.0, 4.0])]),
        ]);
        let cats = bar_categories(&results.frames, MAX_BARS);
        assert_eq!(cats.origins, [(0, 0), (0, 1), (1, 0)]);
        assert_eq!(cats.slots, [Some(vec![Some(0), Some(1)]), Some(vec![Some(2), Some(1)])]);
    }

    #[test]
    fn bar_colours_and_names_follow_the_field_options() {
        let results = queries(vec![
            ("A", vec![regions(&["Nord"]), numbers("Umsatz", &[10.0])]),
            ("B", vec![regions(&["Nord"]), numbers("Kosten", &[4.0])]),
        ]);
        let mut out = panel("p", "bar", "Regionen", Content::Results(results));
        out.options = json!({ "stacking": "percent", "showValues": true });
        out.field_config = json!({
            "defaults": { "color": "chart-5" },
            "overrides": [
                { "matcher": { "type": "name", "value": "Kosten" }, "properties": { "color": "#ff8000", "displayName": "Ausgaben" } }
            ]
        });
        let Body::Bars(b) = body(&out, chrono_tz::UTC, &EN) else { panic!("bars") };
        let series: Vec<(&str, Rgb)> = b.series.iter().map(|s| (s.name.as_str(), s.color)).collect();
        assert_eq!(series, [("Umsatz", PALETTE[4]), ("Ausgaben", (255, 128, 0))]);
        assert_eq!((b.stacking, b.show_values), (Stacking::Percent, true));
        // A lone series without a colour of its own is monochrome, as in the UI.
        let one = panel("p", "bar", "R", Content::Results(queries(vec![("A", vec![numbers("n", &[1.0])])])));
        let Body::Bars(b) = body(&one, chrono_tz::UTC, &EN) else { panic!("bars") };
        assert_eq!(b.series[0].color, look::MONO);
    }

    #[test]
    fn stacked_bars_pile_up_by_sign_and_to_a_hundred() {
        let series = |values: &[Option<f64>]| BarSeries {
            name: String::new(),
            values: values.to_vec(),
            color: TEXT,
            style: Style::default(),
        };
        let all = [series(&[Some(2.0), Some(1.0)]), series(&[Some(-1.0), None]), series(&[Some(6.0), Some(3.0)])];
        let none = bar_segments(&all, 2, Stacking::None);
        assert_eq!(none[1], [Some((0.0, -1.0)), None]);
        let normal = bar_segments(&all, 2, Stacking::Normal);
        assert_eq!(normal[0][0], Some((0.0, 2.0)));
        assert_eq!(normal[1][0], Some((0.0, -1.0)));
        assert_eq!(normal[2][0], Some((2.0, 8.0)));
        let percent = bar_segments(&all, 2, Stacking::Percent);
        assert_eq!(percent[0][1], Some((0.0, 25.0)));
        assert_eq!(percent[2][1], Some((25.0, 100.0)));
        let (from, to) = percent[2][0].unwrap();
        assert!((from - 200.0 / 9.0).abs() < 1e-9 && (to - 800.0 / 9.0).abs() < 1e-9, "{from} {to}");
    }

    #[test]
    fn a_report_draws_the_bars_of_every_query() {
        let results = queries(vec![
            ("A", vec![regions(&["Nord", "Süd"]), numbers("Umsatz", &[10.0, 20.0])]),
            ("B", vec![regions(&["Nord", "Süd"]), numbers("Kosten", &[4.0, 8.0])]),
            ("C", vec![regions(&["West"]), numbers("Gewinn", &[6.0])]),
        ]);
        let mut out = panel("p", "bar", "Regionen", Content::Results(results));
        out.options = json!({ "showValues": true });
        out.field_config = json!({ "overrides": [
            { "matcher": { "type": "name", "value": "Umsatz" }, "properties": { "color": "#102030" } },
            { "matcher": { "type": "regex", "value": "^Ko" }, "properties": { "color": "#405060" } },
            { "matcher": { "type": "name", "value": "Gewinn" }, "properties": { "color": "#708090" } }
        ] });
        let (rendered, text) = render_all(vec![out], ReportLanguage::De);
        for expected in ["Umsatz", "Kosten", "Gewinn", "Nord", "West"] {
            assert!(text.contains(expected), "{expected} missing in {text}");
        }
        // Each query's colour is set for its bars and its legend entry: two bars and one key for
        // Umsatz and Kosten, one bar and one key for Gewinn.
        let colors = fill_colors(&rendered.bytes);
        let count = |c: Rgb| colors.iter().filter(|x| **x == c).count();
        assert_eq!(
            (count((0x10, 0x20, 0x30)), count((0x40, 0x50, 0x60)), count((0x70, 0x80, 0x90))),
            (3, 3, 2),
            "{colors:?}"
        );
    }

    #[test]
    fn cut_bars_keep_the_categories_of_every_query() {
        let many: Vec<String> = (0..30).map(|i| format!("K{i:02}")).collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        let results = queries(vec![
            ("A", vec![regions(&many), numbers("a", &[1.0; 30])]),
            ("B", vec![regions(&["K01", "Neu"]), numbers("b", &[2.0, 3.0])]),
        ]);
        let mut out = panel("p", "bar", "Viele", Content::Results(results));
        crate::reports::gather::trim(&mut out);
        let Content::Results(r) = &out.content else { unreachable!() };
        assert_eq!(r.totals[BAR_CATEGORIES], 31);
        // B keeps its row of a drawn category and drops the one beyond the cut.
        assert_eq!((r.frames[0].frame.rows(), r.frames[1].frame.rows()), (MAX_BARS, 1));
        let Body::Bars(b) = body(&out, chrono_tz::UTC, &EN) else { panic!("bars") };
        assert_eq!((b.categories.len(), b.more), (MAX_BARS, 7));
        assert_eq!(b.series[1].values[1], Some(2.0));
    }

    #[test]
    fn a_pie_takes_slices_from_every_query() {
        let results = queries(vec![
            ("A", vec![regions(&["Nord", "Süd"]), numbers("Umsatz", &[30.0, 10.0])]),
            ("B", vec![regions(&["Nord", "Ost"]), numbers("Umsatz", &[20.0, -5.0])]),
            ("C", vec![numbers("Lager", &[1.0, 40.0])]),
        ]);
        let mut out = panel("p", "piechart", "Anteile", Content::Results(results));
        out.options = json!({ "reducer": "max" });
        out.field_config = json!({ "overrides": [
            { "matcher": { "type": "name", "value": "Süd" }, "properties": { "color": "critical" } }
        ] });
        let Body::Pie { slices, donut } = body(&out, chrono_tz::UTC, &EN) else { panic!("a pie") };
        let got: Vec<(&str, f64)> = slices.iter().map(|s| (s.name.as_str(), s.value)).collect();
        assert_eq!(got, [("Nord (A)", 30.0), ("Süd", 10.0), ("Nord (B)", 20.0), ("Lager", 40.0)]);
        assert_eq!(slices[1].color, look::color_of("critical").unwrap());
        assert_eq!((slices[0].color, slices[2].color, donut), (PALETTE[0], PALETTE[2], false));
        // Trimmed for the PDF: the value-only result is reduced, the slices stay.
        crate::reports::gather::trim(&mut out);
        let Body::Pie { slices, .. } = body(&out, chrono_tz::UTC, &EN) else { panic!("a pie") };
        assert_eq!(slices.len(), 4);
        let (_, text) = render_all(vec![out], ReportLanguage::En);
        assert!(text.contains("Nord(B)") && text.contains("Lager") && text.contains("40%"), "{text}");
    }

    #[test]
    fn a_table_panel_shows_every_query() {
        let results = queries(vec![
            ("A", vec![regions(&["Nord"]), numbers("Umsatz", &[1.0])]),
            ("B", vec![regions(&["Süd"]), numbers("Kosten", &[2.0])]),
        ]);
        let (_, text) =
            render_all(vec![panel("p", "table", "Tabellen", Content::Results(results))], ReportLanguage::En);
        for expected in ["Nord", "Umsatz", "Süd", "Kosten"] {
            assert!(text.contains(expected), "{expected} missing in {text}");
        }
    }

    #[test]
    fn time_series_take_their_colours_and_names_from_the_field_options() {
        let mut out = panel("p", "timeseries", "Bestand", Content::Results(series()));
        out.field_config = json!({ "overrides": [
            { "matcher": { "type": "name", "value": "Lager Süd" }, "properties": { "color": "#00aa00", "displayName": "Süden" } }
        ] });
        let Body::Lines { series, .. } = body(&out, chrono_tz::UTC, &EN) else { panic!("lines") };
        let got: Vec<(&str, Rgb)> = series.iter().map(|s| (s.name.as_str(), s.color)).collect();
        assert_eq!(got, [("Lager Nord", PALETTE[0]), ("Süden", (0, 0xaa, 0))]);
    }

    #[test]
    fn stacks_count_every_series_and_draw_the_first_eight() {
        let fields: Vec<Field> = std::iter::once(regions(&["Nord", "Süd"]))
            .chain((0..10).map(|i| numbers(&format!("s{i}"), &[1.0, f64::from(i)])))
            .collect();
        let mut out = panel("p", "bar", "Zehn", Content::Results(queries(vec![("A", fields)])));
        out.options = json!({ "stacking": "percent" });
        let Body::Bars(b) = body(&out, chrono_tz::UTC, &EN) else { panic!("bars") };
        assert_eq!((b.series.len(), b.drawn().len(), b.more_series), (10, MAX_SERIES, 2));
        // Shares are of all ten series: the first eight of "Nord" make 80 %, not 100 %.
        let segments = bar_segments(&b.series, 2, Stacking::Percent);
        assert!((segments[7][0].unwrap().1 - 80.0).abs() < 1e-9, "{:?}", segments[7][0]);
        assert!((segments[9][0].unwrap().1 - 100.0).abs() < 1e-9);
        let (_, text) = render_all(vec![out], ReportLanguage::En);
        assert!(text.contains("2moreseriesnotshown"), "{text}");
    }

    #[test]
    fn unusual_bars_render_without_a_panic() {
        let cases: Vec<(&str, Value, Results)> = vec![
            (
                "percent with a negative value",
                json!({ "stacking": "percent", "showValues": true }),
                queries(vec![(
                    "A",
                    vec![regions(&["Nord", "Süd"]), numbers("a", &[5.0, -2.0]), numbers("b", &[-5.0, 0.0])],
                )]),
            ),
            (
                "normal with a negative value",
                json!({ "stacking": "normal", "showValues": true }),
                queries(vec![("A", vec![regions(&["Nord"]), numbers("a", &[-3.0]), numbers("b", &[4.0])])]),
            ),
            ("zero rows", json!({ "showValues": true }), queries(vec![("A", vec![regions(&[]), numbers("a", &[])])])),
            (
                "a duplicate category",
                json!({}),
                queries(vec![("A", vec![regions(&["Nord", "Nord"]), numbers("a", &[1.0, 2.0])])]),
            ),
            (
                "an all-None series",
                json!({ "stacking": "percent", "showValues": true }),
                queries(vec![(
                    "A",
                    vec![regions(&["Nord", "Süd"]), field("leer", FieldType::Number, vec![Value::Null, Value::Null])],
                )]),
            ),
        ];
        for (name, options, results) in cases {
            let mut out = panel("p", "bar", name, Content::Results(results));
            out.options = options;
            let Body::Bars(b) = body(&out, chrono_tz::UTC, &EN) else { panic!("{name}: bars") };
            if name == "a duplicate category" {
                assert_eq!(b.categories, ["Nord", "Nord"]);
                assert_eq!(b.series[0].values, [Some(1.0), Some(2.0)]);
            }
            let (_, text) = render_all(vec![out], ReportLanguage::En);
            assert!(text.contains(&name.replace(' ', "")), "{name}: {text}");
        }
    }

    #[test]
    fn values_that_do_not_fit_are_counted_under_the_bars() {
        let names: Vec<String> = (0..MAX_BARS).map(|i| format!("K{i}")).collect();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        let fields =
            vec![regions(&names), numbers("a", &[1_234_567.0; MAX_BARS]), numbers("b", &[7_654_321.0; MAX_BARS])];
        let mut out = panel("p", "bar", "Eng", Content::Results(queries(vec![("A", fields)])));
        out.options = json!({ "showValues": true });
        let (_, text) = render_all(vec![out], ReportLanguage::En);
        assert!(text.contains(&format!("{}valuesdonotfitattheirbars", 2 * MAX_BARS)), "{text}");
    }

    /// How far down each page its cards, lines and texts reach, in points from its lower edge: the
    /// background and the footer's own line left out.
    fn lowest_marks(bytes: &[u8]) -> Vec<f32> {
        type Matrix = [f32; 6];
        fn times(a: Matrix, b: Matrix) -> Matrix {
            [
                a[0] * b[0] + a[1] * b[2],
                a[0] * b[1] + a[1] * b[3],
                a[2] * b[0] + a[3] * b[2],
                a[2] * b[1] + a[3] * b[3],
                a[4] * b[0] + a[5] * b[2] + b[4],
                a[4] * b[1] + a[5] * b[3] + b[5],
            ]
        }
        const ONE: Matrix = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
        let doc = lopdf::Document::load_mem(bytes).expect("a valid PDF file");
        let mut out = Vec::new();
        for page in doc.get_pages().values() {
            let (mut ctm, mut kept, mut marks) = (ONE, Vec::new(), Vec::new());
            for op in doc.get_and_decode_page_content(*page).expect("the page's content").operations {
                let n: Vec<f32> = op.operands.iter().filter_map(|o| o.as_float().ok()).collect();
                let at = |x: f32, y: f32| ctm[1] * x + ctm[3] * y + ctm[5];
                match (op.operator.as_str(), &n[..]) {
                    ("q", _) => kept.push(ctm),
                    ("Q", _) => ctm = kept.pop().expect("a kept state"),
                    ("cm", &[a, b, c, d, e, f]) => ctm = times([a, b, c, d, e, f], ctm),
                    ("m" | "l", &[x, y]) => marks.push(at(x, y)),
                    ("c", &[.., x, y]) => marks.push(at(x, y)),
                    ("re", &[x, y, w, h]) => marks.extend([at(x, y), at(x + w, y + h)]),
                    ("Tm", &[.., x, y]) => marks.push(at(x, y)),
                    _ => {}
                }
            }
            let footer = MARGIN - 6.0;
            assert!(marks.iter().any(|y| (y - footer).abs() < 0.5), "the footer's line: {marks:?}");
            let cards = marks.into_iter().filter(|y| *y > 0.5 && (y - footer).abs() >= 0.5);
            out.push(cards.fold(PAGE_H, f32::min));
        }
        out
    }

    fn wide_frame(rows: usize) -> Results {
        frame(vec![
            field("Region", FieldType::String, (0..rows).map(|i| json!(format!("Region{i:02}"))).collect()),
            field("Umsatz", FieldType::Number, (0..rows).map(|i| json!(i)).collect()),
        ])
    }

    /// The first card of a report stands under the cover, where a full table does not fit: it goes
    /// on over the page, with every row, and nothing reaches into the footer.
    #[test]
    fn a_full_table_under_the_cover_goes_on_on_the_next_page() {
        let table = || panel("p", "table", "Umsatztabelle", Content::Results(wide_frame(40)));
        let (rendered, text) = render_all(vec![table()], ReportLanguage::De);
        assert_eq!(rendered.pages, 2);
        for i in 0..MAX_TABLE_ROWS {
            assert_eq!(text.matches(&format!("Region{i:02}")).count(), 1, "row {i} once in {text}");
        }
        assert!(!text.contains("Region25"), "{text}");
        assert_eq!(text.matches("15weitereZeilen").count(), 1, "{text}");
        assert!(text.contains("Umsatztabelle(Fortsetzung)"), "{text}");
        assert_eq!(text.matches("RegionUmsatz").count(), 2, "a header on both pages: {text}");

        // Behind another card it goes to a page of its own, whole.
        let short = panel("a", "table", "Kurz", Content::Results(wide_frame(2)));
        let (rendered, text) = render_all(vec![short, table()], ReportLanguage::De);
        assert_eq!(rendered.pages, 2);
        assert!(!text.contains("Fortsetzung"), "{text}");
    }

    #[test]
    fn no_card_reaches_into_the_footer() {
        let documents = |count: usize| {
            let mut out = documents();
            out.documents[0].1.documents = (0..count)
                .map(|i| OrderedJson::from_text(format!(r#"{{"nummer": {i}, "ort": "Köln"}}"#)).unwrap())
                .collect();
            out
        };
        let several = || queries(vec![("A", many(30)), ("B", many(30)), ("C", many(30))]);
        fn many(rows: usize) -> Vec<Field> {
            vec![numbers("n", &(0..rows).map(|i| i as f64).collect::<Vec<_>>())]
        }
        type Case = (&'static str, Box<dyn Fn() -> PanelOut>);
        let mut cases: Vec<Case> = vec![
            ("several tables", Box::new(move || panel("p", "table", "Drei", Content::Results(several())))),
            ("documents", Box::new(move || panel("p", "documents", "Bestellungen", Content::Results(documents(20))))),
            ("a type drawn as a table", Box::new(|| panel("p", "heatmap", "Karte", Content::Results(wide_frame(40))))),
            ("a graph", Box::new(|| panel("p", "network", "Lieferkette", Content::Results(graph())))),
            ("lines", Box::new(|| panel("p", "timeseries", "Bestand", Content::Results(series())))),
        ];
        // Around the number of rows that just fits under the cover.
        for rows in 14..=MAX_TABLE_ROWS + 1 {
            cases.push((
                "a table",
                Box::new(move || panel("p", "table", "Umsatztabelle", Content::Results(wide_frame(rows)))),
            ));
            // With what is said about its values.
            let notes = ["values.hourly_avg", "values.approximate"];
            let noted = move || Results { value_notes: notes.to_vec(), ..wide_frame(rows) };
            cases.push((
                "a table with notes",
                Box::new(move || panel("p", "table", "Umsatztabelle", Content::Results(noted()))),
            ));
        }
        for (what, first) in cases {
            for before in [0, 1, 6] {
                let mut panels: Vec<PanelOut> =
                    (0..before).map(|_| panel("a", "text", "Notiz", Content::Text("Kurz.".into()))).collect();
                panels.push(first());
                let (rendered, _) = render_all(panels, ReportLanguage::De);
                for (page, y) in lowest_marks(&rendered.bytes).into_iter().enumerate() {
                    assert!(
                        y >= MARGIN + FOOTER - 0.5,
                        "{what} behind {before} cards reaches down to {y} on page {}",
                        page + 1
                    );
                }
            }
        }
    }

    #[test]
    fn tables_that_do_not_fit_the_card_are_counted() {
        fn big(name: &str) -> (&str, Vec<Field>) {
            (name, vec![numbers("n", &(0..30).map(f64::from).collect::<Vec<_>>())])
        }
        let out = panel("p", "heatmap", "Drei", Content::Results(queries(vec![big("A"), big("B"), big("C")])));
        let (_, text) = render_all(vec![out], ReportLanguage::En);
        assert!(text.contains("1moreresultsnotshown"), "{text}");
    }

    #[test]
    fn pie_slices_take_their_value_colours_first() {
        let results =
            queries(vec![("A", vec![regions(&["Nord", "Süd", "Ost"]), numbers("Umsatz", &[10.0, 90.0, 5.0])])]);
        let mut out = panel("p", "piechart", "Anteile", Content::Results(results));
        out.field_config = json!({
            "defaults": { "thresholds": { "mode": "absolute", "steps": [{ "value": null, "tone": "ok" }, { "value": 50, "tone": "critical" }] } },
            "overrides": [{ "matcher": { "type": "name", "value": "Ost" }, "properties": { "thresholds": null, "color": "#abcdef" } }]
        });
        let Body::Pie { slices, .. } = body(&out, chrono_tz::UTC, &EN) else { panic!("a pie") };
        let colors: Vec<Rgb> = slices.iter().map(|s| s.color).collect();
        assert_eq!(colors, [look::color_of("ok").unwrap(), look::color_of("critical").unwrap(), (0xab, 0xcd, 0xef)]);
    }
}
