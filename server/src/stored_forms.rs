//! Every field and value the stored JSON may hold (`tests/upgrades/stored-forms.txt`). The release
//! before refuses a field it does not know in most of these forms, and some readers then take the
//! whole value as empty. So a new one is a way back that is lost without any migration, and it has
//! to be named here first (`NEW`), with what the release before does with it.
//!
//! The forms are read from the source files: every type with `deny_unknown_fields` outside the API
//! (`routes`), the types of `ALSO_STORED`, and every type of theirs that is read from JSON.
//! Settings by key (`settings.rs`) and values of type `Value` are not covered.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// A field, a value or a whole type the newest published release does not know.
struct New {
    /// The line as in `stored-forms.txt`; for a new type its line, not one per field.
    form: &'static str,
    /// The version that brings it.
    since: &'static str,
    /// What the release before does with it.
    before: &'static str,
}

const NEW: &[New] = &[
    New {
        form: "ai/chats.rs Call.changed",
        since: "0.9.2",
        before: "shows and sends the first result only: the form is not strict, and a stored answer is never written \
                 again",
    },
    New { form: "ai/chats.rs Changed", since: "0.9.2", before: "only in `Call.changed`" },
    New { form: "ai/chats.rs Question.result_id", since: "0.9.2", before: "shows the question with its text" },
    New { form: "ai/chats.rs Turn.text_of_first_query", since: "0.9.2", before: "only in answers, never stored" },
    New {
        form: "ai/chats.rs Turn.follow_ups",
        since: "0.9.2",
        before: "shows the answer without them: the form is not strict, and a stored answer is never written again",
    },
    New { form: "ai/chats.rs Question.withheld", since: "0.9.2", before: "only in answers, never stored" },
    New {
        form: "start/document.rs StoredView",
        since: "0.9.2",
        before: "does not know the table `start_views` (an addition, `migrations/additions`) and leaves it as it is",
    },
    New {
        form: "sso/saml.rs Asserted.picture",
        since: "0.9.2",
        before: "signs in without the picture: the form is not strict, and a row lives for the minutes of one sign-in",
    },
    New { form: "shapes.rs Shape", since: "0.9.2", before: "only in the settings of `StoredView`" },
    New { form: "start/document.rs StoredBlock", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/document.rs StartGrid", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs AttentionPart", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs AttentionSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs AlertRulesSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FavoritesPart", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FavoritesDisplay", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FavoritesOrder", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FavoritesSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs RecentsPart", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs RecentsSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FolderSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs OwnOrAll", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs AnalysesSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs PanelRange", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs PanelRefresh", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs PanelBlockSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs GraphBlockSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs SourcesSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs ActivityPeriod", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs ActivitySettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FromYouPart", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FromYouSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs ReportsSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs QuickAction", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs QuickActionsSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs NoteSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs LearnPart", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs LearnSettings", since: "0.9.2", before: "as `StoredView`" },
    New { form: "start/settings.rs FirstStepsSettings", since: "0.9.2", before: "as `StoredView`" },
    New {
        form: "selection/settings.rs StoredSelection",
        since: "0.9.2",
        before: "does not know the table `dashboard_selection` (an addition) and leaves it as it is",
    },
    New { form: "selection/settings.rs StoredPanelSelection", since: "0.9.2", before: "as `StoredSelection`" },
    New { form: "selection/settings.rs MatchBy", since: "0.9.2", before: "as `StoredSelection`" },
    New { form: "selection/settings.rs Role", since: "0.9.2", before: "as `StoredSelection`" },
    New { form: "selection/settings.rs Release", since: "0.9.2", before: "as `StoredSelection`" },
    New { form: "selection/settings.rs ValueType", since: "0.9.2", before: "as `StoredSelection`" },
    New { form: "selection/settings.rs Mapping", since: "0.9.2", before: "as `StoredSelection`" },
    New {
        form: "sign_in_page/mod.rs Texts",
        since: "0.9.2",
        before: "does not know the settings of the sign-in page's design, leaves them as they are and shows the \
                 standard page",
    },
    New { form: "sign_in_page/mod.rs Localized", since: "0.9.2", before: "as `Texts`" },
    New { form: "sign_in_page/mod.rs Focus", since: "0.9.2", before: "as `Texts`" },
    New { form: "sign_in_page/mod.rs Link", since: "0.9.2", before: "as `Texts`" },
    New { form: "sign_in_page/mod.rs OwnLink", since: "0.9.2", before: "as `Texts`" },
    New { form: "sign_in_page/mod.rs Links", since: "0.9.2", before: "as `Texts`" },
    New { form: "sign_in_page/mod.rs Banner", since: "0.9.2", before: "as `Texts`" },
    New {
        form: "sign_in_page/methods.rs Method",
        since: "0.9.2",
        before: "as `Texts`: shows every method that is set up, with its usual label",
    },
    New {
        form: "sign_in_page/pages.rs TextPage",
        since: "0.9.2",
        before: "does not know the table `sign_in_pages` (an addition) and leaves it as it is",
    },
];

