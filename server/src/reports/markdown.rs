//! The Markdown of a text panel, read for the PDF as the UI reads it for the dashboard
//! (`ui/src/panels/text/markdown.tsx`): headings, paragraphs, strong, emphasis, code, lists,
//! quotes, rules, tables, links and escapes. What the UI shows as text stays text here too, raw
//! HTML included. A link becomes its label: a report holds no link into Kalzit.
//!
//! Reading takes time in proportion to the text: every mark looks for its end within a fixed
//! number of characters, and quotes within quotes are read `MAX_QUOTES` deep.

use std::cell::Cell;
use std::collections::BTreeMap;

/// Quotes within quotes that are read as such; deeper ones stay in the innermost one.
const MAX_QUOTES: usize = 6;
/// Characters the values of variables may add to the text of one panel.
const MAX_FILLED_CHARS: usize = 20_000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Style {
    pub strong: bool,
    pub em: bool,
    pub code: bool,
}

/// Text in one style.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Span {
    pub text: String,
    pub style: Style,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Block {
    Heading { level: usize, content: Vec<Span> },
    Paragraph(Vec<Span>),
    Code(String),
    List { ordered: bool, items: Vec<Vec<Span>> },
    Quote(Vec<Block>),
    Table { head: Vec<Vec<Span>>, rows: Vec<Vec<Vec<Span>>> },
    Rule,
}

/// The dashboard's variables as text, filled in for `$name`, `${name}` and `[[name]]`. A value
/// goes into text that is already read, so it never adds a mark of its own.
pub struct Fill {
    values: BTreeMap<String, String>,
    /// Characters values may still add to the panel's text.
    left: Cell<usize>,
    /// Places in it where a value found no room.
    cut: Cell<usize>,
}

impl Fill {
    pub fn new(values: BTreeMap<String, String>) -> Self {
        Self { values, left: Cell::new(MAX_FILLED_CHARS), cut: Cell::new(0) }
    }

    /// Starts the text of the next panel, which has the whole room for values again.
    pub fn start(&self) {
        self.left.set(MAX_FILLED_CHARS);
        self.cut.set(0);
    }

    /// The places since `start` that show "…" instead of a value.
    pub fn cut(&self) -> usize {
        self.cut.get()
    }

    /// `text` with the variables it names; names the dashboard does not have stay as they are.
    pub fn text(&self, text: &str) -> String {
        let mut out = String::with_capacity(text.len());
        let mut rest = text;
        while let Some(at) = rest.find(['$', '[']) {
            out.push_str(&rest[..at]);
            rest = &rest[at..];
            let (name, len) = variable_at(rest).unwrap_or(("", 0));
            match self.values.get(name) {
                Some(value) if len > 0 => {
                    let chars = value.chars().count();
                    if chars <= self.left.get() {
                        self.left.set(self.left.get() - chars);
                        out.push_str(value);
                    } else {
                        self.cut.set(self.cut.get() + 1);
                        out.push('…');
                    }
                    rest = &rest[len..];
                }
                // One character on: `$` and `[` take one byte. An unknown `${name}` is kept whole.
                _ => {
                    let keep = len.max(1);
                    out.push_str(&rest[..keep]);
                    rest = &rest[keep..];
                }
            }
        }
        out.push_str(rest);
        out
    }
}

/// The variable `text` starts with, and the bytes it takes.
fn variable_at(text: &str) -> Option<(&str, usize)> {
    let named = |open: &str, close: &str| {
        let inner = text.strip_prefix(open)?;
        let len = inner.bytes().take_while(|b| b.is_ascii_alphanumeric() || *b == b'_').count();
        (len > 0 && inner[len..].starts_with(close)).then(|| (&inner[..len], open.len() + len + close.len()))
    };
    named("${", "}").or_else(|| named("[[", "]]")).or_else(|| named("$", ""))
}

