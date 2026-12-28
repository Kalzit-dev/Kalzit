//! A text panel in the PDF: its Markdown laid out as lines, in the fonts and sizes of the rest of
//! the file, so that a long text goes on over as many pages as it needs. Close to the UI's text
//! panel, with its own limits: there is one typeface (code stands on a tint in it, emphasis is
//! slanted), and a link is its label.

use std::ops::Range;

use krilla::geom::Transform;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use super::{
    BORDER, Fonts, GRID, LINE_H, MAX_PANEL_TEXT_CHARS, MUTED, Pen, Rgb, TEXT, Weight, Words, clean, rect_path,
};
use crate::reports::markdown::{self, Block, Fill, Span, Style};

/// Lines of a text panel a report draws; what is left is counted under them.
pub(super) const MAX_TEXT_LINES: usize = 300;

const SIZE: f32 = 9.5;
const HEADING_SIZE: f32 = 11.0;
/// Tables and code, a step smaller, as in the UI.
const SMALL: f32 = 8.5;
const NOTE_SIZE: f32 = 8.0;
/// Between two blocks, and below a heading.
const BLOCK_GAP: f32 = 7.0;
const HEADING_GAP: f32 = 3.0;
const ITEM_GAP: f32 = 2.0;
/// Inside a quote or a code block.
const BOX_PAD: f32 = 7.0;
const INDENT: f32 = 14.0;
const CELL_PAD: f32 = 4.0;
/// As many columns as fit at this width each.
const MIN_COLUMN: f32 = 48.0;
/// Characters of one piece that are measured at once; more never fit on a line.
const MAX_MEASURED: usize = 512;

/// Text in one style at its place on a line.
struct Piece {
    x: f32,
    w: f32,
    text: String,
    size: f32,
    weight: Weight,
    color: Rgb,
    em: bool,
    /// Code within a line stands on a tint.
    code: bool,
}

#[derive(Default)]
struct Line {
    /// Room above it, left out at the top of a page.
    gap: f32,
    height: f32,
    pieces: Vec<Piece>,
    /// A thin line at its foot: where it starts and how wide it is.
    rule: Option<(f32, f32)>,
    /// The tinted boxes it stands in.
    boxes: Vec<usize>,
    /// Stays on a page with the next line where it can.
    keep: bool,
}

/// How text is set where nothing marks it.
#[derive(Clone, Copy)]
struct Face {
    size: f32,
    weight: Weight,
    color: Rgb,
}

pub(super) struct TextLayout {
    lines: Vec<Line>,
    /// The tinted boxes behind lines: where they start and how wide they are.
    boxes: Vec<(f32, f32)>,
}

impl TextLayout {
    /// `source` in lines of at most `w`; `plain` text keeps its own lines and spaces.
    pub fn new(fonts: &Fonts, source: &str, plain: bool, fill: &Fill, w: f32, words: &Words) -> Self {
        fill.start();
        // Letters and their accents as one character each ("ä", not "a" and two dots).
        let mut chars = source.chars();
        let source: String = chars.by_ref().take(MAX_PANEL_TEXT_CHARS).nfc().collect();
        let cut = chars.as_str().lines().filter(|l| !l.trim().is_empty()).count();
        let mut flow = Flow { fonts, lines: Vec::new(), boxes: Vec::new(), open: Vec::new(), gap: 0.0, words };
        let face = Face { size: SIZE, weight: Weight::Regular, color: TEXT };
        if plain {
            flow.kept_lines(&fill.text(&source.replace("\r\n", "\n").replace('\r', "\n")), face, 0.0, w);
        } else {
            flow.blocks(&markdown::blocks(&source, fill), face, 0.0, w);
        }
        let Flow { mut lines, boxes, .. } = flow;
        let over = lines.iter().skip(MAX_TEXT_LINES).filter(|l| !l.pieces.is_empty()).count();
        lines.truncate(MAX_TEXT_LINES);
        if over + cut > 0 {
            lines.push(note(fonts, format!("{} {}", over + cut, words.more_text)));
        }
        if fill.cut() > 0 {
            let text = if fill.cut() == 1 { words.long_values.0 } else { words.long_values.1 };
            lines.push(note(fonts, format!("{} {text}", fill.cut())));
        }
        Self { lines, boxes }
    }

    pub fn len(&self) -> usize {
        self.lines.len()
    }