/// Strict types that are never stored: a file, or one type of it.
const NOT_STORED: &[&str] = &[
    // The configuration file and the files of provisioning.
    "config.rs",
    "provisioning/document.rs",
    "provisioning/engine.rs",
    // Requests.
    "auth/second_factor.rs Proof",
    "graph_hold/groups.rs DistributionRequest",
    "graph_hold/groups.rs OpenRequest",
    "graph_hold/groups.rs SearchRequest",
    "graph_hold/groups.rs SummaryRequest",
    "graph_hold/rows.rs",
    "reports/model.rs ReportInput",
    "selection/settings.rs SentPanel",
    "selection/settings.rs SentSelection",
    "shapes.rs",
    "start/document.rs SentBlock",
    "start/document.rs SentGrid",
    "start/document.rs SentView",
];

/// Stored types that are not strict, or that belong to the API.
const ALSO_STORED: &[&str] = &[
    "ai/chats.rs Question",
    "ai/chats.rs Turn",
    "alerting/eval/mod.rs EvalError",
    "alerting/group_message.rs GroupMessage",
    "alerting/message.rs Message",
    "analysis/mod.rs Step",
    "reports/model.rs ReportFormat",
    "reports/model.rs ReportOutcome",
    "reports/model.rs RunError",
    "reports/schedule.rs Schedule",
    "routes/exploration_sharing.rs StoredPanel",
    "routes/panel_state.rs ViewState",
    "routes/playlists.rs Item",
    "routes/saml.rs Draft",
    "routes/sso.rs Draft",
    "selection/settings.rs StoredPanelSelection",
    "selection/settings.rs StoredSelection",
    // The results in snapshots.
    "shapes.rs QueryResult",
    "start/document.rs StoredView",
    "sso/saml.rs Asserted",
];

/// A type as its file defines it.
struct Definition {
    strict: bool,
    /// Its line, the lines of its fields and values, and of how they are written.
    lines: Vec<String>,
    /// The types its fields name, as written there.
    names: BTreeSet<String>,
    read_from_json: bool,
}

