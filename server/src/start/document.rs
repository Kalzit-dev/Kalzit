//! The document of a view: which blocks stand where, with their settings. A block a later version
//! stored, of a kind or with settings this one does not know, is answered as not available and kept as
//! it is. A document of another form (a later `SCHEMA`, a field more) is not read at all: saved again,
//! it would lose what this version does not see.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::blocks::{BlockKind, Person};
use super::settings::{self, References};
use super::targets::Targets;
use crate::dashboards::model::GRID_COLUMNS;
use crate::error::{ApiError, ApiResult};

/// The form of the document this version writes. A new field outside `settings` is a new form.
pub const SCHEMA: u32 = 1;
pub const MAX_BLOCKS: usize = 24;
/// Panels and graphs in one view: each runs a query when Start opens.
pub const MAX_QUERY_BLOCKS: usize = 6;
/// The stored document, serialized.
pub const MAX_BYTES: usize = 64 * 1024;
const MAX_HEIGHT: u32 = 200;
const MAX_Y: u32 = 10_000;
const MAX_ID_CHARS: usize = 64;

/// Columns and rows of the grid of 24 columns, as in dashboards.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct StartGrid {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StoredBlock {
    pub id: String,
    /// A `BlockKind`, or a kind of a later version.
    #[serde(rename = "type")]
    pub kind: String,
    pub grid: StartGrid,
    pub settings: Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StoredView {
    pub schema: u32,
    pub blocks: Vec<StoredBlock>,
    /// Block ids from top to bottom on a narrow screen; blocks not named follow in reading order.
    pub narrow_order: Vec<String>,
}