    /// The height of some of the lines, standing together at the top of a card.
    pub fn height(&self, range: Range<usize>) -> f32 {
        let gaps: f32 = self.lines[range.clone()].iter().skip(1).map(|l| l.gap).sum();
        gaps + self.lines[range].iter().map(|l| l.height).sum::<f32>()
    }

    /// The end of the lines from `start` that go into `room` together, one at least. A heading
    /// stays with what follows, and no paragraph leaves a single line behind, where that is
    /// possible.
    pub fn split(&self, start: usize, room: f32) -> usize {
        let mut end = start;
        let mut used = 0.0;
        while let Some(line) = self.lines.get(end) {
            let need = line.height + if end > start { line.gap } else { 0.0 };
            if end > start && used + need > room {
                break;
            }
            used += need;
            end += 1;
        }
        if end == self.lines.len() {
            return end;
        }
        let cut = (start + 1..=end).rev().find(|cut| !self.lines[cut - 1].keep);
        cut.unwrap_or(end)
    }

    /// Draws some of the lines with their top left corner at `x` and `y`.
    pub fn draw(&self, pen: &mut Pen<'_, '_>, range: Range<usize>, x: f32, y: f32) {
        let mut tops = Vec::with_capacity(range.len());
        let mut top = y;
        for (n, line) in self.lines[range.clone()].iter().enumerate() {
            top += if n > 0 { line.gap } else { 0.0 };
            tops.push(top);
            top += line.height;
        }
        let lines = &self.lines[range];
        // Each box once, behind all of its lines here; one inside another comes after it.
        for (id, (bx, bw)) in self.boxes.iter().enumerate() {
            let Some(first) = lines.iter().position(|l| l.boxes.contains(&id)) else { continue };
            let last = lines.iter().rposition(|l| l.boxes.contains(&id)).unwrap_or(first);
            let h = tops[last] + lines[last].height - tops[first];
            pen.fill_path(rect_path(x + bx, tops[first], *bw, h, 4.0), GRID);
        }
        for (line, top) in lines.iter().zip(tops) {
            for piece in &line.pieces {
                // The text stands in the middle of its line.
                let base = top + line.height / 2.0 + piece.size * 0.35;
                let px = x + piece.x;
                if piece.code {
                    let h = piece.size * 1.3;
                    pen.fill_path(rect_path(px - 1.5, base - piece.size, piece.w + 3.0, h, 2.0), GRID);
                }
                if piece.em {
                    // The font has no italic: the letters lean to the right about their baseline.
                    pen.s.push_transform(&Transform::from_row(1.0, 0.0, -0.2, 1.0, 0.2 * base, 0.0));
                }
                pen.text(px, base, piece.size, piece.weight, piece.color, &piece.text);
                if piece.em {
                    pen.s.pop();
                }
            }
            if let Some((rx, rw)) = line.rule {
                pen.line(x + rx, top + line.height, x + rx + rw, top + line.height, BORDER, 0.75);
            }
        }
    }

    /// The text of some of the lines.
    #[cfg(test)]
    pub fn text(&self, range: Range<usize>) -> Vec<String> {
        self.lines[range].iter().map(|l| l.pieces.iter().map(|p| p.text.as_str()).collect()).collect()
    }

    /// How far to the right its text goes.
    #[cfg(test)]
    pub fn right(&self) -> f32 {
        self.lines.iter().flat_map(|l| &l.pieces).map(|p| p.x + p.w).fold(0.0, f32::max)
    }
}

/// What the PDF leaves out, said in a line of its own.
fn note(fonts: &Fonts, text: String) -> Line {
    let w = fonts.width(&text, NOTE_SIZE, Weight::Regular);
    let piece =
        Piece { x: 0.0, w, text, size: NOTE_SIZE, weight: Weight::Regular, color: MUTED, em: false, code: false };
    Line { gap: HEADING_GAP, height: LINE_H, pieces: vec![piece], ..Line::default() }
}

/// The lines as they are laid out, from the top.
struct Flow<'f> {
    fonts: &'f Fonts,
    words: &'f Words,
    lines: Vec<Line>,
    boxes: Vec<(f32, f32)>,
    /// The boxes the next line stands in.
    open: Vec<usize>,
    /// Room above the next line.
    gap: f32,
}