/// The source without comments and tests. In strings, the characters that structure the code are
/// replaced, so an attribute's text is not taken for code.
fn plain(source: &str) -> String {
    let source = source.replace("\r\n", "\n");
    let source = source.split("#[cfg(test)]\nmod ").next().unwrap_or_default();
    let mut out = String::with_capacity(source.len());
    let mut chars = source.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '/' if chars.peek() == Some(&'/') => while chars.next_if(|c| *c != '\n').is_some() {},
            '\'' => {
                // A character, not a lifetime: it ends after one character or an escape.
                let ahead: String = chars.clone().take(2).collect();
                if ahead.starts_with('\\') || ahead.ends_with('\'') {
                    let escaped = chars.next() == Some('\\');
                    if escaped {
                        chars.next();
                    }
                    while chars.next().is_some_and(|c| c != '\'') {}
                }
                out.push('\'');
            }
            '"' => {
                let raw = out.trim_end_matches('#');
                let hashes = out.len() - raw.len();
                let raw = raw.ends_with('r');
                let end = format!("\"{}", if raw { "#".repeat(hashes) } else { String::new() });
                let mut text = String::new();
                loop {
                    match chars.next() {
                        None => break,
                        Some('\\') if !raw => {
                            chars.next();
                        }
                        Some(c) => text.push(c),
                    }
                    if text.ends_with(&end) {
                        break;
                    }
                }
                out.push('"');
                out.extend(text.chars().map(|c| if "{}()[]<>,;#\n".contains(c) { '_' } else { c }));
            }
            c => out.push(c),
        }
    }
    // The arrow of a function type is no bracket.
    out.replace("->", "  ")
}

/// What stands between the bracket at the start of `text` and its end.
fn inside(text: &str) -> &str {
    let mut depth = 0;
    for (i, c) in text.char_indices() {
        match c {
            '{' | '(' | '[' | '<' => depth += 1,
            '}' | ')' | ']' | '>' => depth -= 1,
            _ => {}
        }
        if depth == 0 {
            return &text[1..i];
        }
    }
    panic!("a bracket without its end: {}", &text[..text.len().min(80)]);
}

/// The parts between the commas that are in no bracket.
fn parts(text: &str) -> Vec<&str> {
    let (mut depth, mut from, mut found) = (0, 0, Vec::new());
    for (i, c) in text.char_indices() {
        match c {
            '{' | '(' | '[' | '<' => depth += 1,
            '}' | ')' | ']' | '>' => depth -= 1,
            ',' if depth == 0 => {
                found.push(&text[from..i]);
                from = i + 1;
            }
            _ => {}
        }
    }
    found.push(&text[from..]);
    found.into_iter().map(str::trim).filter(|part| !part.is_empty()).collect()
}

fn ident(text: &str) -> &str {
    text.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').next().unwrap_or_default()
}

/// The attributes in front of a field or value, and the rest.
fn attributes(mut text: &str) -> (String, &str) {
    let mut found = String::new();
    while let Some(rest) = text.strip_prefix('#') {
        let attribute = inside(rest);
        found.push_str(attribute);
        found.push('\n');
        text = rest[attribute.len() + 2..].trim_start();
    }
    (found, text)
}

/// The text of `key = "text"` in an attribute of serde.
fn quoted<'a>(attributes: &'a str, key: &str) -> Option<&'a str> {
    let key = format!("{key} = \"");
    let serde = attributes.find("serde(")?;
    attributes[serde..].split_once(&key).and_then(|(_, rest)| rest.split('"').next())
}

fn without_visibility(text: &str) -> &str {
    let Some(rest) = text.strip_prefix("pub").filter(|rest| rest.starts_with([' ', '('])) else { return text };
    let rest = if rest.starts_with('(') { &rest[inside(rest).len() + 2..] } else { rest };
    rest.trim_start()
}

impl Definition {
    /// The fields between the brackets of a type or value; those without a name count from 0.
    fn fields(&mut self, at: &str, body: &str) {
        for (i, part) in parts(body).into_iter().enumerate() {
            let (attributes, rest) = attributes(part);
            if attributes.contains("serde(skip)") {
                continue;
            }
            let rest = without_visibility(rest);
            let rest = rest.strip_prefix("r#").unwrap_or(rest);
            let (name, of) = match rest.split_once(':') {
                Some((name, of)) if name == ident(name) && !of.starts_with(':') => (name.to_string(), of),
                _ => (i.to_string(), rest),
            };
            let name = quoted(&attributes, "rename").map_or(name, str::to_string);
            self.lines.push(format!("{at}.{name}"));
            let path = |c: char| !c.is_ascii_alphanumeric() && c != '_' && c != ':';
            self.names.extend(of.split(path).filter(|n| !n.is_empty()).map(str::to_string));
        }
    }

