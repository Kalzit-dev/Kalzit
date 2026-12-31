//! What can be set on each kind of block, as a view stores it. Every type is strict: an unknown
//! setting is refused. What is left out stays at its default, which docs/api/start.md names.

use std::collections::BTreeMap;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::blocks::BlockKind;
use crate::alerting::eval::State;
use crate::shapes::Shape;

const MAX_TITLE_CHARS: usize = 200;
const MAX_NOTE_CHARS: usize = 4000;
const MAX_LABELS: usize = 20;
const MAX_LABEL_CHARS: usize = 200;
const MAX_ID_CHARS: usize = 100;

/// What a block refers to. Who may not read it gets the same answer as for what does not exist.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct References {
    pub folder: Option<String>,
    pub team: Option<String>,
    /// A dashboard and the id of one of its panels.
    pub panel: Option<(String, String)>,
    pub exploration: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum AttentionPart {
    Rules,
    Silences,
    Reports,
    Shares,
    Sources,
    Server,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AttentionSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    kinds: Option<Vec<AttentionPart>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AlertRulesSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional, type = "Array<\"ok\" | \"pending\" | \"firing\" | \"no_data\" | \"error\">"))]
    states: Option<Vec<State>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    folder_id: Option<String>,
    /// Only rules with all of these labels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    labels: Option<BTreeMap<String, String>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum FavoritesPart {
    Dashboards,
    Analyses,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum FavoritesDisplay {
    List,
    Cards,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum FavoritesOrder {
    /// The newest star first.
    Starred,
    Title,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FavoritesSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    kinds: Option<Vec<FavoritesPart>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    display: Option<FavoritesDisplay>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    order: Option<FavoritesOrder>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum RecentsPart {
    Dashboards,
    Analyses,
    /// The person's own queries of Explore.
    Queries,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecentsSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    kinds: Option<Vec<RecentsPart>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FolderSettings {
    folder_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    subfolders: Option<bool>,
    /// The person's own title for the block, never the folder's name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    title: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum OwnOrAll {
    Mine,
    All,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnalysesSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    scope: Option<OwnOrAll>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    shapes: Option<Vec<Shape>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub enum PanelRange {
    /// As the dashboard has it.
    #[serde(rename = "dashboard")]
    Dashboard,
    #[serde(rename = "15m")]
    Minutes15,
    #[serde(rename = "30m")]
    Minutes30,
    #[serde(rename = "1h")]
    Hour,
    #[serde(rename = "3h")]
    Hours3,
    #[serde(rename = "6h")]
    Hours6,
    #[serde(rename = "12h")]
    Hours12,
    #[serde(rename = "24h")]
    Hours24,
    #[serde(rename = "2d")]
    Days2,
    #[serde(rename = "7d")]
    Days7,
    #[serde(rename = "30d")]
    Days30,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub enum PanelRefresh {
    #[serde(rename = "off")]
    Off,
    #[serde(rename = "1m")]
    Minute,
    #[serde(rename = "5m")]
    Minutes5,
    #[serde(rename = "15m")]
    Minutes15,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PanelBlockSettings {
    dashboard_id: String,
    panel_id: String,
    /// The person's own title; without one the panel's, read with the panel.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    range: Option<PanelRange>,
    /// Fixed values of the dashboard's variables; the others are as in the dashboard.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional, type = "Record<string, unknown>"))]
    vars: Option<BTreeMap<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    refresh: Option<PanelRefresh>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GraphBlockSettings {
    /// A saved analysis that is an exploration.
    exploration_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    labels: Option<bool>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourcesSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    shapes: Option<Vec<Shape>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub enum ActivityPeriod {
    #[serde(rename = "lastVisit")]
    LastVisit,
    #[serde(rename = "7d")]
    Days7,
    #[serde(rename = "14d")]
    Days14,
}

/// Everything, or what belongs to one team or folder.
#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ActivitySettings {
    /// A team the person is a member of.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    team_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    folder_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    period: Option<ActivityPeriod>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum FromYouPart {
    Shares,
    Reports,
    Silences,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FromYouSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    kinds: Option<Vec<FromYouPart>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportsSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    scope: Option<OwnOrAll>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    only_problems: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum QuickAction {
    Dashboard,
    Explore,
    Datasource,
    Analysis,
    AlertRule,
    Report,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuickActionsSettings {
    /// In the order of the buttons.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    actions: Option<Vec<QuickAction>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NoteSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    title: Option<String>,
    /// Plain text, never HTML.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    text: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum LearnPart {
    Tip,
    Next,
    Handbook,
    Keys,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LearnSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    parts: Option<Vec<LearnPart>>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FirstStepsSettings {}

/// What the types do not say about the settings of a block.
trait Checked: Serialize + DeserializeOwned {
    fn check(&self) -> Result<(), String> {
        Ok(())
    }

    fn references(&self) -> References {
        References::default()
    }
}

/// A list that is there names at least one thing, each once.
fn check_list<T: PartialEq>(name: &str, list: &Option<Vec<T>>) -> Result<(), String> {
    let Some(list) = list else { return Ok(()) };
    if list.is_empty() {
        return Err(format!("{name} must name at least one; leave it out for all"));
    }
    if list.iter().enumerate().any(|(i, one)| list[..i].contains(one)) {
        return Err(format!("{name} names one twice"));
    }
    Ok(())
}

fn check_title(title: &Option<String>) -> Result<(), String> {
    let Some(title) = title else { return Ok(()) };
    if title.chars().count() > MAX_TITLE_CHARS {
        return Err(format!("title may have at most {MAX_TITLE_CHARS} characters"));
    }
    if title.chars().any(char::is_control) {
        return Err("title contains control characters".into());
    }
    Ok(())
}

/// Ids are bounded so that a wrong one is refused here and not looked for.
fn check_id(name: &str, id: &str) -> Result<(), String> {
    if id.is_empty() || id.chars().count() > MAX_ID_CHARS || id.chars().any(char::is_control) {
        return Err(format!("{name} needs 1 to {MAX_ID_CHARS} characters"));
    }
    Ok(())
}

impl Checked for AttentionSettings {
    fn check(&self) -> Result<(), String> {
        check_list("kinds", &self.kinds)
    }
}

impl Checked for AlertRulesSettings {
    fn check(&self) -> Result<(), String> {
        check_list("states", &self.states)?;
        if let Some(id) = &self.folder_id {
            check_id("folderId", id)?;
        }
        let labels = self.labels.iter().flatten();
        if labels.clone().count() > MAX_LABELS {
            return Err(format!("labels takes at most {MAX_LABELS} entries"));
        }
        for text in labels.flat_map(|(name, value)| [name, value]) {
            let chars = text.chars().count();
            if chars == 0 || chars > MAX_LABEL_CHARS || text.chars().any(char::is_control) {
                return Err(format!("labels: a name and a value need 1 to {MAX_LABEL_CHARS} characters"));
            }
        }
        Ok(())
    }

    fn references(&self) -> References {
        References { folder: self.folder_id.clone(), ..Default::default() }
    }
}

impl Checked for FavoritesSettings {
    fn check(&self) -> Result<(), String> {
        check_list("kinds", &self.kinds)
    }
}

impl Checked for RecentsSettings {
    fn check(&self) -> Result<(), String> {
        check_list("kinds", &self.kinds)
    }
}

impl Checked for FolderSettings {
    fn check(&self) -> Result<(), String> {
        check_id("folderId", &self.folder_id)?;
        check_title(&self.title)
    }

    fn references(&self) -> References {
        References { folder: Some(self.folder_id.clone()), ..Default::default() }
    }
}

impl Checked for AnalysesSettings {
    fn check(&self) -> Result<(), String> {
        check_list("shapes", &self.shapes)
    }
}

impl Checked for PanelBlockSettings {
    fn check(&self) -> Result<(), String> {
        check_id("dashboardId", &self.dashboard_id)?;
        check_id("panelId", &self.panel_id)?;
        check_title(&self.title)?;
        let vars = self.vars.as_ref().map(crate::routes::query::check_variables);
        vars.unwrap_or(Ok(())).map_err(|e| format!("vars: {}", e.message))
    }

    fn references(&self) -> References {
        References { panel: Some((self.dashboard_id.clone(), self.panel_id.clone())), ..Default::default() }
    }
}

impl Checked for GraphBlockSettings {
    fn check(&self) -> Result<(), String> {
        check_id("explorationId", &self.exploration_id)
    }

    fn references(&self) -> References {
        References { exploration: Some(self.exploration_id.clone()), ..Default::default() }
    }
}

impl Checked for SourcesSettings {
    fn check(&self) -> Result<(), String> {
        check_list("shapes", &self.shapes)
    }
}

impl Checked for ActivitySettings {
    fn check(&self) -> Result<(), String> {
        if self.team_id.is_some() && self.folder_id.is_some() {
            return Err("teamId and folderId exclude each other".into());
        }
        for (name, id) in [("teamId", &self.team_id), ("folderId", &self.folder_id)] {
            if let Some(id) = id {
                check_id(name, id)?;
            }
        }
        Ok(())
    }

    fn references(&self) -> References {
        References { team: self.team_id.clone(), folder: self.folder_id.clone(), ..Default::default() }
    }
}

impl Checked for FromYouSettings {
    fn check(&self) -> Result<(), String> {
        check_list("kinds", &self.kinds)
    }
}

impl Checked for ReportsSettings {}

impl Checked for QuickActionsSettings {
    fn check(&self) -> Result<(), String> {
        check_list("actions", &self.actions)
    }
}

impl Checked for NoteSettings {
    fn check(&self) -> Result<(), String> {
        check_title(&self.title)?;
        let text = self.text.as_deref().unwrap_or_default();
        if text.chars().count() > MAX_NOTE_CHARS {
            return Err(format!("text may have at most {MAX_NOTE_CHARS} characters"));
        }
        if text.chars().any(|c| c.is_control() && !matches!(c, '\n' | '\t')) {
            return Err("text contains control characters".into());
        }
        Ok(())
    }
}

impl Checked for LearnSettings {
    fn check(&self) -> Result<(), String> {
        check_list("parts", &self.parts)
    }
}

impl Checked for FirstStepsSettings {}

fn read<T: Checked>(settings: &Value) -> Result<(Value, References), String> {
    // Serde would take a list for the fields in their order.
    if !settings.is_object() {
        return Err("needs an object".into());
    }
    let settings: T = serde_json::from_value(settings.clone()).map_err(|e| e.to_string())?;
    settings.check()?;
    let stored = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
    Ok((stored, settings.references()))
}

/// The settings of a block as they are stored (what was sent as `null` is left out), and what they
/// refer to.
pub fn check(kind: BlockKind, settings: &Value) -> Result<(Value, References), String> {
    match kind {
        BlockKind::Attention => read::<AttentionSettings>(settings),
        BlockKind::AlertRules => read::<AlertRulesSettings>(settings),
        BlockKind::Favorites => read::<FavoritesSettings>(settings),
        BlockKind::Recents => read::<RecentsSettings>(settings),
        BlockKind::Folder => read::<FolderSettings>(settings),
        BlockKind::Analyses => read::<AnalysesSettings>(settings),
        BlockKind::Panel => read::<PanelBlockSettings>(settings),
        BlockKind::Graph => read::<GraphBlockSettings>(settings),
        BlockKind::Sources => read::<SourcesSettings>(settings),
        BlockKind::Activity => read::<ActivitySettings>(settings),
        BlockKind::FromYou => read::<FromYouSettings>(settings),
        BlockKind::Reports => read::<ReportsSettings>(settings),
        BlockKind::QuickActions => read::<QuickActionsSettings>(settings),
        BlockKind::Note => read::<NoteSettings>(settings),
        BlockKind::Learn => read::<LearnSettings>(settings),
        BlockKind::FirstSteps => read::<FirstStepsSettings>(settings),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn every_kind_takes_its_settings_and_no_others() {
        let ids = |kind| match kind {
            BlockKind::Folder => json!({ "folderId": "f" }),
            BlockKind::Panel => json!({ "dashboardId": "d", "panelId": "p" }),
            BlockKind::Graph => json!({ "explorationId": "e" }),
            _ => json!({}),
        };
        for kind in BlockKind::ALL {
            let mut settings = ids(kind);
            assert_eq!(check(kind, &settings).unwrap().0, settings, "{kind:?}: only what has to be there");
            settings["hintergrund"] = json!("rot");
            let refused = check(kind, &settings).unwrap_err();
            assert!(refused.contains("hintergrund"), "{kind:?}: {refused}");
        }
        for (kind, full) in [
            (BlockKind::Attention, json!({ "kinds": ["rules", "silences", "reports", "shares", "sources", "server"] })),
            (
                BlockKind::AlertRules,
                json!({ "states": ["firing", "no_data"], "folderId": "f", "labels": { "a": "b" } }),
            ),
            (BlockKind::Favorites, json!({ "kinds": ["analyses"], "display": "cards", "order": "title" })),
            (BlockKind::Recents, json!({ "kinds": ["dashboards", "analyses", "queries"] })),
            (BlockKind::Folder, json!({ "folderId": "f", "subfolders": true, "title": "Vertrieb" })),
            (BlockKind::Analyses, json!({ "scope": "mine", "shapes": ["graph", "trace"] })),
            (
                BlockKind::Panel,
                json!({ "dashboardId": "d", "panelId": "p", "title": "Offen", "range": "30d",
                        "vars": { "land": ["DE", "AT"] }, "refresh": "15m" }),
            ),
            (BlockKind::Graph, json!({ "explorationId": "e", "labels": false })),
            (BlockKind::Sources, json!({ "shapes": ["documents"] })),
            (BlockKind::Activity, json!({ "teamId": "t", "period": "lastVisit" })),
            (BlockKind::FromYou, json!({ "kinds": ["silences"] })),
            (BlockKind::Reports, json!({ "scope": "all", "onlyProblems": true })),
            (BlockKind::QuickActions, json!({ "actions": ["report", "alertRule", "dashboard"] })),
            (BlockKind::Note, json!({ "title": "Notiz", "text": "- Übergabe\n\t<b>kein HTML</b>" })),
            (BlockKind::Learn, json!({ "parts": ["keys", "tip"] })),
        ] {
            assert_eq!(check(kind, &full).unwrap().0, full, "{kind:?}");
        }
    }

    #[test]
    fn settings_out_of_bounds_are_refused() {
        let long = |n: usize| "ä".repeat(n);
        for (kind, settings, expect) in [
            (BlockKind::Attention, json!({ "kinds": [] }), "at least one"),
            (BlockKind::Attention, json!({ "kinds": ["rules", "rules"] }), "twice"),
            (BlockKind::Attention, json!({ "kinds": ["lager"] }), "unknown variant"),
            (BlockKind::AlertRules, json!({ "states": ["noData"] }), "unknown variant"),
            (BlockKind::AlertRules, json!({ "labels": { "": "x" } }), "labels"),
            (BlockKind::Folder, json!({}), "folderId"),
            (BlockKind::Folder, json!({ "folderId": "" }), "folderId"),
            (BlockKind::Folder, json!({ "folderId": "f", "title": long(201) }), "title"),
            (BlockKind::Panel, json!({ "dashboardId": "d" }), "panelId"),
            (BlockKind::Panel, json!({ "dashboardId": "d", "panelId": "p", "range": "90d" }), "unknown variant"),
            (BlockKind::Panel, json!({ "dashboardId": "d", "panelId": "p", "refresh": "10s" }), "unknown variant"),
            (BlockKind::Panel, json!({ "dashboardId": "d", "panelId": "p", "vars": { "1x": 1 } }), "vars"),
            (BlockKind::Graph, json!({ "explorationId": long(101) }), "explorationId"),
            (BlockKind::Activity, json!({ "teamId": "t", "folderId": "f" }), "exclude"),
            (BlockKind::Note, json!({ "text": long(4001) }), "4000"),
            (BlockKind::Note, json!({ "text": "a\u{0}b" }), "control"),
            (BlockKind::Note, json!({ "title": "a\nb" }), "control"),
            (BlockKind::Note, json!([]), "object"),
        ] {
            let refused = check(kind, &settings).unwrap_err();
            assert!(refused.contains(expect), "{kind:?} {settings}: {refused}");
        }
        assert!(check(BlockKind::Note, &json!({ "text": long(4000), "title": long(200) })).is_ok());
    }
}