impl Flow<'_> {
    fn push(&mut self, mut line: Line) {
        line.gap += std::mem::take(&mut self.gap);
        line.boxes.clone_from(&self.open);
        self.lines.push(line);
    }

    fn blocks(&mut self, blocks: &[Block], face: Face, x: f32, w: f32) {
        for (n, block) in blocks.iter().enumerate() {
            if n > 0 && self.gap == 0.0 {
                self.gap = BLOCK_GAP;
            }
            match block {
                Block::Heading { level, content } => {
                    let size = if *level <= 2 { HEADING_SIZE } else { SIZE };
                    let from = self.lines.len();
                    self.text(content, Face { size, weight: Weight::Semibold, ..face }, x, w);
                    for line in &mut self.lines[from..] {
                        line.keep = true;
                    }
                    self.gap = HEADING_GAP;
                }
                Block::Paragraph(content) => self.text(content, face, x, w),
                Block::Code(text) => {
                    let small = Face { size: SMALL, color: TEXT, ..face };
                    self.boxed(x, w, |flow| flow.kept_lines(text, small, x + BOX_PAD, w - 2.0 * BOX_PAD));
                }
                Block::Quote(inner) => {
                    let quiet = Face { color: MUTED, ..face };
                    self.boxed(x, w, |flow| flow.blocks(inner, quiet, x + BOX_PAD, w - 2.0 * BOX_PAD));
                }
                Block::List { ordered, items } => self.list(*ordered, items, face, x, w),
                Block::Table { head, rows } => self.table(head, rows, face, x, w),
                Block::Rule => {
                    self.push(Line { height: 1.0, rule: Some((x, w)), ..Line::default() });
                }
            }
        }
    }

    /// Lines on a tint, with room above and below them.
    fn boxed(&mut self, x: f32, w: f32, inner: impl FnOnce(&mut Self)) {
        self.boxes.push((x, w));
        self.open.push(self.boxes.len() - 1);
        self.push(Line { height: BOX_PAD - 2.0, keep: true, ..Line::default() });
        inner(self);
        self.gap = 0.0;
        if let Some(last) = self.lines.last_mut() {
            last.keep = true;
        }
        self.push(Line { height: BOX_PAD - 2.0, ..Line::default() });
        self.open.pop();
    }

    /// Text that flows: its lines, with the first two and the last two together.
    fn text(&mut self, content: &[Span], face: Face, x: f32, w: f32) {
        let lines = self.wrap(content, face, w);
        let count = lines.len();
        for (n, mut pieces) in lines.into_iter().enumerate() {
            for piece in &mut pieces {
                piece.x += x;
            }
            let keep = count > 1 && (n == 0 || n + 2 == count);
            self.push(Line { height: line_height(face.size), pieces, keep, ..Line::default() });
        }
    }

    /// Text whose own lines and spaces stay: code, and a panel in plain text.
    fn kept_lines(&mut self, text: &str, face: Face, x: f32, w: f32) {
        for line in text.split('\n') {
            let chars: Vec<char> = clean(&line.replace('\t', "    ")).chars().collect();
            let mut rest = chars.as_slice();
            loop {
                let mut n = self.prefix(rest, face.size, face.weight, w).max(1).min(rest.len());
                if n < rest.len() {
                    // After a space where there is one, but not right behind the indentation.
                    let indent = rest.iter().take_while(|c| **c == ' ').count();
                    if let Some(space) = rest[..n].iter().rposition(|c| *c == ' ').filter(|at| *at >= indent) {
                        n = space + 1;
                    }
                }
                let text: String = rest[..n].iter().collect();
                let w = self.fonts.width(&text, face.size, face.weight);
                let Face { size, weight, color } = face;
                let piece = Piece { x, w, text, size, weight, color, em: false, code: false };
                self.push(Line { height: line_height(size), pieces: vec![piece], ..Line::default() });
                rest = &rest[n..];
                if rest.is_empty() {
                    break;
                }
            }
        }
    }

    fn list(&mut self, ordered: bool, items: &[Vec<Span>], face: Face, x: f32, w: f32) {
        let marker = |n: usize| if ordered { format!("{}.", n + 1) } else { "•".to_string() };
        let widest = self.fonts.width(&marker(items.len().saturating_sub(1)), face.size, face.weight);
        let indent = INDENT.max(widest + 5.0);
        for (n, item) in items.iter().enumerate() {
            if n > 0 {
                self.gap = ITEM_GAP;
            }
            let from = self.lines.len();
            self.text(item, face, x + indent, w - indent);
            if self.lines.len() == from {
                self.push(Line { height: line_height(face.size), ..Line::default() });
            }
            let text = marker(n);
            let mw = self.fonts.width(&text, face.size, face.weight);
            let Face { size, weight, .. } = face;
            let at = x + indent - 5.0 - mw;
            let piece = Piece { x: at, w: mw, text, size, weight, color: MUTED, em: false, code: false };
            self.lines[from].pieces.insert(0, piece);
        }
    }

    fn table(&mut self, head: &[Vec<Span>], rows: &[Vec<Vec<Span>>], face: Face, x: f32, w: f32) {
        let columns = head.len().min(((w / MIN_COLUMN) as usize).max(1));
        let body = Face { size: SMALL, ..face };
        let bold = Face { weight: Weight::Semibold, ..body };
        // A column is as wide as its longest cell where all fit; otherwise the wide ones share
        // what the narrow ones leave.
        let mut wants = vec![0.0f32; columns];
        for (row, face) in std::iter::once((head, bold)).chain(rows.iter().map(|r| (r.as_slice(), body))) {
            for (want, cell) in wants.iter_mut().zip(row) {
                let line = self.wrap(cell, face, f32::MAX);
                let width = line.iter().flatten().map(|p| p.x + p.w).fold(0.0, f32::max);
                *want = want.max(width + 2.0 * CELL_PAD + 1.0);
            }
        }
        let widths = shared_widths(&wants, w);
        let total: f32 = widths.iter().sum();
        for (n, (row, face)) in
            std::iter::once((head, bold)).chain(rows.iter().map(|r| (r.as_slice(), body))).enumerate()
        {
            let mut lines: Vec<Vec<Piece>> = Vec::new();
            let mut left = x;
            for (cell, width) in row.iter().zip(&widths) {
                for (i, pieces) in self.wrap(cell, face, width - 2.0 * CELL_PAD).into_iter().enumerate() {
                    if lines.len() <= i {
                        lines.push(Vec::new());
                    }
                    lines[i].extend(pieces.into_iter().map(|p| Piece { x: p.x + left + CELL_PAD, ..p }));
                }
                left += width;
            }
            if lines.is_empty() {
                lines.push(Vec::new());
            }
            let count = lines.len();
            for (i, pieces) in lines.into_iter().enumerate() {
                let last = i + 1 == count;
                self.push(Line {
                    gap: if i == 0 && n > 0 { 1.5 } else { 0.0 },
                    height: line_height(SMALL) + if last { 1.5 } else { 0.0 },
                    pieces,
                    rule: last.then_some((x, total)),
                    // A row stays whole and the head with the first row.
                    keep: !last || n == 0,
                    ..Line::default()
                });
            }
        }
        if head.len() > columns {
            let mut line = note(self.fonts, format!("{} {}", head.len() - columns, self.words.more_columns));
            line.pieces[0].x = x;
            self.push(line);
        }
    }

    /// `content` in lines of at most `w`, broken between words; a word longer than a line is
    /// broken where the line ends. Pieces of one style stand together.
    fn wrap(&self, content: &[Span], face: Face, w: f32) -> Vec<Vec<Piece>> {
        let mut lines = Vec::new();
        let mut line: Vec<(String, Style)> = Vec::new();
        let mut used = 0.0;
        for word in words_of(content) {
            let width: f32 = word.iter().map(|(text, style)| self.measure(text, face, *style)).sum();
            if let Some((_, before)) = line.last() {
                // Between two words in code the space is code too.
                let space = if word[0].1 == *before { *before } else { Style::default() };
                let gap = self.measure(" ", face, space);
                if used + gap + width <= w {
                    line.push((" ".into(), space));
                    line.extend(word);
                    used += gap + width;
                    continue;
                }
                lines.push(self.pieces(std::mem::take(&mut line), face));
                used = 0.0;
            }
            if width <= w {
                line = word;
                used = width;
                continue;
            }
            for (text, style) in word {
                let chars: Vec<char> = text.chars().collect();
                let mut rest = chars.as_slice();
                while !rest.is_empty() {
                    let (size, weight) = set(face, style);
                    let mut n = self.prefix(rest, size, weight, w - used);
                    if n == 0 && line.is_empty() {
                        n = 1;
                    }
                    let part: String = rest[..n].iter().collect();
                    used += self.measure(&part, face, style);
                    if n > 0 {
                        line.push((part, style));
                    }
                    rest = &rest[n..];
                    if !rest.is_empty() {
                        lines.push(self.pieces(std::mem::take(&mut line), face));
                        used = 0.0;
                    }
                }
            }
        }
        if !line.is_empty() {
            lines.push(self.pieces(line, face));
        }
        lines
    }

    fn pieces(&self, parts: Vec<(String, Style)>, face: Face) -> Vec<Piece> {
        let mut merged: Vec<(String, Style)> = Vec::new();
        for (text, style) in parts {
            match merged.last_mut() {
                Some((before, same)) if *same == style => before.push_str(&text),
                _ => merged.push((text, style)),
            }
        }
        let mut x = 0.0;
        merged
            .into_iter()
            .map(|(text, style)| {
                let (size, weight) = set(face, style);
                let w = self.fonts.width(&text, size, weight);
                let piece = Piece { x, w, text, size, weight, color: face.color, em: style.em, code: style.code };
                x += w;
                piece
            })
            .collect()
    }

    /// The width of `text`; without end when it is longer than what is measured at once.
    fn measure(&self, text: &str, face: Face, style: Style) -> f32 {
        let (size, weight) = set(face, style);
        if text.len() > MAX_MEASURED && text.chars().count() > MAX_MEASURED {
            return f32::INFINITY;
        }
        self.fonts.width(text, size, weight)
    }

    /// How many of `chars` fit into `w`, without parting a letter from its accents.
    fn prefix(&self, chars: &[char], size: f32, weight: Weight, w: f32) -> usize {
        let width = |n: usize| self.fonts.width(&chars[..n].iter().collect::<String>(), size, weight);
        let (mut lo, mut hi) = (0, chars.len().min(MAX_MEASURED));
        if hi == chars.len() && width(hi) <= w {
            return hi;
        }
        while lo < hi {
            let mid = (lo + hi).div_ceil(2);
            if width(mid) <= w {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        let whole = (1..=lo).rev().find(|n| chars.get(*n).is_none_or(|c| !is_combining_mark(*c)));
        whole.unwrap_or(lo)
    }
}

/// Size and weight of text in `style`.
fn set(face: Face, style: Style) -> (f32, Weight) {
    let size = if style.code { face.size.min(SMALL) } else { face.size };
    (size, if style.strong { Weight::Semibold } else { face.weight })
}

fn line_height(size: f32) -> f32 {
    LINE_H + (size - SIZE)
}

/// The words of `content`, each in its parts of one style.
fn words_of(content: &[Span]) -> Vec<Vec<(String, Style)>> {
    let mut words = Vec::new();
    let mut word: Vec<(String, Style)> = Vec::new();
    for span in content {
        for (n, part) in span.text.split(char::is_whitespace).enumerate() {
            if n > 0 && !word.is_empty() {
                words.push(std::mem::take(&mut word));
            }
            let part = clean(part);
            if !part.is_empty() {
                word.push((part, span.style));
            }
        }
    }
    if !word.is_empty() {
        words.push(word);
    }
    words
}

/// Widths for columns that want `wants`, at most `w` together: what a column does not need goes
/// to the others.
fn shared_widths(wants: &[f32], w: f32) -> Vec<f32> {
    let mut order: Vec<usize> = (0..wants.len()).collect();
    order.sort_by(|a, b| wants[*a].total_cmp(&wants[*b]));
    let mut widths = vec![0.0; wants.len()];
    let mut left = w;
    for (n, i) in order.iter().enumerate() {
        widths[*i] = wants[*i].min(left / (wants.len() - n) as f32);
        left -= widths[*i];
    }
    widths
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: f32 = 700.0;

    fn layout(source: &str, plain: bool) -> TextLayout {
        let fonts = Fonts::load().unwrap();
        TextLayout::new(&fonts, source, plain, &Fill::new(Default::default()), W, &super::super::DE)
    }

    fn lines(source: &str) -> Vec<String> {
        let l = layout(source, false);
        assert!(l.right() <= W + 1.0, "{} is wider than the card", l.right());
        l.text(0..l.len())
    }

    #[test]
    fn marks_are_drawn_not_printed() {
        assert_eq!(
            lines(
                "# Übersicht\nEin **fetter** und *schräger* Text mit `code` und [Größe](https://example.com).\n\n- eins\n- zwei"
            ),
            ["Übersicht", "Ein fetter und schräger Text mit code und Größe.", "•eins", "•zwei"]
        );
        assert_eq!(lines("3. a\n4. b"), ["1.a", "2.b"]);
        assert_eq!(lines("| Straße | Zahl |\n|---|---|\n| Ä | 1 |\n| <b>Ö</b> |"), ["StraßeZahl", "Ä1", "<b>Ö</b>"]);
        assert_eq!(lines("Wort**teil**e"), ["Wortteile"]);
        assert_eq!(lines(""), Vec::<String>::new());
        // A letter and its accent written as two characters come out as one.
        assert_eq!(lines("u\u{308}ber"), ["über"]);
    }

    /// Each text has the room for values to itself, and says where one did not fit.
    #[test]
    fn values_that_are_too_long_are_counted() {
        let fonts = Fonts::load().unwrap();
        let fill = Fill::new([("v".to_string(), "Nord ".repeat(3000))].into());
        for plain in [true, false] {
            let new = |source: &str| {
                let l = TextLayout::new(&fonts, source, plain, &fill, W, &super::super::DE);
                l.text(0..l.len()).join("\n")
            };
            let twice = new("Lager $v und $v");
            assert!(twice.contains("und …"), "{twice}");
            assert!(twice.ends_with(&format!("1 {}", super::super::DE.long_values.0)), "{twice}");
            let once = new("Lager $v");
            assert!(once.contains("Lager Nord Nord") && !once.contains('…'), "{once}");
        }
    }

    #[test]
    fn plain_text_and_code_keep_their_lines() {
        let l = layout("**a**\n\n  b  c", true);
        assert_eq!(l.text(0..l.len()), ["**a**", "", "  b  c"]);
        assert_eq!(lines("```\nif x {\n\ty\n}\n```"), ["", "if x {", "    y", "}", ""]);
    }

    #[test]
    fn long_words_and_wide_tables_stay_inside() {
        let word = "Donaudampfschifffahrtsgesellschaftskapitän".repeat(20);
        let parts = lines(&format!("Vor {word} nach"));
        assert!(parts.len() > 3, "{parts:?}");
        assert_eq!(parts.concat().replace(' ', ""), format!("Vor{word}nach"));
        lines(&format!("| A | B |\n|---|---|\n| {word} | {word} |"));
        lines(&format!("> > > > > > > - {word}\n\n```\n{word}\n```"));
        let wide = lines(&format!("|{}\n|{}\n|{}", "K|".repeat(60), "---|".repeat(60), "1|".repeat(60)));
        assert!(wide.last().unwrap().ends_with("weitere Spalten nicht gezeigt."), "{wide:?}");
    }

    #[test]
    fn pages_break_at_good_places() {
        // The heading does not stay alone at the foot of a page.
        let l = layout("Absatz\n\n# Titel\n\nText", false);
        assert_eq!(l.split(0, 40.0), 1);
        assert_eq!(l.split(1, 400.0), 3);
        // Every line is drawn once, in order, whatever the room.
        let source = (0..80).map(|i| format!("## T{i}\n{}\n- a\n- b\n", "Wort ".repeat(40))).collect::<String>();
        let l = layout(&source, false);
        for room in [5.0, 60.0, 200.0, 400.0] {
            let mut at = 0;
            while at < l.len() {
                let end = l.split(at, room);
                assert!(end > at);
                assert!(end == at + 1 || l.height(at..end) <= room, "{} in {room}", l.height(at..end));
                at = end;
            }
        }
        // What is left out is counted.
        assert_eq!(l.len(), MAX_TEXT_LINES + 1);
        assert!(l.text(l.len() - 1..l.len())[0].contains("weitere Textzeilen"));
        // So is the end of a text too long to read whole.
        let l = layout(&format!("{}\n\neins\nzwei", "x".repeat(MAX_PANEL_TEXT_CHARS)), true);
        assert!(l.text(l.len() - 1..l.len())[0].starts_with("2 weitere Textzeilen"));
    }
}
