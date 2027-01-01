//! How a dashboard takes part in the selection (docs/api/settings-dashboards.md, "Selection"):
//! the table `dashboard_selection`, read and written with the dashboard. A panel without a row
//! gives and follows by the names it shows.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::app::AppState;
use crate::authz::{DatasourceAccess, OrgCtx, Permission};
use crate::dashboards::model::{DashboardModel, Panel, Variable, VariableType};
use crate::dashboards::variables::opening_value;
use crate::datasources::cache::canonical;
use crate::error::{ApiError, ApiResult};
use crate::routes::query::mentioned_names;
use crate::shapes::QueryItem;

/// Names a panel's row lists at most, for each of its lists.
const MAX_NAMES: usize = 50;

fn yes() -> bool {
    true
}

/// Which panels follow a selection.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MatchBy {
    /// Those that show a field of the same name.
    #[default]
    Names,
    /// Only those whose settings name a field.
    Settings,
}

/// What a panel does with the selection.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    #[default]
    GivesAndFollows,
    Gives,
    Follows,
    None,
}

impl Role {
    fn follows(self) -> bool {
        matches!(self, Self::GivesAndFollows | Self::Follows)
    }
}

/// A field a panel may be filtered by although its result does not show it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Release {
    /// The field as the data source calls it.
    pub field: String,
    /// The parameter of the stored query that takes the values, for sources whose queries cannot
    /// be narrowed otherwise (Cypher, GSQL): a constant variable of the dashboard whose value is
    /// a list. That value is what the query runs with while nothing is selected.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parameter: Option<String>,
    /// What the parameter's list holds.
    #[serde(default, skip_serializing_if = "ValueType::is_text")]
    pub values: ValueType,
}

/// How a parameter takes the values of a selection, which are sent as text.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ValueType {
    #[default]
    Text,
    Number,
}

impl ValueType {
    #[expect(clippy::trivially_copy_pass_by_ref, reason = "the form serde calls")]
    fn is_text(&self) -> bool {
        *self == Self::Text
    }
}

/// The variables of `model` that a release may name as its parameter: constants with a list. The
/// dashboard's own value never comes from a reader, so a run without a selection is always the
/// one the editor stored, also in a public link, a report or the release before.
pub fn parameters(model: &DashboardModel) -> BTreeSet<&str> {
    let constants = model.variables.iter().filter(|v| v.kind == VariableType::Constant);
    let lists = constants.filter(|v| match &v.current {
        Some(Value::Object(m)) => m.get("value").is_some_and(Value::is_array),
        current => current.as_ref().is_some_and(Value::is_array),
    });
    lists.map(|v| v.name.as_str()).collect()
}

/// A field of another panel under the name it has in this one.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mapping {
    pub field: String,
    pub here: String,
}

/// A dashboard's settings as a save sends them.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SentSelection {
    #[serde(default = "yes")]
    enabled: bool,
    #[serde(default)]
    match_by: MatchBy,
    #[serde(default = "yes")]
    at_source: bool,
    #[serde(default = "yes")]
    in_links: bool,
    #[serde(default)]
    panels: BTreeMap<String, SentPanel>,
}

/// One panel's settings as a save sends them.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SentPanel {
    #[serde(default)]
    role: Role,
    #[serde(default)]
    gives: Vec<String>,
    #[serde(default)]
    follows: Vec<Release>,
    #[serde(default)]
    mappings: Vec<Mapping>,
    /// Releases `follows` for the queries the panel has now, after they changed.
    #[serde(default)]
    renew: bool,
}

/// The dashboard's row.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSelection {
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub match_by: MatchBy,
    #[serde(default = "yes")]
    pub at_source: bool,
    #[serde(default = "yes")]
    pub in_links: bool,
}

impl Default for StoredSelection {
    fn default() -> Self {
        Self { enabled: true, match_by: MatchBy::Names, at_source: true, in_links: true }
    }
}

/// A panel's row.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPanelSelection {
    #[serde(default)]
    pub role: Role,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gives: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub follows: Vec<Release>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mappings: Vec<Mapping>,
    /// The queries `follows` was released for, with their sources and variables (`fingerprint`):
    /// others make it void, since the same name may be another column there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub released_for: Option<String>,
}