/// The blocks of `source`.
pub fn blocks(source: &str, fill: &Fill) -> Vec<Block> {
    let source = source.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = source.split('\n').collect();
    blocks_of(&lines, fill, 0)
}

fn blocks_of(lines: &[&str], fill: &Fill, quotes: usize) -> Vec<Block> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if line.trim().is_empty() {
            i += 1;
        } else if let Some(mark) = fence(line) {
            i += 1;
            let start = i;
            while i < lines.len() && !lines[i].trim().starts_with(mark) {
                i += 1;
            }
            out.push(Block::Code(fill.text(&lines[start..i].join("\n"))));
            i += 1;
        } else if let Some((level, text)) = heading(line) {
            out.push(Block::Heading { level, content: inline(text, fill) });
            i += 1;
        } else if is_rule(line) {
            out.push(Block::Rule);
            i += 1;
        } else if quotes < MAX_QUOTES && line.trim_start().starts_with('>') {
            let mut quoted = Vec::new();
            while let Some(inner) = lines.get(i).and_then(|l| l.trim_start().strip_prefix('>')) {
                quoted.push(inner.strip_prefix([' ', '\t']).unwrap_or(inner));
                i += 1;
            }
            out.push(Block::Quote(blocks_of(&quoted, fill, quotes + 1)));
        } else if bullet(line).is_some() {
            let ordered = line.trim_start().starts_with(|c: char| c.is_ascii_digit());
            let mut items = Vec::new();
            while let Some(item) = lines.get(i).and_then(|l| bullet(l)) {
                items.push(inline(item, fill));
                i += 1;
            }
            out.push(Block::List { ordered, items });
        } else if line.contains('|') && lines.get(i + 1).is_some_and(|l| is_table_rule(l)) {
            let head: Vec<Vec<Span>> = cells(line).map(|c| inline(c, fill)).collect();
            i += 2;
            let mut rows = Vec::new();
            while let Some(row) = lines.get(i).filter(|l| l.contains('|')) {
                rows.push(cells(row).take(head.len()).map(|c| inline(c, fill)).collect());
                i += 1;
            }
            out.push(Block::Table { head, rows });
        } else {
            // The first line is taken in any case (a lone "|", a quote too deep): nothing is lost.
            let mut paragraph = line_start(line.trim());
            i += 1;
            while i < lines.len() && !lines[i].trim().is_empty() && !starts_block(lines[i]) {
                paragraph.push(' ');
                paragraph.push_str(&line_start(lines[i].trim()));
                i += 1;
            }
            out.push(Block::Paragraph(inline(&paragraph, fill)));
        }
    }
    out
}

fn fence(line: &str) -> Option<&'static str> {
    ["```", "~~~"].into_iter().find(|mark| line.trim_start().starts_with(mark))
}

/// `# Title` with 1 to 6 marks; marks at the end are not part of the title.
fn heading(line: &str) -> Option<(usize, &str)> {
    let level = line.bytes().take_while(|b| *b == b'#').count();
    let rest = &line[level..];
    ((1..=6).contains(&level) && rest.starts_with(char::is_whitespace))
        .then(|| (level, rest.trim().trim_end_matches('#').trim_end()))
}

/// Three or more of one mark and nothing else: `---`, `* * *`.
fn is_rule(line: &str) -> bool {
    let mut marks = line.chars().filter(|c| !c.is_whitespace());
    let Some(first @ ('-' | '*' | '_')) = marks.next() else { return false };
    let mut count = 1;
    marks.all(|c| {
        count += 1;
        c == first
    }) && count >= 3
}

/// The text of a list entry: `- text`, `* text`, `+ text`, `1. text`, `1) text`.
fn bullet(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    let rest = if digits > 0 { line[digits..].strip_prefix(['.', ')']) } else { line.strip_prefix(['-', '*', '+']) };
    rest.filter(|r| r.starts_with(char::is_whitespace)).map(str::trim_start)
}