    fn values(&mut self, at: &str, body: &str) {
        for part in parts(body) {
            let (attributes, rest) = attributes(part);
            if attributes.contains("serde(skip)") {
                continue;
            }
            let name = quoted(&attributes, "rename").unwrap_or(ident(rest));
            let at = format!("{at}::{name}");
            self.lines.push(at.clone());
            let content = rest[ident(rest).len()..].trim_start();
            if content.starts_with(['{', '(']) {
                self.fields(&at, inside(content));
            }
        }
    }
}

/// The types a file defines, by name.
fn definitions(file: &str, text: &str) -> BTreeMap<String, Definition> {
    let mut found = BTreeMap::new();
    let mut start = 0;
    for line in text.split_inclusive('\n') {
        let at = start;
        start += line.len();
        let code = without_visibility(line.trim_start());
        let is_enum = code.starts_with("enum ");
        let Some(code) = code.strip_prefix("struct ").or_else(|| code.strip_prefix("enum ")) else { continue };
        let name = ident(code).to_string();
        let from = at + line.find(code).unwrap() + name.len();
        let mut rest = &text[from..];
        if rest.starts_with('<') {
            rest = &rest[inside(rest).len() + 2..];
        }
        let Some(open) = rest.find(['{', '(', ';']) else { continue };
        let head = &text[text[..at].rfind(['}', ';']).map_or(0, |i| i + 1)..at];
        let label = format!("{file} {name}");
        let mut d = Definition {
            strict: head.contains("deny_unknown_fields"),
            lines: vec![label.clone()],
            names: BTreeSet::new(),
            read_from_json: head.contains("Deserialize"),
        };
        for key in ["rename_all", "rename_all_fields", "tag", "content"] {
            if let Some(value) = quoted(head, key) {
                d.lines.push(format!("{label} {key}={value}"));
            }
        }
        if !rest[open..].starts_with(';') {
            let body = inside(&rest[open..]);
            if is_enum { d.values(&label, body) } else { d.fields(&label, body) }
        }
        found.insert(name, d);
    }
    found
}

/// The source files below `dir` that are not tests, by their path from `root`.
fn sources(root: &Path, dir: &Path, found: &mut BTreeMap<String, String>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
        if path.is_dir() {
            sources(root, &path, found);
        } else if name.ends_with(".rs") && !name.contains("test") {
            found.insert(name, plain(&std::fs::read_to_string(&path).unwrap()));
        }
    }
}

/// The last part of a file's module path: `trends` of `datasources/zabbix/trends.rs`.
fn module(file: &str) -> &str {
    let path = file.trim_end_matches(".rs").trim_end_matches("/mod");
    path.rsplit('/').next().unwrap_or(path)
}

fn words(text: &str) -> BTreeSet<&str> {
    text.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').collect()
}