impl StoredPanelSelection {
    /// The fields released for the queries `panel` runs now.
    fn released(&self, model: &DashboardModel, panel: &Panel) -> &[Release] {
        if self.released_for.as_deref() == Some(fingerprint(model, panel).as_str()) { &self.follows } else { &[] }
    }
}

/// All rows of a dashboard.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stored {
    pub dashboard: StoredSelection,
    pub panels: BTreeMap<String, StoredPanelSelection>,
}

/// The settings in a dashboard's answer.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionView {
    #[serde(flatten)]
    dashboard: StoredSelection,
    panels: BTreeMap<String, PanelView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PanelView {
    role: Role,
    gives: Vec<String>,
    follows: Vec<Release>,
    mappings: Vec<Mapping>,
    /// `follows` holds for the queries the panel has now; false after they changed, until someone
    /// who may query their sources renews it.
    released: bool,
}

/// A change of the settings, checked and ready to be written with the dashboard.
#[derive(Debug)]
pub struct Change {
    dashboard: Option<StoredSelection>,
    panels: BTreeMap<String, StoredPanelSelection>,
}

/// What decides which rows and columns a panel's queries read: the queries, the source each runs
/// on when nobody picks another, and the variables they use as the dashboard stores them.
fn fingerprint(model: &DashboardModel, panel: &Panel) -> String {
    let targets: Vec<Value> = panel
        .targets
        .iter()
        .map(|t| {
            let steps = crate::routes::query::graph_steps_of(&panel.transformations, &t.ref_id);
            json!([t.ref_id, model.default_source(&t.datasource_id), canonical(&t.query), steps])
        })
        .collect();
    let used = used_variables(model, panel);
    hex::encode(Sha256::digest(json!([targets, used]).to_string()))
}

/// The words of every text in `value`, keys included.
fn collect_words<'v>(value: &'v Value, words: &mut BTreeSet<&'v str>) {
    let mut add = |text: &'v str| words.extend(text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')));
    match value {
        Value::String(text) => add(text),
        Value::Array(items) => items.iter().for_each(|v| collect_words(v, words)),
        Value::Object(fields) => {
            fields.keys().for_each(|key| add(key));
            fields.values().for_each(|v| collect_words(v, words));
        }
        _ => {}
    }
}

/// The variables the queries of `panel` may use, and those their own queries name, without how the
/// bar shows them. A query uses each one whose name is a word of it, with `$` or without (the
/// declared parameters of GSQL); an installed one does not show its parameters, so it may use all.
fn used_variables<'m>(model: &'m DashboardModel, panel: &Panel) -> BTreeMap<&'m str, Value> {
    let uses = crate::routes::query::panel_uses(panel);
    let mut words = BTreeSet::new();
    collect_words(&uses, &mut words);
    let every = panel.targets.iter().any(|t| t.query.get("installed").is_some());
    let used = |v: &&Variable| every && v.kind != VariableType::Adhoc || words.contains(v.name.as_str());
    let mut found = BTreeMap::new();
    let mut open: Vec<Vec<&Variable>> = vec![model.variables.iter().filter(used).collect()];
    while let Some(named) = open.pop() {
        for v in named {
            if found.contains_key(v.name.as_str()) {
                continue;
            }
            let mut stored = json!(v);
            if let Some(fields) = stored.as_object_mut() {
                fields.remove("label");
                fields.remove("hide");
            }
            let names = mentioned_names(&stored);
            open.push(model.variables.iter().filter(|v| names.contains(&v.name)).collect());
            found.insert(v.name.as_str(), canonical(&stored));
        }
    }
    found
}

/// Whether the server and the organization have the selection on.
pub async fn switched_on(state: &AppState, org_id: &str) -> ApiResult<bool> {
    let on = |v: Value| v.as_bool().unwrap_or(false);
    Ok(on(crate::settings::get(state, "cross_filter.enabled").await?)
        && on(crate::settings::get_org(state, org_id, "cross_filter.org_enabled").await?))
}