fn starts_block(line: &str) -> bool {
    let line = line.trim_start();
    fence(line).is_some() || line.starts_with('>') || heading(line).is_some() || bullet(line).is_some()
}

/// The line under a table's head: `|---|:--:|`.
fn is_table_rule(line: &str) -> bool {
    cells(line).all(|cell| {
        let dashes = cell.strip_prefix(':').unwrap_or(cell);
        let dashes = dashes.strip_suffix(':').unwrap_or(dashes);
        dashes.len() >= 3 && dashes.bytes().all(|b| b == b'-')
    })
}

fn cells(line: &str) -> impl Iterator<Item = &str> {
    let line = line.trim();
    let line = line.strip_prefix('|').unwrap_or(line);
    line.strip_suffix('|').unwrap_or(line).split('|').map(str::trim)
}

/// A paragraph's line without the escape of a mark that would start a block: `\#`, `\>`, `\-`,
/// `\+` at its start and `\.` or `\)` after leading digits. Of a run of backslashes before such a
/// mark two become one.
fn line_start(line: &str) -> String {
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    let marks: &[char] = if digits > 0 { &['.', ')'] } else { &['#', '>', '+', '-'] };
    let rest = line[digits..].trim_start_matches('\\');
    let run = line.len() - digits - rest.len();
    if run > 0 && rest.starts_with(marks) {
        format!("{}{}{rest}", &line[..digits], "\\".repeat(run / 2))
    } else {
        line.to_string()
    }
}

/// A line's text with its marks read.
fn inline(text: &str, fill: &Fill) -> Vec<Span> {
    let mut out = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    spans(&chars, Style::default(), fill, &mut out);
    out
}

/// Reads `c` into `out`. It calls itself for what stands within a mark, and a mark's content
/// never holds the same mark again, so it goes a few levels deep at most.
fn spans(c: &[char], style: Style, fill: &Fill, out: &mut Vec<Span>) {
    let mut push = |text: String, style: Style| {
        if !text.is_empty() {
            out.push(Span { text, style });
        }
    };
    let mut from = 0;
    let mut p = 0;
    while p < c.len() {
        let found = match c[p] {
            '`' => code_at(c, p).map(|(a, b, end)| (a, b, end, Style { code: true, ..style })),
            mark @ ('*' | '_') => strong_at(c, p, mark)
                .map(|(a, b, end)| (a, b, end, Style { strong: true, ..style }))
                .or_else(|| em_at(c, p, mark).map(|(a, b, end)| (a, b, end, Style { em: true, ..style }))),
            '[' => link_at(c, p).map(|(a, b, end)| (a, b, end, style)),
            '\\' => {
                // Before a mark of a line's text two backslashes become one, and an odd one left
                // over keeps the mark as text; every other run stays as typed.
                let run = c[p..].iter().take_while(|x| **x == '\\').count();
                let mark = c.get(p + run).copied().filter(|m| matches!(*m, '*' | '_' | '`' | '[' | ']'));
                if let Some(mark) = mark {
                    push(fill.text(&c[from..p].iter().collect::<String>()), style);
                    let mut shown = "\\".repeat(run / 2);
                    if run % 2 == 1 {
                        shown.push(mark);
                    }
                    push(shown, style);
                    p += run + run % 2;
                    from = p;
                } else {
                    p += run;
                }
                continue;
            }
            _ => None,
        };
        let Some((a, b, end, within)) = found else {
            p += 1;
            continue;
        };
        push(fill.text(&c[from..p].iter().collect::<String>()), style);
        if within.code && !style.code {
            push(fill.text(&c[a..b].iter().collect::<String>()), within);
        } else {
            let mut inner = Vec::new();
            spans(&c[a..b], within, fill, &mut inner);
            for span in inner {
                push(span.text, span.style);
            }
        }
        p = end;
        from = end;
    }
    push(fill.text(&c[from..].iter().collect::<String>()), style);
}

