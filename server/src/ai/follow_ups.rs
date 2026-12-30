//! The questions a chat answer offers to go on with. The model writes them at the end of its last
//! words, in a block of their own (`OPEN` ... `CLOSE`, asked for by `prompts::CHAT`), so they need
//! no call of their own and work with every provider. `Splitter` takes the block out of the
//! streamed text, also where it arrives in pieces, so nobody sees its markers.
//!
//! What is left are plain texts: at most `MAX_QUESTIONS`, each one line of at most `MAX_CHARS`
//! characters. They are shown and nothing else: a question becomes one only when the person sends
//! it. They are the model's words like the answer itself, so they are left out where the answer is
//! withheld (`chats::checked_turn`), and no request to a model ever holds them.

const OPEN: &str = "<follow_ups>";
const CLOSE: &str = "</follow_ups>";

pub const MAX_QUESTIONS: usize = 3;
/// The longest question, in characters. A longer one is left out, never cut.
pub const MAX_CHARS: usize = 120;
/// A block that did not end after so many bytes is none: its text is shown.
const MAX_BLOCK_BYTES: usize = 4000;

/// Takes the block out of the text of one round.
#[derive(Default)]
pub struct Splitter {
    /// Text that may be the start of a marker, or the block so far.
    held: String,
    inside: bool,
    block: Option<String>,
}

impl Splitter {
    /// The part of the text so far that can be shown.
    pub fn push(&mut self, text: &str) -> String {
        self.held.push_str(text);
        let mut shown = String::new();
        loop {
            if self.inside {
                if let Some(at) = self.held.find(CLOSE) {
                    self.block = Some(self.held[..at].to_string());
                    self.held.drain(..at + CLOSE.len());
                    self.inside = false;
                    continue;
                }
                if self.held.len() > MAX_BLOCK_BYTES {
                    self.inside = false;
                    shown.push_str(OPEN);
                    shown.push_str(&std::mem::take(&mut self.held));
                }
                return shown;
            }
            if let Some(at) = self.held.find(OPEN) {
                shown.push_str(&self.held[..at]);
                self.held.drain(..at + OPEN.len());
                self.inside = true;
                continue;
            }
            // The end may be the start of a marker whose rest has not arrived yet.
            let keep = (1..OPEN.len()).rev().find(|n| self.held.ends_with(&OPEN[..*n])).unwrap_or(0);
            let rest = self.held.split_off(self.held.len() - keep);
            shown.push_str(&std::mem::replace(&mut self.held, rest));
            return shown;
        }
    }

    /// The end of the round: the text held back, and the questions of the last whole block. A
    /// block cut short is left out as a whole, since its last question may be half of one.
    pub fn finish(self) -> (String, Vec<String>) {
        let rest = if self.inside { String::new() } else { self.held };
        (rest, self.block.as_deref().map(questions).unwrap_or_default())
    }
}

/// The questions of a block, one per line, with or without a list marker.
fn questions(block: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for line in block.lines() {
        let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
        let text = without_marker(&line);
        let fits = !text.is_empty() && text.chars().count() <= MAX_CHARS && !text.chars().any(unseen);
        if fits && !found.iter().any(|f| f == text) {
            found.push(text.to_string());
        }
    }
    found.truncate(MAX_QUESTIONS);
    found
}

/// `line` without `- `, `* `, `1. ` or `1) ` in front.
fn without_marker(line: &str) -> &str {
    let after_number = line.trim_start_matches(|c: char| c.is_ascii_digit());
    let bullets = ["- ", "* ", "\u{2022} "].iter().find_map(|m| line.strip_prefix(m));
    let numbers = [". ", ") "].iter().find_map(|m| after_number.strip_prefix(m)).filter(|_| after_number != line);
    bullets.or(numbers).unwrap_or(line).trim()
}

/// Control characters and those that change the direction or are not seen: with them a question
/// could read otherwise than what is sent.
fn unseen(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(parts: &[&str]) -> (String, Vec<String>) {
        let mut splitter = Splitter::default();
        let mut shown: String = parts.iter().map(|p| splitter.push(p)).collect();
        let (rest, questions) = splitter.finish();
        shown.push_str(&rest);
        (shown, questions)
    }

    #[test]
    fn the_block_leaves_the_text_wherever_the_stream_cuts_it() {
        let answer = "Süd liegt vorn.<follow_ups>\n- Und je Monat?\n- Wie im Vorjahr?\n</follow_ups>";
        let wanted = ("Süd liegt vorn.".to_string(), vec!["Und je Monat?".to_string(), "Wie im Vorjahr?".into()]);
        assert_eq!(split(&[answer]), wanted);
        for (at, _) in answer.char_indices() {
            assert_eq!(split(&[&answer[..at], &answer[at..]]), wanted, "cut at {at}");
        }
        let single: Vec<String> = answer.chars().map(String::from).collect();
        assert_eq!(split(&single.iter().map(String::as_str).collect::<Vec<_>>()), wanted);
    }

    #[test]
    fn text_that_only_looks_like_a_marker_is_shown() {
        for text in ["a < b und <follow", "x <", "<follow_up> bleibt", "Ohne Block."] {
            assert_eq!(split(&[text]), (text.to_string(), Vec::new()));
        }
        let endless = format!("<follow_ups>{}", "ä".repeat(MAX_BLOCK_BYTES));
        assert_eq!(split(&[&endless, " Ende"]), (format!("{endless} Ende"), Vec::new()));
    }

    #[test]
    fn a_block_cut_short_offers_nothing() {
        assert_eq!(split(&["Gut.<follow_ups>\n- Eins?\n- Zw"]), ("Gut.".to_string(), Vec::new()));
        assert_eq!(split(&["Gut.<follow_ups>\n- Eins?\n</follow"]), ("Gut.".to_string(), Vec::new()));
    }

    #[test]
    fn at_most_three_short_plain_questions_are_kept() {
        let long = "x".repeat(MAX_CHARS + 1);
        let fits = "ü".repeat(MAX_CHARS);
        let block = format!(
            "\n- {long}\n1. {fits}\n* Zwei\u{202E}?\n- Drei\u{7}?\n\n-  Vier   Wörter? \n- Vier Wörter?\n2024 war wie?\nSechs?\n"
        );
        assert_eq!(questions(&block), [fits.as_str(), "Vier Wörter?", "2024 war wie?"]);
    }
}