/// The rows of a dashboard. What a later version wrote and this one cannot read takes no part: a
/// panel someone kept out must not follow because its row is not understood.
pub async fn read(conn: &mut sqlx::AnyConnection, dashboard_id: &str) -> ApiResult<Stored> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT panel_id, doc FROM dashboard_selection WHERE dashboard_id = $1")
            .bind(dashboard_id)
            .fetch_all(&mut *conn)
            .await?;
    let mut stored = Stored::default();
    for (panel, doc) in rows {
        if panel.is_empty() {
            stored.dashboard =
                serde_json::from_str(&doc).unwrap_or(StoredSelection { enabled: false, ..StoredSelection::default() });
        } else {
            let doc = serde_json::from_str(&doc)
                .unwrap_or(StoredPanelSelection { role: Role::None, ..StoredPanelSelection::default() });
            stored.panels.insert(panel, doc);
        }
    }
    Ok(stored)
}

/// The settings as a dashboard's answer shows them; `None` while the selection is off.
pub async fn view(
    state: &AppState,
    ctx: &OrgCtx,
    dashboard_id: &str,
    model: &Value,
) -> ApiResult<Option<SelectionView>> {
    if !switched_on(state, &ctx.org_id).await? {
        return Ok(None);
    }
    let stored = read(&mut *state.db.acquire().await?, dashboard_id).await?;
    let mut panels = BTreeMap::new();
    // One this version cannot read runs no panel.
    let model = crate::dashboards::model::parse(model.clone()).ok();
    for (id, row) in stored.panels {
        let Some(model) = &model else { break };
        let Some(panel) = model.panels.iter().find(|p| p.id == id) else { continue };
        let released = !row.follows.is_empty()
            && resolved(state, ctx, panel).await?.is_some_and(|p| !row.released(model, &p).is_empty());
        let StoredPanelSelection { role, gives, follows, mappings, .. } = row;
        panels.insert(id, PanelView { role, gives, follows, mappings, released });
    }
    Ok(Some(SelectionView { dashboard: stored.dashboard, panels }))
}

/// The panel with the queries it runs: a linked library panel's or analysis's own. `None` when
/// what it links is gone.
async fn resolved(state: &AppState, ctx: &OrgCtx, panel: &Panel) -> ApiResult<Option<Panel>> {
    match crate::dashboards::linked_content(&state.db, &ctx.org_id, panel).await {
        Ok(linked) => Ok(Some(linked.unwrap_or_else(|| panel.clone()))),
        Err(e) if e.code == "not_found" => Ok(None),
        Err(e) => Err(e),
    }
}

/// The settings a save sends for the whole dashboard (`dashboard_id`: `None` for a new one),
/// against the model it saves.
pub async fn check(
    state: &AppState,
    ctx: &OrgCtx,
    dashboard_id: Option<&str>,
    model: &DashboardModel,
    sent: SentSelection,
) -> ApiResult<Change> {
    let SentSelection { enabled, match_by, at_source, in_links, panels } = sent;
    let panels = check_panels(state, ctx, dashboard_id, model, panels).await?;
    Ok(Change { dashboard: Some(StoredSelection { enabled, match_by, at_source, in_links }), panels })
}

/// The settings a save of one panel sends.
pub async fn check_panel(
    state: &AppState,
    ctx: &OrgCtx,
    dashboard_id: &str,
    model: &DashboardModel,
    panel_id: &str,
    sent: SentPanel,
) -> ApiResult<Change> {
    let panels = BTreeMap::from([(panel_id.to_string(), sent)]);
    Ok(Change { dashboard: None, panels: check_panels(state, ctx, Some(dashboard_id), model, panels).await? })
}