/// The files that may define the type `path` names in `file`.
fn defined_in<'a>(file: &'a str, path: &str, text: &str, files: &[&'a str]) -> Vec<&'a str> {
    let name = path.rsplit("::").next().unwrap_or(path);
    let of = |module_name: &str| files.iter().copied().filter(|f| module(f) == module_name).collect::<Vec<_>>();
    if let Some((modules, _)) = path.rsplit_once("::") {
        let near = of(modules.rsplit("::").next().unwrap_or(modules));
        return if near.is_empty() { files.to_vec() } else { near };
    }
    if files.contains(&file) {
        return vec![file];
    }
    let imports = text.split(';').filter_map(|s| s.rfind("use ").map(|at| &s[at..]));
    let imports: Vec<BTreeSet<&str>> = imports.map(words).filter(|words| words.contains(name)).collect();
    let near: Vec<&str> =
        files.iter().copied().filter(|f| imports.iter().any(|words| words.contains(module(f)))).collect();
    if near.is_empty() { files.to_vec() } else { near }
}

/// Every line of the forms stored by the program whose sources are in `src`.
fn stored_forms(src: &Path) -> BTreeSet<String> {
    let mut texts = BTreeMap::new();
    sources(src, src, &mut texts);
    let types: BTreeMap<&str, BTreeMap<String, Definition>> =
        texts.iter().map(|(file, text)| (file.as_str(), definitions(file, text))).collect();
    let mut by_name: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (file, definitions) in &types {
        for (name, definition) in definitions {
            if definition.read_from_json {
                by_name.entry(name.as_str()).or_default().push(*file);
            }
        }
    }
    let mut open: Vec<(&str, &str)> = Vec::new();
    for (file, definitions) in &types {
        for (name, definition) in definitions {
            let label = format!("{file} {name}");
            let listed = |list: &[&str]| list.iter().any(|entry| entry == file || *entry == label);
            let strict = definition.strict && !file.starts_with("routes/") && !listed(NOT_STORED);
            if strict || listed(ALSO_STORED) {
                open.push((*file, name.as_str()));
            }
        }
    }
    let mut seen = BTreeSet::new();
    let mut lines = BTreeSet::new();
    while let Some((file, name)) = open.pop() {
        if !seen.insert((file, name)) {
            continue;
        }
        let definition = &types[file][name];
        lines.extend(definition.lines.iter().cloned());
        for path in &definition.names {
            let name = path.rsplit("::").next().unwrap_or(path);
            if let Some((name, files)) = by_name.get_key_value(name) {
                open.extend(defined_in(file, path, &texts[file], files).into_iter().map(|f| (f, *name)));
            }
        }
    }
    lines
}

/// The line of the type a line belongs to.
fn type_of(line: &str) -> String {
    let (file, rest) = line.split_once(' ').unwrap();
    format!("{file} {}", ident(rest))
}

/// What `now` has and `known` has not; a new type is one line.
fn added(now: &BTreeSet<String>, known: &BTreeSet<String>) -> BTreeSet<String> {
    let new_type = |line: &str| !known.contains(&type_of(line));
    now.difference(known).map(|line| if new_type(line) { type_of(line) } else { line.clone() }).collect()
}

fn version(text: &str) -> Vec<u32> {
    text.split('.').map(|part| part.parse().unwrap()).collect()
}

fn list<'a>(lines: impl IntoIterator<Item = &'a String>) -> String {
    lines.into_iter().map(|line| format!("\n{line}")).collect()
}

/// The lines of `stored-forms.txt`.
fn known_forms() -> BTreeSet<String> {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/upgrades/stored-forms.txt");
    let text = std::fs::read_to_string(file).unwrap();
    text.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).map(str::to_string).collect()
}