/// Code between runs of 1 to 10 backticks, at most 2,000 characters: where the content starts and
/// ends, and where the text goes on. One space on each side pads content with a backtick.
fn code_at(c: &[char], p: usize) -> Option<(usize, usize, usize)> {
    let run = c[p..].iter().take(10).take_while(|x| **x == '`').count();
    for n in (1..=run).rev() {
        let start = p + n;
        let last = (start + 2000).min(c.len().saturating_sub(n));
        for q in start..=last {
            if c[q..q + n].iter().all(|x| *x == '`') {
                let content = &c[start..q];
                let padded = content.len() > 2
                    && content.first() == Some(&' ')
                    && content.last() == Some(&' ')
                    && content.iter().any(|x| !x.is_whitespace());
                return Some(if padded { (start + 1, q - 1, q + n) } else { (start, q, q + n) });
            }
        }
    }
    None
}

/// Where `mark` comes next, at most `max` characters after `start`.
fn next_mark(c: &[char], start: usize, max: usize, mark: char) -> Option<usize> {
    c.get(start..)?.iter().take(max + 1).position(|x| *x == mark).map(|n| start + n)
}

fn strong_at(c: &[char], p: usize, mark: char) -> Option<(usize, usize, usize)> {
    if c.get(p + 1) != Some(&mark) {
        return None;
    }
    let end = next_mark(c, p + 2, 500, mark)?;
    (end > p + 2 && c.get(end + 1) == Some(&mark)).then_some((p + 2, end, end + 2))
}

fn em_at(c: &[char], p: usize, mark: char) -> Option<(usize, usize, usize)> {
    c.get(p + 1).filter(|first| **first != mark && !first.is_whitespace())?;
    let end = next_mark(c, p + 1, 500, mark)?;
    Some((p + 1, end, end + 1))
}