/// A document as a request sends it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SentView {
    schema: u32,
    /// Read one by one, so an error names the block.
    blocks: Vec<Value>,
    #[serde(default)]
    narrow_order: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SentBlock {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    grid: SentGrid,
    /// Left out: as stored for the block of this id (`check`).
    settings: Option<Value>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SentGrid {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

/// A block as it is answered.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartBlock {
    pub id: String,
    /// A `StartBlockKind`, or a kind of a later version.
    #[serde(rename = "type")]
    pub kind: String,
    pub grid: StartGrid,
    /// `false`: the right to it or what it refers to is gone; nothing says which.
    pub available: bool,
    /// Only of an available block.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional, type = "Record<string, unknown>"))]
    pub settings: Option<Value>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StartDocument {
    pub schema: u32,
    pub blocks: Vec<StartBlock>,
    pub narrow_order: Vec<String>,
}

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::validation(message).with_field("doc")
}

impl StoredBlock {
    /// The kind and what the block refers to; `None` when this version cannot read it.
    fn known(&self) -> Option<(BlockKind, References)> {
        let kind = BlockKind::parse(&self.kind)?;
        Some((kind, settings::check(kind, &self.settings).ok()?.1))
    }
}

impl StoredView {
    pub fn empty() -> Self {
        Self { schema: SCHEMA, blocks: Vec::new(), narrow_order: Vec::new() }
    }

    /// `None` for a document this version cannot read: of a later one, or damaged.
    pub fn read(stored: &str) -> Option<Self> {
        serde_json::from_str(stored).ok().filter(|view: &Self| view.schema == SCHEMA)
    }

    pub fn text(&self) -> ApiResult<String> {
        serde_json::to_string(self).map_err(|e| ApiError::internal("start view", e))
    }

    /// What the blocks refer to, for `Targets::load`.
    pub fn references(&self) -> Vec<References> {
        self.blocks.iter().filter_map(|b| b.known()).map(|(_, references)| references).collect()
    }

    /// The view as its person sees it. A block they may not use (any more) stays, without its
    /// settings.
    pub fn shown(&self, person: &Person<'_>, targets: &Targets) -> StartDocument {
        let blocks = self.blocks.iter().map(|b| {
            let available = usable(b, person, targets);
            let settings = available.then(|| b.settings.clone());
            StartBlock { id: b.id.clone(), kind: b.kind.clone(), grid: b.grid, available, settings }
        });
        StartDocument { schema: self.schema, blocks: blocks.collect(), narrow_order: self.narrow_order.clone() }
    }

    /// A default as the person gets it: without the blocks they may not use, the others moved up.
    pub fn filtered(&self, person: &Person<'_>, targets: &Targets) -> Self {
        let mut blocks: Vec<StoredBlock> = self.blocks.iter().filter(|b| usable(b, person, targets)).cloned().collect();
        close_up(&mut blocks);
        let ids: BTreeSet<&str> = blocks.iter().map(|b| b.id.as_str()).collect();
        let narrow_order = self.narrow_order.iter().filter(|id| ids.contains(id.as_str())).cloned().collect();
        Self { schema: self.schema, blocks, narrow_order }
    }
}

fn usable(block: &StoredBlock, person: &Person<'_>, targets: &Targets) -> bool {
    block.known().is_some_and(|(kind, references)| person.may_use(kind) && targets.readable(&references))
}

/// Moves every block up as far as it goes, from top to bottom; columns and sizes stay.
fn close_up(blocks: &mut [StoredBlock]) {
    blocks.sort_by_key(|b| (b.grid.y, b.grid.x));
    for i in 0..blocks.len() {
        let (above, rest) = blocks.split_at_mut(i);
        let own = &mut rest[0].grid;
        let over = |g: &StartGrid| g.x < own.x + own.w && own.x < g.x + g.w;
        own.y = above.iter().map(|b| b.grid).filter(over).map(|g| g.y + g.h).max().unwrap_or(0);
    }
}

/// A document of a request that passed every check that needs no database, with what the new
/// blocks refer to.
#[derive(Debug)]
pub struct Checked {
    pub view: StoredView,
    /// Index of the block and what it refers to.
    pub references: Vec<(usize, References)>,
}

fn check_grid(grid: &SentGrid, min: (u32, u32)) -> Result<StartGrid, String> {
    let SentGrid { x, y, w, h } = *grid;
    if w < min.0 || w > GRID_COLUMNS {
        return Err(format!("w must be {} to {GRID_COLUMNS}", min.0));
    }
    // Checked: both come from the client and may be anything up to u32::MAX.
    if x.checked_add(w).is_none_or(|end| end > GRID_COLUMNS) {
        return Err(format!("x + w must not exceed {GRID_COLUMNS} columns"));
    }
    if h < min.1 || h > MAX_HEIGHT {
        return Err(format!("h must be {} to {MAX_HEIGHT}", min.1));
    }
    if y > MAX_Y {
        return Err(format!("y must be 0 to {MAX_Y}"));
    }
    Ok(StartGrid { x, y, w, h })
}

/// Checks the document `sent` for `person`. `base` is what it changes: the stored view, or what a
/// new one is made from. A block of `base` that comes back without settings, or with the same ones,
/// is kept and not asked for its right again: otherwise somebody who lost a right could not save
/// the rest of their view. It is answered as not available all the same (`StoredView::shown`).
pub fn check(sent: Value, base: &StoredView, person: &Person<'_>) -> ApiResult<Checked> {
    let sent: SentView = serde_json::from_value(sent).map_err(|e| refuse(e.to_string()))?;
    if sent.schema != SCHEMA {
        return Err(refuse(format!("schema must be {SCHEMA}")));
    }
    if sent.blocks.len() > MAX_BLOCKS {
        let e = refuse(format!("a view holds at most {MAX_BLOCKS} blocks"));
        return Err(e.because("start.blocks_full").param("max", MAX_BLOCKS));
    }
    let mut blocks: Vec<StoredBlock> = Vec::new();
    let mut references = Vec::new();
    let mut queries = 0;
    for (i, block) in sent.blocks.into_iter().enumerate() {
        let at = |message: String| refuse(format!("blocks[{i}]: {message}"));
        let block: SentBlock = serde_json::from_value(block).map_err(|e| at(e.to_string()))?;
        let id_char = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
        if block.id.is_empty() || block.id.len() > MAX_ID_CHARS || !block.id.chars().all(id_char) {
            return Err(at(format!("id needs 1 to {MAX_ID_CHARS} letters, digits, - or _")));
        }
        if blocks.iter().any(|b| b.id == block.id) {
            return Err(at(format!("id {} is used twice", block.id)));
        }
        let stored = base.blocks.iter().find(|b| b.id == block.id && b.kind == block.kind);
        let Some(kind) = BlockKind::parse(&block.kind) else {
            // Of a later version, kept when nothing but its place changes.
            let kept = stored.filter(|b| block.settings.as_ref().is_none_or(|s| *s == b.settings));
            let Some(kept) = kept else { return Err(at(format!("type {:?} is not known", block.kind))) };
            let grid = check_grid(&block.grid, (1, 1)).map_err(|e| at(format!("grid: {e}")))?;
            blocks.push(StoredBlock { grid, ..kept.clone() });
            continue;
        };
        let definition = kind.definition();
        if !definition.multiple && blocks.iter().any(|b| b.kind == block.kind) {
            return Err(at(format!("a view holds one block of the type {}", definition.name)));
        }
        queries += usize::from(definition.queries);
        if queries > MAX_QUERY_BLOCKS {
            let e = at(format!("a view holds at most {MAX_QUERY_BLOCKS} panels and graphs"));
            return Err(e.because("start.queries_full").param("max", MAX_QUERY_BLOCKS));
        }
        let grid = check_grid(&block.grid, definition.min).map_err(|e| at(format!("grid: {e}")))?;
        let settings = match (block.settings, stored) {
            (None, Some(stored)) => stored.settings.clone(),
            (sent, stored) => {
                let sent = sent.unwrap_or_else(|| json!({}));
                let (settings, refers) = settings::check(kind, &sent).map_err(|e| at(format!("settings: {e}")))?;
                if stored.is_none_or(|b| b.settings != settings) {
                    if !person.may_use(kind) {
                        return Err(at(NOT_YOURS.into()));
                    }
                    references.push((i, refers));
                }
                settings
            }
        };
        blocks.push(StoredBlock { id: block.id, kind: block.kind, grid, settings });
    }
    for (i, id) in sent.narrow_order.iter().enumerate() {
        if !blocks.iter().any(|b| b.id == *id) || sent.narrow_order[..i].contains(id) {
            return Err(refuse("narrowOrder names each block of the view at most once and nothing else"));
        }
    }
    let view = StoredView { schema: SCHEMA, blocks, narrow_order: sent.narrow_order };
    if view.text()?.len() > MAX_BYTES {
        let e = refuse(format!("a view takes at most {MAX_BYTES} bytes"));
        return Err(e.because("start.view_too_large").param("max", MAX_BYTES / 1024));
    }
    Ok(Checked { view, references })
}

/// One answer for a missing right and for something that is not there.
const NOT_YOURS: &str = "this block, or what it refers to, is not available to you";

impl Checked {
    /// The view, when the person may read everything its new blocks refer to.
    pub fn allowed(self, targets: &Targets) -> ApiResult<StoredView> {
        match self.references.iter().find(|(_, references)| !targets.readable(references)) {
            Some((i, _)) => Err(refuse(format!("blocks[{i}]: {NOT_YOURS}"))),
            None => Ok(self.view),
        }
    }
}

/// Kalzit's own default. `new` puts the first steps in front: the organization still lacks
/// something the person can set up.
pub fn built_in(new: bool) -> StoredView {
    use BlockKind::*;
    let front: &[(BlockKind, [u32; 4])] =
        if new { &[(FirstSteps, [0, 0, 16, 6]), (Learn, [16, 0, 8, 6])] } else { &[] };
    let top = if new { 6 } else { 0 };
    let blocks = [
        (Attention, [0, 0, 14, 5]),
        (Sources, [14, 0, 10, 5]),
        (Favorites, [0, 5, 8, 7]),
        (Recents, [8, 5, 8, 7]),
        (Activity, [16, 5, 8, 7]),
        (FromYou, [0, 12, 12, 5]),
        (Learn, [12, 12, 12, 5]),
    ];
    let below = blocks.into_iter().filter(|(kind, _)| !front.iter().any(|(f, _)| f == kind));
    let below = below.map(|(kind, [x, y, w, h])| (kind, [x, y + top, w, h]));
    let blocks = front.iter().copied().chain(below).map(|(kind, [x, y, w, h])| {
        let name = kind.definition().name.to_string();
        StoredBlock { id: name.clone(), kind: name, grid: StartGrid { x, y, w, h }, settings: json!({}) }
    });
    StoredView { schema: SCHEMA, blocks: blocks.collect(), narrow_order: Vec::new() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::SessionUser;
    use crate::authz::{AccessVia, BuiltinRole, OrgCtx, Permission};

    fn ctx(permissions: BTreeSet<Permission>) -> OrgCtx {
        OrgCtx {
            user: SessionUser { id: "u".into(), email: "u@example.de".into(), name: "U".into(), is_server_admin: 0 },
            org_id: "o".into(),
            role: "r".into(),
            permissions,
            at_ms: 0,
            via: AccessVia::Member,
            member: true,
        }
    }

    fn block(id: &str, kind: &str, grid: [u32; 4]) -> Value {
        let [x, y, w, h] = grid;
        json!({ "id": id, "type": kind, "grid": { "x": x, "y": y, "w": w, "h": h } })
    }

    fn doc(blocks: Vec<Value>) -> Value {
        json!({ "schema": 1, "blocks": blocks, "narrowOrder": [] })
    }

    fn overlap(blocks: &[StoredBlock]) -> bool {
        let over =
            |a: &StartGrid, b: &StartGrid| a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        blocks.iter().enumerate().any(|(i, a)| blocks[..i].iter().any(|b| over(&a.grid, &b.grid)))
    }

    #[test]
    fn the_built_in_default_passes_its_own_check() {
        let owner = ctx(BuiltinRole::Owner.permissions());
        let person = Person { ctx: &owner, tips: true, somewhere: BTreeSet::new() };
        for new in [false, true] {
            let view = built_in(new);
            assert!(!overlap(&view.blocks));
            let sent = serde_json::to_value(&view).unwrap();
            assert_eq!(check(sent, &StoredView::empty(), &person).unwrap().view, view);
            assert_eq!(view.filtered(&person, &Targets::default()), view, "an owner sees all of it, unmoved");
        }
        assert_eq!(built_in(true).blocks[0].kind, "firstSteps");
    }

    #[test]
    fn what_a_default_leaves_out_leaves_no_gap() {
        let viewer = ctx(BuiltinRole::Viewer.permissions());
        for (new, tips) in [(false, true), (true, true), (true, false)] {
            let seen =
                built_in(new).filtered(&Person { ctx: &viewer, tips, somewhere: BTreeSet::new() }, &Targets::default());
            let kinds: Vec<&str> = seen.blocks.iter().map(|b| b.kind.as_str()).collect();
            assert!(!kinds.iter().any(|k| ["firstSteps", "sources", "fromYou"].contains(k)), "{kinds:?}");
            assert_eq!(kinds.contains(&"learn"), tips);
            assert!(!overlap(&seen.blocks));
            for b in seen.blocks.iter().filter(|b| b.grid.y > 0) {
                let g = b.grid;
                let touches =
                    |o: &&StoredBlock| o.grid.y + o.grid.h == g.y && o.grid.x < g.x + g.w && g.x < o.grid.x + o.grid.w;
                assert!(seen.blocks.iter().any(|o| touches(&o)), "{} hangs in the air", b.kind);
            }
        }
        let nobody = ctx(BTreeSet::new());
        let seen = built_in(false)
            .filtered(&Person { ctx: &nobody, tips: true, somewhere: BTreeSet::new() }, &Targets::default());
        assert_eq!(seen.blocks.len(), 1, "somebody without any right learns, and sees no empty block");
        assert_eq!((seen.blocks[0].kind.as_str(), seen.blocks[0].grid.y), ("learn", 0));
    }

    #[test]
    fn documents_out_of_bounds_are_refused() {
        let owner = ctx(BuiltinRole::Owner.permissions());
        let person = Person { ctx: &owner, tips: true, somewhere: BTreeSet::new() };
        let refused = |sent: Value| {
            let e = check(sent, &StoredView::empty(), &person).unwrap_err();
            assert_eq!((e.code, e.field), ("validation", Some("doc")));
            e.message
        };
        let note = |i: usize| block(&format!("n{i}"), "note", [0, 0, 4, 3]);
        let mut panel = block("p", "panel", [0, 0, 4, 3]);
        panel["settings"] = json!({ "dashboardId": "d", "panelId": "p" });
        let panels = |n: usize| -> Vec<Value> {
            let numbered = |i| {
                let mut one = panel.clone();
                one["id"] = json!(format!("p{i}"));
                one
            };
            (0..n).map(numbered).collect()
        };
        let mut extra = note(0);
        extra["farbe"] = json!("rot");
        let mut order = doc(vec![note(0)]);
        order["narrowOrder"] = json!(["n0", "n0"]);
        let mut stranger = order.clone();
        stranger["narrowOrder"] = json!(["n1"]);
        let mut graph = panels(6);
        graph.push(block("g", "graph", [0, 0, 6, 5]));
        for (sent, expect) in [
            (json!(7), "invalid type"),
            (json!({ "schema": 2, "blocks": [] }), "schema must be 1"),
            (json!({ "schema": 1, "blocks": [], "breite": 9 }), "breite"),
            (doc((0..25).map(note).collect()), "at most 24 blocks"),
            (doc(vec![extra]), "blocks[0]: unknown field"),
            (doc(vec![note(0), note(0)]), "blocks[1]: id n0 is used twice"),
            (doc(vec![block("a b", "note", [0, 0, 4, 3])]), "id needs"),
            (doc(vec![block("a", "widget", [0, 0, 4, 3])]), "type \"widget\" is not known"),
            (doc(vec![block("a", "learn", [0, 0, 6, 3]), block("b", "learn", [6, 0, 6, 3])]), "one block of the type"),
            (doc(vec![block("a", "note", [0, 0, 3, 3])]), "w must be 4 to 24"),
            (doc(vec![block("a", "note", [0, 0, 4, 2])]), "h must be 3 to 200"),
            (doc(vec![block("a", "note", [0, 0, 4, 201])]), "h must be 3 to 200"),
            (doc(vec![block("a", "note", [21, 0, 4, 3])]), "x + w"),
            (doc(vec![block("a", "note", [u32::MAX, 0, 4, 3])]), "x + w"),
            (doc(vec![block("a", "note", [0, 10_001, 4, 3])]), "y must be"),
            (doc(vec![block("a", "folder", [0, 0, 6, 3])]), "settings: missing field `folderId`"),
            (doc(panels(7)), "at most 6 panels and graphs"),
            (doc(graph), "at most 6 panels and graphs"),
            (order, "narrowOrder"),
            (stranger, "narrowOrder"),
        ] {
            let message = refused(sent.clone());
            assert!(message.contains(expect), "{message}, not {expect}");
        }
        assert!(check(doc((0..24).map(note).collect()), &StoredView::empty(), &person).is_ok());
        let six = check(doc(panels(6)), &StoredView::empty(), &person).unwrap();
        assert_eq!(six.references.len(), 6);
        let refused = six.allowed(&Targets::default()).unwrap_err();
        assert_eq!((refused.field, refused.message), (Some("doc"), format!("blocks[0]: {NOT_YOURS}")));

        // 64 KiB, counted as stored.
        let notes = |chars: usize| {
            let long = |i| {
                let mut one = note(i);
                one["settings"] = json!({ "text": "x".repeat(chars) });
                one
            };
            doc((0..17).map(long).collect())
        };
        assert!(check(notes(3700), &StoredView::empty(), &person).is_ok());
        assert!(check(notes(4000), &StoredView::empty(), &person).unwrap_err().message.contains("65536 bytes"));
    }

    #[test]
    fn a_document_of_another_form_is_not_read() {
        let stored = built_in(false).text().unwrap();
        assert_eq!(StoredView::read(&stored), Some(built_in(false)));
        let change = |change: fn(&mut Value)| {
            let mut doc: Value = serde_json::from_str(&stored).unwrap();
            change(&mut doc);
            StoredView::read(&doc.to_string())
        };
        assert_eq!(change(|_| ()), Some(built_in(false)));
        assert_eq!(change(|doc| doc["schema"] = json!(2)), None);
        assert_eq!(change(|doc| doc["farbe"] = json!("rot")), None);
        assert_eq!(change(|doc| doc["blocks"][0]["farbe"] = json!("rot")), None);
        assert_eq!(change(|doc| doc["blocks"][0]["grid"]["z"] = json!(1)), None);
        assert_eq!(StoredView::read("{"), None);
        // Kinds and settings of a later version stay as they are.
        let later = change(|doc| {
            doc["blocks"][0] = json!({ "id": "x", "type": "wetter", "settings": { "ort": "Kiel" },
                                                            "grid": { "x": 0, "y": 0, "w": 2, "h": 2 } })
        });
        assert_eq!(later.unwrap().blocks[0].settings, json!({ "ort": "Kiel" }));
    }

    #[test]
    fn blocks_that_are_no_longer_available_keep_their_settings() {
        let owner = ctx(BuiltinRole::Owner.permissions());
        let nobody = ctx(BTreeSet::new());
        let mut rules = block("r", "alertRules", [0, 0, 6, 3]);
        rules["settings"] = json!({ "states": ["firing"] });
        let person = Person { ctx: &owner, tips: true, somewhere: BTreeSet::new() };
        let mut base = check(doc(vec![rules.clone()]), &StoredView::empty(), &person).unwrap().view;
        // One that a later version stored.
        let later = json!({ "id": "x", "type": "wetter", "settings": { "ort": "Kiel" },
                            "grid": { "x": 6, "y": 0, "w": 2, "h": 2 } });
        base.blocks.push(serde_json::from_value(later).unwrap());

        let person = Person { ctx: &nobody, tips: true, somewhere: BTreeSet::new() };
        let shown = base.shown(&person, &Targets::default());
        assert!(shown.blocks.iter().all(|b| !b.available && b.settings.is_none()), "{shown:?}");
        // Sent back as shown, one moved, with a new one: both keep what they had.
        let mut sent = doc(vec![
            block("r", "alertRules", [2, 9, 7, 4]),
            block("x", "wetter", [0, 0, 2, 2]),
            block("n", "note", [0, 3, 4, 3]),
        ]);
        let saved = check(sent.clone(), &base, &person).unwrap();
        // Only the new block is asked for.
        assert_eq!(saved.references, [(2, References::default())]);
        assert_eq!(saved.view.blocks[0].settings, json!({ "states": ["firing"] }));
        assert_eq!(saved.view.blocks[0].grid, StartGrid { x: 2, y: 9, w: 7, h: 4 });
        assert_eq!(saved.view.blocks[1].settings, json!({ "ort": "Kiel" }));
        // The same settings are kept too; other ones need the right.
        sent["blocks"][0]["settings"] = json!({ "states": ["firing"] });
        assert!(check(sent.clone(), &base, &person).is_ok());
        sent["blocks"][0]["settings"] = json!({ "states": ["ok"] });
        let e = check(sent.clone(), &base, &person).unwrap_err();
        assert_eq!(e.message, format!("blocks[0]: {NOT_YOURS}"));
        // Under another id it is a new block.
        sent["blocks"][0] = block("neu", "alertRules", [0, 0, 6, 3]);
        assert!(check(sent, &base, &person).is_err());
    }
}