/// Releasing a field lets every reader find out which of its values the panel's rows have, so it
/// takes `datasources:query` on every source of the panel, as its queries do. Without it a list
/// may stay or get shorter. A release the queries have left behind stays void until someone
/// renews it on purpose: the same name may be another column now.
async fn check_panels(
    state: &AppState,
    ctx: &OrgCtx,
    dashboard_id: Option<&str>,
    model: &DashboardModel,
    sent: BTreeMap<String, SentPanel>,
) -> ApiResult<BTreeMap<String, StoredPanelSelection>> {
    if !switched_on(state, &ctx.org_id).await? {
        return Err(invalid("the selection is switched off").because("selection.off"));
    }
    let before = match dashboard_id {
        Some(id) => read(&mut *state.db.acquire().await?, id).await?,
        None => Stored::default(),
    };
    let access = DatasourceAccess::load(&state.db, ctx).await?;
    let mut out = BTreeMap::new();
    for (id, sent) in sent {
        let panel =
            model.panels.iter().find(|p| p.id == id).ok_or_else(|| {
                invalid(format!("the dashboard has no panel {id:?}")).because("selection.panel_unknown")
            })?;
        let SentPanel { role, gives, follows, mappings, renew } = sent;
        check_names(gives.iter())?;
        check_names(follows.iter().map(|r| &r.field))?;
        let known = parameters(model);
        if let Some(name) = follows.iter().filter_map(|r| r.parameter.as_deref()).find(|p| !known.contains(p)) {
            return Err(invalid(format!("{name:?} is no constant variable of the dashboard with a list"))
                .because("selection.parameter")
                .param("name", name));
        }
        check_names(mappings.iter().map(|m| &m.field))?;
        check_names(mappings.iter().map(|m| &m.here))?;
        let mut row = StoredPanelSelection { role, gives, follows, mappings, released_for: None };
        if !row.follows.is_empty() {
            let panel = resolved(state, ctx, panel).await?.ok_or_else(ApiError::not_found)?;
            let now = fingerprint(model, &panel);
            let old = before.panels.get(&id);
            let kept = old.is_some_and(|o| row.follows.iter().all(|r| o.follows.contains(r)));
            let old_stamp = old.and_then(|o| o.released_for.clone());
            let may = panel
                .targets
                .iter()
                .all(|t| access.allows(Permission::DatasourcesQuery, model.default_source(&t.datasource_id)));
            row.released_for = if kept && !renew {
                old_stamp
            } else if may {
                Some(now)
            } else {
                return Err(ApiError::forbidden(
                    "releasing a field takes the permission to query the panel's data sources",
                )
                .with_field("selection")
                .because("selection.release_forbidden"));
            };
        }
        out.insert(id, row);
    }
    Ok(out)
}

fn invalid(message: impl Into<String>) -> ApiError {
    ApiError::validation(message.into()).with_field("selection")
}

fn check_names<'a>(names: impl Iterator<Item = &'a String>) -> ApiResult<()> {
    let max = crate::shapes::MAX_FILTER_KEY_CHARS;
    let mut count = 0;
    for name in names {
        count += 1;
        let chars = name.chars().count();
        if count > MAX_NAMES || chars == 0 || chars > max || name.chars().any(char::is_control) {
            return Err(invalid(format!(
                "a list takes at most {MAX_NAMES} names of 1 to {max} characters, no control characters"
            ))
            .because("selection.names")
            .param("max", MAX_NAMES)
            .param("chars", max));
        }
    }
    Ok(())
}