/// `[label](address)`: the label's place. The address may hold pairs of parentheses.
fn link_at(c: &[char], p: usize) -> Option<(usize, usize, usize)> {
    let end = next_mark(c, p + 1, 500, ']')?;
    if end == p + 1 || c.get(end + 1) != Some(&'(') {
        return None;
    }
    let start = end + 2;
    let mut q = start;
    let part = |x: char| !x.is_whitespace() && !matches!(x, '(' | ')');
    while q - start < 2000 {
        match *c.get(q)? {
            ')' if q > start => return Some((p + 1, end, q + 1)),
            '(' => {
                let inner = c[q + 1..].iter().take(200).take_while(|x| part(**x)).count();
                if c.get(q + 1 + inner) != Some(&')') {
                    return None;
                }
                q += inner + 2;
            }
            x if part(x) => q += 1,
            _ => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fill(values: &[(&str, &str)]) -> Fill {
        Fill::new(values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
    }

    /// The text with its styles written as tags, to compare in one line.
    fn tagged(spans: &[Span]) -> String {
        let one = |s: &Span| {
            let mut text = s.text.clone();
            for (on, tag) in [(s.style.code, "c"), (s.style.em, "i"), (s.style.strong, "b")] {
                if on {
                    text = format!("<{tag}>{text}</{tag}>");
                }
            }
            text
        };
        spans.iter().map(one).collect()
    }

    fn line(text: &str) -> String {
        tagged(&inline(text, &fill(&[])))
    }

    #[test]
    fn marks_within_a_line() {
        for (source, expected) in [
            ("**fett** und *schräg*", "<b>fett</b> und <i>schräg</i>"),
            ("__fett__ und _schräg_", "<b>fett</b> und <i>schräg</i>"),
            ("**fett mit _schräg_ darin**", "<b>fett mit </b><b><i>schräg</i></b><b> darin</b>"),
            ("`a*b*c` und ``x`y``", "<c>a*b*c</c> und <c>x`y</c>"),
            ("[Müller & Söhne](https://example.com/a_(b))", "Müller & Söhne"),
            ("[**Handbuch**](/dashboards/1)!", "<b>Handbuch</b>!"),
            ("[Klick](javascript:alert(1))", "Klick"),
            // Marks without an end, and lone ones, stay text.
            ("2 * 3 ** 4", "2 * 3 ** 4"),
            ("**offen", "**offen"),
            ("[Liste] (nicht)", "[Liste] (nicht)"),
            ("[a](b c)", "[a](b c)"),
            // HTML is text, as in the UI.
            ("<b>x</b><script>alert(1)</script>", "<b>x</b><script>alert(1)</script>"),
            // Escapes.
            (r"\*kein\* \[Link\](x)", "*kein* [Link](x)"),
            (r"C:\Users\me", r"C:\Users\me"),
            (r"\\*schräg*", r"\<i>schräg</i>"),
        ] {
            assert_eq!(line(source), expected, "{source}");
        }
    }

    #[test]
    fn blocks_of_every_kind() {
        let source = "# Titel #\r\nErste Zeile\nzweite **Zeile**\n\n- a\n* b\n\n1. eins\n2) zwei\n\n> Zitat\n> > innen\n\n\
                      ```rust\nlet x = 1;\n  x\n```\n---\n| A | B |\n|---|:---:|\n| 1 | 2 | 3 |\n| 4 |\n####### sieben\n\\# Raute\n|";
        let got = blocks(source, &fill(&[]));
        let text = |s: &str| vec![Span { text: s.into(), style: Style::default() }];
        let strong = |s: &str| Span { text: s.into(), style: Style { strong: true, ..Style::default() } };
        assert_eq!(
            got,
            [
                Block::Heading { level: 1, content: text("Titel") },
                Block::Paragraph([text("Erste Zeile zweite "), vec![strong("Zeile")]].concat()),
                Block::List { ordered: false, items: vec![text("a"), text("b")] },
                Block::List { ordered: true, items: vec![text("eins"), text("zwei")] },
                Block::Quote(vec![
                    Block::Paragraph(text("Zitat")),
                    Block::Quote(vec![Block::Paragraph(text("innen"))]),
                ]),
                Block::Code("let x = 1;\n  x".into()),
                Block::Rule,
                Block::Table {
                    head: vec![text("A"), text("B")],
                    rows: vec![vec![text("1"), text("2")], vec![text("4")]],
                },
                Block::Paragraph(text("####### sieben # Raute |")),
            ]
        );
    }

    #[test]
    fn variables_fill_text_and_never_add_marks() {
        let f = fill(&[("region", "**Nord**, Süd"), ("n", "7")]);
        assert_eq!(f.text("$region ${n} [[n]] $unbekannt ${x} [a] $"), "**Nord**, Süd 7 7 $unbekannt ${x} [a] $");
        assert_eq!(tagged(&inline("*$region* `$n`", &f)), "<i>**Nord**, Süd</i> <c>7</c>");
        // A long value named many times does not grow the text without end.
        let long = fill(&[("v", &"x".repeat(15_000))]);
        assert!(long.text(&"$v ".repeat(1000)).chars().count() < 20_000);
        assert_eq!(long.cut(), 999);
    }

    #[test]
    fn hostile_text_is_read_in_bounded_time_and_depth() {
        let started = std::time::Instant::now();
        for source in [
            ">".repeat(20_000),
            "> ".repeat(10_000),
            "`".repeat(20_000),
            "[".repeat(20_000),
            "[a](".repeat(5_000),
            "[a]((".repeat(4_000),
            "*a ".repeat(6_000),
            "**a _b ".repeat(2_800),
            "`a``b```c".repeat(2_000),
            "\\".repeat(20_000),
            format!("{}\n{}\n{}", "|".repeat(6_000), "|---".repeat(1_500), "|".repeat(6_000)),
        ] {
            blocks(&source, &fill(&[]));
        }
        assert!(started.elapsed() < std::time::Duration::from_secs(20), "took {:?}", started.elapsed());
    }
}