#[test]
fn new_stored_forms_say_what_the_release_before_does_with_them() {
    let known = known_forms();
    let now = stored_forms(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"));

    let named: BTreeSet<String> = NEW.iter().map(|new| new.form.to_string()).collect();
    let added = added(&now, &known);
    let unnamed: Vec<&String> = added.difference(&named).collect();
    assert!(
        unnamed.is_empty(),
        "the release before does not know these stored fields and values. It may refuse them or read the whole value \
         as empty, so data is lost after going back. Store them so that it still reads the rest, or name them in NEW \
         (server/src/stored_forms.rs) with what it does, and store one in server/tests/upgrades/forms.mjs, which the \
         release before then reads. Do not add them to stored-forms.txt: it holds what published releases know, and \
         the release check compares it with the release. See server/tests/upgrades/README.md:{}",
        list(unnamed)
    );
    let stale: Vec<&String> = named.difference(&added).collect();
    assert!(stale.is_empty(), "NEW names what is not new:{}", list(stale));
    let lost: Vec<&String> = known.difference(&now).collect();
    assert!(
        lost.is_empty(),
        "this version no longer knows these stored fields and values. If older ones are still read or were converted, \
         take the lines out of tests/upgrades/stored-forms.txt:{}",
        list(lost)
    );
    let current = version(env!("CARGO_PKG_VERSION"));
    let released = NEW.iter().any(|new| version(new.since) < current);
    assert!(
        !released,
        "published releases know these by now. Take them out of NEW and add to tests/upgrades/stored-forms.txt:{}",
        list(now.difference(&known))
    );
    assert!(NEW.iter().all(|new| !new.before.is_empty()));
}

/// Part of the release check (`docs/process.md`): `stored-forms.txt` is what the release before
/// knows, not what somebody wrote into it.
#[test]
#[ignore = "needs the sources of the release before in KALZIT_TEST_RELEASE_SOURCES"]
fn the_list_is_what_the_release_before_knows() {
    let sources = std::env::var("KALZIT_TEST_RELEASE_SOURCES").expect("KALZIT_TEST_RELEASE_SOURCES names a folder");
    let (known, released) = (known_forms(), stored_forms(Path::new(&sources)));
    let (more, less) = (list(known.difference(&released)), list(released.difference(&known)));
    assert!(more.is_empty(), "the release does not know these lines of stored-forms.txt:{more}");
    assert!(less.is_empty(), "the release knows these too, stored-forms.txt does not have them:{less}");
}

#[test]
fn the_forms_are_read_from_the_sources() {
    let dir = tempfile::tempdir().unwrap();
    let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
    std::fs::create_dir(dir.path().join("routes")).unwrap();
    write(
        "rule.rs",
        r##"use crate::other::Kind;
/// A comment with { and "quotes".
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rule<T> {
    #[serde(default, rename = "for")]
    pub wait: Option<BTreeMap<String, T>>,
    // Never written: "x
    #[serde(skip)]
    pub seen: Seen,
    #[cfg_attr(test, ts(type = "{ a: string, b }"))]
    pub(crate) kind: Vec<Kind>,
}
#[derive(Deserialize)]
struct Unused { a: char }
fn code<'a>() { let a = ('{', '\'', "\"{", r#"}""#); }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Last(u8, #[serde(default)] String);
#[cfg(test)]
mod tests {
    #[serde(deny_unknown_fields)]
    struct Test {}
}
"##,
    );
    write(
        "other.rs",
        "#[derive(Deserialize)]\n#[serde(tag = \"type\")]\npub enum Kind {\n    One,\n    \
         #[serde(rename = \"2\")]\n    Two { at: i64, more: crate::third::More },\n    Three(u8),\n}\n",
    );
    write("third.rs", "#[derive(Deserialize)]\npub struct More { pub deep: bool }\n");
    write("wrong.rs", "#[derive(Deserialize)]\npub struct More { pub other: bool }\n");
    write("routes/api.rs", "#[derive(Deserialize)]\n#[serde(deny_unknown_fields)]\nstruct Body { a: u8 }\n");
    let forms = stored_forms(dir.path());
    let expected = [
        "other.rs Kind",
        "other.rs Kind tag=type",
        "other.rs Kind::2",
        "other.rs Kind::2.at",
        "other.rs Kind::2.more",
        "other.rs Kind::One",
        "other.rs Kind::Three",
        "other.rs Kind::Three.0",
        "rule.rs Last",
        "rule.rs Last.0",
        "rule.rs Last.1",
        "rule.rs Rule",
        "rule.rs Rule rename_all=camelCase",
        "rule.rs Rule.for",
        "rule.rs Rule.kind",
        "third.rs More",
        "third.rs More.deep",
    ];
    assert_eq!(forms.iter().map(String::as_str).collect::<Vec<_>>(), expected);

    // A new field and a new value are lines of their own, a new type is one.
    let known: BTreeSet<String> = forms
        .iter()
        .filter(|l| !l.starts_with("third.rs") && !["rule.rs Rule.for", "other.rs Kind::One"].contains(&l.as_str()))
        .cloned()
        .collect();
    let new: Vec<String> = added(&forms, &known).into_iter().collect();
    assert_eq!(new, ["other.rs Kind::One", "rule.rs Rule.for", "third.rs More"]);
}