/// Writes a change in the transaction that saves the dashboard, and forgets the rows of panels
/// the model no longer has.
pub async fn write(
    tx: &mut sqlx::AnyConnection,
    dashboard_id: &str,
    model: &DashboardModel,
    change: Option<&Change>,
) -> ApiResult<()> {
    let stored: Vec<(String,)> = sqlx::query_as("SELECT panel_id FROM dashboard_selection WHERE dashboard_id = $1")
        .bind(dashboard_id)
        .fetch_all(&mut *tx)
        .await?;
    let kept: BTreeSet<&str> = model.panels.iter().map(|p| p.id.as_str()).collect();
    let whole = change.is_some_and(|c| c.dashboard.is_some());
    let replaced = |id: &str| whole || change.is_some_and(|c| c.panels.contains_key(id));
    for (id,) in &stored {
        if replaced(id) || (!id.is_empty() && !kept.contains(id.as_str())) {
            sqlx::query("DELETE FROM dashboard_selection WHERE dashboard_id = $1 AND panel_id = $2")
                .bind(dashboard_id)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
    }
    let Some(change) = change else { return Ok(()) };
    let mut rows: Vec<(&str, String)> = Vec::new();
    if let Some(dashboard) = change.dashboard.as_ref().filter(|d| **d != StoredSelection::default()) {
        rows.push(("", json!(dashboard).to_string()));
    }
    let differs = |row: &StoredPanelSelection| *row != StoredPanelSelection::default();
    rows.extend(
        change.panels.iter().filter(|(_, row)| differs(row)).map(|(id, row)| (id.as_str(), json!(row).to_string())),
    );
    for (id, doc) in rows {
        sqlx::query("INSERT INTO dashboard_selection (dashboard_id, panel_id, doc) VALUES ($1, $2, $3)")
            .bind(dashboard_id)
            .bind(id)
            .bind(doc)
            .execute(&mut *tx)
            .await?;
    }
    Ok(())
}

/// Whether and by which released fields a panel follows a selection at its sources.
pub struct Following {
    /// Why it does not.
    pub refused: Option<(&'static str, &'static str)>,
    released: Vec<Release>,
    /// The source each query was released on, by `refId`: a reader may pick another one, where
    /// the same name may be another column.
    sources: BTreeMap<String, String>,
    /// The variables with another value than the dashboard stores (`changed_variables`).
    changed: BTreeSet<String>,
}

impl Following {
    fn new(refused: Option<(&'static str, &'static str)>) -> Self {
        Self { refused, released: Vec::new(), sources: BTreeMap::new(), changed: BTreeSet::new() }
    }

    /// What an editor released of `field` for the query and source that `item` runs. What was
    /// released for one table is not for another, so every variable with another value must be
    /// one the query takes `only_a_value` of (`DataSourcePlugin::only_a_value`).
    pub fn release(&self, item: &QueryItem, field: &str, only_a_value: impl Fn(&str) -> bool) -> Option<&Release> {
        let released_on = self.sources.get(&item.ref_id)?;
        let release = self.released.iter().find(|r| r.field == field && *released_on == item.datasource_id)?;
        self.changed.iter().all(|v| only_a_value(v)).then_some(release)
    }
}

/// The variables that `given`, the values of a request, sets to something else than the value the
/// dashboard opens with (one that opens with none counts only where `panel` may use it), those whose options depend on such a one (an "All" of theirs is another
/// list), and the inputs of `panel`'s search template bound to one.
fn changed_variables(model: &DashboardModel, panel: &Panel, given: &BTreeMap<String, Value>) -> BTreeSet<String> {
    let text = |value: &Value| value.as_str().map_or_else(|| value.to_string(), str::to_string);
    let texts = |value: &Value| {
        let mut texts: Vec<String> = match value {
            Value::Array(items) => items.iter().map(text).collect(),
            one => vec![text(one)],
        };
        texts.sort();
        texts
    };
    let variables = || model.variables.iter().filter(|v| v.kind != VariableType::Adhoc);
    let used = used_variables(model, panel);
    let differs = |v: &Variable, now: &Value| match opening_value(v) {
        Some(opening) => texts(now) != texts(&opening),
        None => used.contains_key(v.name.as_str()),
    };
    let mut changed: BTreeSet<String> =
        variables().filter(|v| given.get(&v.name).is_some_and(|now| differs(v, now))).map(|v| v.name.clone()).collect();
    loop {
        let more: Vec<String> = variables()
            .filter(|v| !changed.contains(&v.name) && !mentioned_names(&json!(v)).is_disjoint(&changed))
            .map(|v| v.name.clone())
            .collect();
        if more.is_empty() {
            break;
        }
        changed.extend(more);
    }
    let bound: Vec<(&String, bool)> = panel
        .template_inputs
        .iter()
        .map(|(name, i)| (name, i.value.is_none() && i.variable.as_ref().is_some_and(|v| changed.contains(v))))
        .collect();
    for (name, differs) in bound {
        if differs {
            changed.insert(name.clone());
        } else {
            changed.remove(name);
        }
    }
    changed
}

/// The rules for a run of `panel` (with the queries it runs, `linked_content`) with the selection
/// `asked` and the values `given` for the variables; `None` when there is nothing to do or to
/// learn from the run.
pub async fn following(
    state: &AppState,
    org_id: &str,
    asked: &super::Asked<'_>,
    model: &DashboardModel,
    panel: &Panel,
    given: &BTreeMap<String, Value>,
) -> ApiResult<Option<Following>> {
    let refused = |reason, message| Following::new(Some((reason, message)));
    let off = || refused("selection.off", "the selection is switched off");
    if !switched_on(state, org_id).await? {
        return Ok((!asked.filters.is_empty()).then(off));
    }
    if asked.filters.is_empty() {
        return Ok(Some(Following::new(None)));
    }
    let mut stored = read(&mut *state.db.acquire().await?, asked.dashboard_id).await?;
    let row = stored.panels.remove(asked.panel_id).unwrap_or_default();
    Ok(Some(if !stored.dashboard.enabled {
        off()
    } else if !row.role.follows() {
        refused("selection.not_following", "this panel does not follow the selection")
    } else if !stored.dashboard.at_source {
        refused("selection.loaded_rows_only", "this dashboard filters only the rows it has loaded")
    } else {
        let source = |id: &str| model.default_source(id).to_string();
        Following {
            refused: None,
            released: row.released(model, panel).to_vec(),
            sources: panel.targets.iter().map(|t| (t.ref_id.clone(), source(&t.datasource_id))).collect(),
            changed: changed_variables(model, panel, given),
        }
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Without a stored value nobody can say whether a value is another one, which matters only to
    /// a panel that may use the variable.
    #[test]
    fn a_variable_that_opens_with_nothing_counts_where_the_panel_may_use_it() {
        let changed = |query: Value| {
            let model = json!({
                "schemaVersion": 2, "title": "t", "timeRange": { "from": "now-6h", "to": "now" },
                "variables": [
                    { "name": "land", "type": "query", "datasourceId": "s", "query": { "sql": "SELECT land FROM l" } },
                    { "name": "ort", "type": "query", "datasourceId": "s",
                      "query": { "sql": "SELECT ort FROM o WHERE land = $land" } },
                    { "name": "art", "type": "constant", "current": "a" }],
                "panels": [{ "id": "p", "type": "table", "title": "p", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                             "targets": [{ "refId": "A", "datasourceId": "s", "query": query }] }]
            });
            let model = crate::dashboards::model::parse(model).unwrap();
            let given = [("land", "AT"), ("ort", "Wien"), ("art", "b")];
            let given = given.map(|(name, value)| (name.to_string(), json!(value))).into();
            changed_variables(&model, &model.panels[0], &given).into_iter().collect::<Vec<_>>()
        };
        assert_eq!(changed(json!({ "sql": "SELECT name FROM kunden" })), ["art"]);
        assert_eq!(changed(json!({ "sql": "SELECT name FROM kunden WHERE ort = $ort" })), ["art", "land", "ort"]);
        assert_eq!(changed(json!({ "gsql": "INTERPRET QUERY (STRING land) { PRINT land; }" })), ["art", "land", "ort"]);
        assert_eq!(changed(json!({ "installed": "umsatz" })), ["art", "land", "ort"]);
    }

    /// A release falls with the stored value of a variable the query reads without `$` too.
    #[test]
    fn a_release_belongs_to_the_variables_a_query_declares() {
        let print = |query: Value, stored: &str| {
            let model = json!({
                "schemaVersion": 2, "title": "t", "timeRange": { "from": "now-6h", "to": "now" },
                "variables": [{ "name": "art", "type": "constant", "current": stored }],
                "panels": [{ "id": "p", "type": "table", "title": "p", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                             "targets": [{ "refId": "A", "datasourceId": "s", "query": query }] }]
            });
            let model = crate::dashboards::model::parse(model).unwrap();
            fingerprint(&model, &model.panels[0])
        };
        for (query, falls) in [
            (json!({ "gsql": "INTERPRET QUERY (\nSTRING ort,\nart STRING) { PRINT ort; }" }), true),
            (json!({ "installed": "umsatz" }), true),
            (json!({ "sql": "SELECT $art" }), true),
            (json!({ "sql": "SELECT land FROM kunden" }), false),
        ] {
            assert_eq!(print(query.clone(), "a") != print(query.clone(), "b"), falls, "{query}");
        }
    }
}
