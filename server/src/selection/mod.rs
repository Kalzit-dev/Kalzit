//! The selection of a dashboard: a value or range marked in one panel narrows the others
//! (docs/api/datasources.md, "Selection"). A panel's run brings the selection as filters; this
//! module decides which of them its stored queries take, and each answer says what became of
//! every one.
//!
//! A reader learns nothing from it that the panel does not show. A filter names either a field of
//! the result, where the query shows that the field is that column and nothing else
//! (`DataSourcePlugin::filter_key`), or one an editor released on the panel (`settings`). Any
//! other name gets one answer, whether the source knows it or not.

pub mod settings;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::app::AppState;
use crate::authz::OrgCtx;
use crate::datasources::cache::canonical;
use crate::datasources::{self, Shown};
use crate::error::{ApiError, ApiResult};
use crate::shapes::{
    AdhocFilter, ErrorBody, FilterOutcome, FilterStatus, Notice, NoticeSeverity, QueryItem, QueryOutcome,
    QueryResponse, QueryResult, SelectionOutcome, TimeRange,
};
use settings::{Following, Release, ValueType};

/// Queries whose result fields are remembered at most, and names of one of them.
const MAX_REMEMBERED: usize = 2_000;
const MAX_REMEMBERED_NAMES: usize = 500;
/// People, each on one dashboard, whose selections of the last minute are counted at most.
const MAX_COUNTED: usize = 10_000;
const MINUTE_MS: i64 = 60_000;

type Key = [u8; 32];

/// The selection sent with one panel's run, and where it was made.
pub struct Asked<'a> {
    pub dashboard_id: &'a str,
    pub panel_id: &'a str,
    pub filters: Vec<AdhocFilter>,
    /// Asked before: a live subscription being checked again counts as no new selection.
    pub counted: bool,
}

impl Asked<'_> {
    /// Checks the form of the filters; what they name is never a reason to refuse the run.
    pub fn check(&self) -> ApiResult<()> {
        crate::shapes::check_filters(&self.filters).map_err(|e| {
            ApiError::validation(format!("filters: {e}"))
                .with_field("filters")
                .because("query.filters_invalid")
                .param("detail", e)
        })
    }
}

/// The names in a query's last whole result.
#[derive(Debug, Default, PartialEq)]
struct Fields {
    names: BTreeSet<String>,
    /// Labels of its series that are no fields of their own.
    labels: BTreeSet<String>,
}

impl Fields {
    fn of(result: &QueryResult) -> Self {
        let mut out = Self::default();
        match result {
            QueryResult::Frame { frame } => {
                out.names.extend(frame.fields().iter().map(|f| f.name.clone()).take(MAX_REMEMBERED_NAMES));
                let labels = frame.fields().iter().filter_map(|f| f.labels.as_ref()).flat_map(BTreeMap::keys);
                for label in labels.filter(|l| !out.names.contains(*l)) {
                    if out.labels.len() < MAX_REMEMBERED_NAMES {
                        out.labels.insert(label.clone());
                    }
                }
            }
            QueryResult::Documents { documents } => {
                out.names.extend(documents.schema.iter().map(|f| f.path.clone()).take(MAX_REMEMBERED_NAMES));
            }
            QueryResult::Graph { .. } | QueryResult::Trace { .. } => {}
        }
        out
    }
}

/// What this server remembers for the selection, in memory only.
#[derive(Default)]
pub struct Memory {
    fields: Mutex<Remembered>,
    counted: Mutex<HashMap<String, (i64, HashSet<Key>)>>,
}

#[derive(Default)]
struct Remembered {
    by_query: HashMap<Key, Arc<Fields>>,
    /// Oldest first.
    order: VecDeque<Key>,
}

impl Memory {
    fn fields(&self, key: &Key) -> Option<Arc<Fields>> {
        self.fields.lock().unwrap_or_else(PoisonError::into_inner).by_query.get(key).cloned()
    }

    /// Keeps the names of a result. One without rows may lack names the query has, so it never
    /// replaces what is known, and without any name it says nothing.
    fn remember(&self, key: Key, fields: Fields, empty: bool) {
        if empty && (fields == Fields::default() || self.fields(&key).is_some()) {
            return;
        }
        let mut kept = self.fields.lock().unwrap_or_else(PoisonError::into_inner);
        if kept.by_query.insert(key, Arc::new(fields)).is_none() {
            kept.order.push_back(key);
            if kept.order.len() > MAX_REMEMBERED
                && let Some(oldest) = kept.order.pop_front()
            {
                kept.by_query.remove(&oldest);
            }
        }
    }

    /// Counts a selection of `person` (on one dashboard) once a minute, however many panels follow
    /// it; the wait when it is one more than `most`.
    fn count(&self, person: &str, selection: Key, most: usize, now_ms: i64) -> Result<(), Duration> {
        let mut counted = self.counted.lock().unwrap_or_else(PoisonError::into_inner);
        if counted.len() >= MAX_COUNTED && !counted.contains_key(person) {
            counted.retain(|_, (start, _)| now_ms - *start < MINUTE_MS);
        }
        let (start, seen) = counted.entry(person.to_string()).or_insert_with(|| (now_ms, HashSet::new()));
        if now_ms - *start >= MINUTE_MS {
            *start = now_ms;
            seen.clear();
        }
        if seen.len() >= most && !seen.contains(&selection) {
            let left = u64::try_from(*start + MINUTE_MS - now_ms).unwrap_or(0);
            return Err(Duration::from_millis(left));
        }
        seen.insert(selection);
        Ok(())
    }
}

fn no_rows(result: &QueryResult) -> bool {
    match result {
        QueryResult::Frame { frame } => frame.rows() == 0,
        QueryResult::Documents { documents } => documents.documents.is_empty(),
        QueryResult::Graph { .. } | QueryResult::Trace { .. } => false,
    }
}

fn digest(value: &Value) -> Key {
    Sha256::digest(value.to_string()).into()
}

/// Refuses a selection beyond the ones a person may make in a minute
/// (`cross_filter.requests_per_minute`). A selection is a set of filters on one dashboard; the
/// panels that follow it under the same names count once.
async fn count(state: &AppState, ctx: &OrgCtx, asked: &Asked<'_>) -> ApiResult<()> {
    let most = crate::settings::get(state, "cross_filter.requests_per_minute").await?.as_u64().unwrap_or(120);
    let mut parts: Vec<Value> =
        asked.filters.iter().map(|f| json!([f.key, f.operator, f.value, f.values, f.upper_included])).collect();
    parts.sort_by_cached_key(Value::to_string);
    let selection = digest(&json!(parts));
    let person = json!([ctx.user.id, asked.dashboard_id]).to_string();
    let most = usize::try_from(most).unwrap_or(usize::MAX);
    state.selection.count(&person, selection, most, state.clock.now_ms()).map_err(|wait| {
        ApiError::rate_limited("too many selections in a minute", wait).because("selection.too_many").param("max", most)
    })
}

/// What a panel's queries were asked to do with a selection.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Plan {
    /// The filters of the selection as each query takes them: the place among those sent, and the
    /// filter under the source's own name.
    taken: BTreeMap<String, Vec<(usize, AdhocFilter)>>,
    /// Those a query takes through a parameter: the place, the parameter and its values.
    bound: BTreeMap<String, Vec<(usize, String, Value)>>,
    outcomes: BTreeMap<String, Vec<FilterOutcome>>,
    /// Queries that carry the filters themselves (`DataSourcePlugin::selection_in_query`).
    in_query: BTreeSet<String>,
    /// The items as stored, for a run without the selection.
    plain: BTreeMap<String, QueryItem>,
    keys: BTreeMap<String, Key>,
}

fn not_applied(key: &str, reason: &str, message: &str) -> FilterOutcome {
    FilterOutcome {
        key: key.to_string(),
        status: FilterStatus::NotApplied,
        reason: Some(reason.to_string()),
        params: None,
        message: Some(message.to_string()),
    }
}

fn refused_by(key: &str, detail: &datasources::Detail) -> FilterOutcome {
    let params: BTreeMap<String, String> = detail.params.clone();
    FilterOutcome { params: (!params.is_empty()).then_some(params), ..not_applied(key, detail.reason, &detail.message) }
}

const REFUSED: (&str, &str) = ("selection.refused", "the data source could not apply the filter");

/// Whether `reason` is Kalzit's own about a filter, which names nothing but the filter.
fn about_the_filter(reason: &str) -> bool {
    reason.split_once('.').is_some_and(|(_, what)| what.starts_with("filter")) || reason == "promql.backtick"
}

/// What decides which fields a query's result has.
fn memory_key(org_id: &str, updated_at: i64, item: &QueryItem, variables: &BTreeMap<String, Value>) -> Key {
    let steps: Vec<Value> = item.steps.iter().map(canonical).collect();
    digest(&json!([org_id, item.datasource_id, updated_at, canonical(&item.query), steps, variables]))
}

/// Puts the filters of a selection into `items`, each where its query can take it, and says
/// about the others why not. Without a selection only the queries' keys are worked out, so that
/// the run fills the memory.
#[allow(clippy::too_many_arguments)]
pub async fn plan(
    state: &AppState,
    ctx: &OrgCtx,
    asked: &Asked<'_>,
    following: &Following,
    items: &mut [QueryItem],
    variables: &BTreeMap<String, Value>,
    parameters: &BTreeSet<&str>,
    range: TimeRange,
) -> ApiResult<Plan> {
    let mut plan = Plan::default();
    if !asked.filters.is_empty() && following.refused.is_none() && !asked.counted {
        count(state, ctx, asked).await?;
    }
    for item in items {
        // A missing source is the query's own error, which its run answers.
        let source = datasources::resolve_in_org(&state.db, &ctx.org_id, &item.datasource_id).await.ok();
        let key = source.as_ref().map(|ds| memory_key(&ctx.org_id, ds.updated_at, item, variables));
        if let Some(key) = key {
            plan.keys.insert(item.ref_id.clone(), key);
        }
        if asked.filters.is_empty() {
            continue;
        }
        if let Some((reason, message)) = following.refused {
            let all = asked.filters.iter().map(|f| not_applied(&f.key, reason, message)).collect();
            plan.outcomes.insert(item.ref_id.clone(), all);
            continue;
        }
        let known = key.and_then(|k| state.selection.fields(&k));
        let source = source.and_then(|ds| {
            let kind = state.datasources.kind_in_org(&ds.org_id, &ds.kind)?;
            Some((ds, kind))
        });
        if source.as_ref().is_some_and(|(_, kind)| kind.plugin.selection_in_query()) {
            plan.in_query.insert(item.ref_id.clone());
        }
        let mut names: BTreeMap<&str, Result<String, FilterOutcome>> = BTreeMap::new();
        let mut outcomes = Vec::with_capacity(asked.filters.len());
        let (mut taken, mut bound) = (Vec::new(), Vec::new());
        // Whether what is released still is, with the values of this run.
        let mut known_to_hold = None;
        for (i, f) in asked.filters.iter().enumerate() {
            let mut release = following.release(item, &f.key);
            if release.is_some() {
                let holds = match (known_to_hold, &source) {
                    (Some(known), _) => known,
                    (None, None) => false,
                    (None, Some((ds, kind))) => {
                        let changed = &following.changed;
                        datasources::only_values(state, &ctx.user.id, ds, kind, &item.query, changed).await
                    }
                };
                release = release.filter(|_| holds);
                known_to_hold = Some(holds);
            }
            let done = if let Some((release, name)) = release.and_then(|r| Some((r, r.parameter.as_deref()?))) {
                let free = parameters.contains(name) && !bound.iter().any(|(_, n, _)| n == name);
                let values = bound_values(state, ctx, source.as_ref(), item, f, release, name, free).await;
                values.map(|v| bound.push((i, name.to_string(), v)))
            } else {
                if !names.contains_key(f.key.as_str()) {
                    let known = known.as_deref();
                    let name =
                        source_name(state, ctx, source.as_ref(), item, known, release.is_some(), &f.key, range).await;
                    names.insert(&f.key, name);
                }
                let name = names[f.key.as_str()].clone();
                name.map(|key| taken.push((i, tidy(AdhocFilter { key, ..f.clone() }))))
            };
            outcomes.push(match done {
                Ok(()) => FilterOutcome {
                    key: f.key.clone(),
                    status: FilterStatus::Applied,
                    reason: None,
                    params: None,
                    message: None,
                },
                Err(outcome) => outcome,
            });
        }
        plan.plain.insert(item.ref_id.clone(), item.clone());
        plan.outcomes.insert(item.ref_id.clone(), outcomes);
        plan.taken.insert(item.ref_id.clone(), taken);
        plan.bound.insert(item.ref_id.clone(), bound);
        plan.fill(item);
    }
    Ok(plan)
}

/// The values of a list in one order and once each, so equal selections share an answer of the
/// cache.
fn tidy(mut filter: AdhocFilter) -> AdhocFilter {
    use crate::shapes::FilterOperator::{In, NotIn};
    if matches!(filter.operator, In | NotIn) {
        filter.values.sort();
        filter.values.dedup();
    }
    filter
}

/// The values of `filter` as the list its parameter `name` takes, where the query has one.
/// `free`: the dashboard declares the parameter, and no other filter has it.
#[expect(clippy::too_many_arguments, reason = "what decides about one parameter, passed through")]
async fn bound_values(
    state: &AppState,
    ctx: &OrgCtx,
    source: Option<&(datasources::Datasource, Arc<datasources::Kind>)>,
    item: &QueryItem,
    filter: &AdhocFilter,
    release: &Release,
    name: &str,
    free: bool,
) -> Result<Value, FilterOutcome> {
    use crate::shapes::FilterOperator::{Equal, In};
    let refused = |reason, message| Err(not_applied(&filter.key, reason, message));
    let Some((ds, kind)) = source else { return refused(REFUSED.0, REFUSED.1) };
    if !free {
        let message = "the parameter for this field is no list of the dashboard, or another filter has it";
        return refused("selection.parameter", message);
    }
    let filter = tidy(filter.clone());
    let texts: Option<Vec<&str>> = match filter.operator {
        Equal => Some(vec![filter.value.as_str()]),
        In => filter.values.iter().map(Option::as_deref).collect(),
        _ => None,
    };
    let Some(texts) = texts else {
        return refused("selection.parameter_values", "a parameter takes a list of values, without \"no value\"");
    };
    let typed: Option<Vec<Value>> = texts
        .into_iter()
        .map(|t| match release.values {
            ValueType::Text => Some(json!(t)),
            ValueType::Number => t.parse::<i64>().map(Value::from).ok().or_else(|| {
                let number = t.parse::<f64>().ok()?;
                serde_json::Number::from_f64(number).map(Value::Number)
            }),
        })
        .collect();
    let Some(typed) = typed else {
        return refused("selection.parameter_values", "the parameter takes only numbers");
    };
    let values = Value::Array(typed);
    match datasources::filter_parameter(state, &ctx.user.id, ds, kind, &item.query, name, &values).await {
        Ok(()) => Ok(values),
        Err(datasources::SourceError::Rejected(d)) if about_the_filter(d.reason) => Err(refused_by(&filter.key, &d)),
        Err(_) => refused(REFUSED.0, REFUSED.1),
    }
}

/// The name the source has for the field `name`, or what to answer when the query cannot be
/// filtered by it. A released name goes through the source's own mapping too: a name it does not
/// have, or cannot compare as a whole value, would filter by something else.
#[expect(clippy::too_many_arguments, reason = "what decides about one name, passed through")]
async fn source_name(
    state: &AppState,
    ctx: &OrgCtx,
    source: Option<&(datasources::Datasource, Arc<datasources::Kind>)>,
    item: &QueryItem,
    known: Option<&Fields>,
    released: bool,
    name: &str,
    range: TimeRange,
) -> Result<String, FilterOutcome> {
    let Some((ds, kind)) = source else { return Err(not_applied(name, REFUSED.0, REFUSED.1)) };
    if !kind.plugin.adhoc_filters() && !kind.plugin.selection_in_query() {
        let message = "this data source cannot apply filters to a stored query";
        return Err(not_applied(name, "query.filters_unsupported", message));
    }
    let ask = async |label: bool, released: bool| {
        let shown = Shown { query: &item.query, range, name, label, released };
        datasources::filter_key(state, &ctx.user.id, ds, kind, &shown).await.map_err(|e| match e {
            datasources::SourceError::Rejected(d) if about_the_filter(d.reason) => refused_by(name, &d),
            _ => not_applied(name, REFUSED.0, REFUSED.1),
        })
    };
    let found = match known {
        None => {
            let message = "the fields of this panel are not known yet; ask again after this answer";
            Err(not_applied(name, "selection.fields_unknown", message))
        }
        // The same words for a field the source has and for one nobody has.
        Some(known) if !known.labels.contains(name) && !known.names.contains(name) => {
            Err(not_applied(name, "selection.field_not_shown", "the panel shows no field of this name"))
        }
        // A graph step makes other rows of the query's own.
        Some(_) if !item.steps.is_empty() => {
            Err(not_applied(name, "selection.steps", "the panel's steps change what its query reads"))
        }
        Some(known) => ask(known.labels.contains(name), false).await,
    };
    match found {
        Err(_) if released => ask(false, true).await,
        found => found,
    }
}

impl Plan {
    /// Gives `item` the filters it still takes, next to the dashboard's own.
    fn fill(&mut self, item: &mut QueryItem) {
        let (Some(plain), Some(taken)) = (self.plain.get(&item.ref_id), self.taken.get_mut(&item.ref_id)) else {
            return;
        };
        item.filters = plain.filters.clone();
        if self.in_query.contains(&item.ref_id) {
            item.query = plain.query.clone();
            if let Some(query) = item.query.as_object_mut().filter(|_| !taken.is_empty()) {
                let filters: Vec<&AdhocFilter> = taken.iter().map(|(_, f)| f).collect();
                query.insert(datasources::SELECTION_FIELD.into(), json!(filters));
            }
            return;
        }
        item.filters.extend(taken.iter().map(|(_, f)| f.clone()));
        if let Err(e) = crate::shapes::check_filters(&item.filters) {
            // Together with the dashboard's own filters it is more than one query takes.
            item.filters = plain.filters.clone();
            for (i, _) in std::mem::take(taken) {
                if let Some(outcome) = self.outcomes.get_mut(&item.ref_id).and_then(|o| o.get_mut(i)) {
                    *outcome = not_applied(&outcome.key, "query.filters_invalid", &e);
                    outcome.params = Some(BTreeMap::from([("detail".to_string(), e.clone())]));
                }
            }
        }
    }

    /// Runs `items` with the selection, and again without the filters their source refuses, so
    /// that every answer holds exactly what it says. `withheld` are the queries whose source's
    /// own words the caller may not see. Each round drops at least one filter of every query it
    /// runs again.
    pub async fn run<F, R>(
        mut self,
        state: &AppState,
        items: Vec<QueryItem>,
        variables: &BTreeMap<String, Value>,
        identifiers: &BTreeSet<String>,
        withheld: &BTreeSet<String>,
        run: F,
    ) -> QueryResponse
    where
        F: Fn(Vec<QueryItem>, BTreeMap<String, Value>, BTreeSet<String>) -> R,
        R: Future<Output = QueryResponse>,
    {
        let mut response = self.once(items, variables, identifiers, &run).await;
        loop {
            let again = self.again(&response, |ref_id| !withheld.contains(ref_id));
            if again.is_empty() {
                break;
            }
            response.results.extend(self.once(again, variables, identifiers, &run).await.results);
        }
        self.finish(state, &mut response);
        response
    }

    /// One run of `items`. A query with a parameter runs by itself: the others that read the same
    /// variable say nothing about this filter, so they keep the dashboard's value.
    async fn once<F, R>(
        &self,
        items: Vec<QueryItem>,
        variables: &BTreeMap<String, Value>,
        identifiers: &BTreeSet<String>,
        run: &F,
    ) -> QueryResponse
    where
        F: Fn(Vec<QueryItem>, BTreeMap<String, Value>, BTreeSet<String>) -> R,
        R: Future<Output = QueryResponse>,
    {
        for item in &items {
            if let Some(filters) = self.outcomes.get(&item.ref_id) {
                // What is left of a read that ends early is not everything they let through.
                let told = SelectionOutcome { filters: filters.clone(), cut: true };
                crate::graph_hold::tap::selected(&item.ref_id, told);
            }
        }
        let bound = |item: &QueryItem| self.bound.get(&item.ref_id).filter(|b| !b.is_empty());
        let (alone, together): (Vec<_>, Vec<_>) = items.into_iter().partition(|i| bound(i).is_some());
        let mut runs = Vec::new();
        if !together.is_empty() || alone.is_empty() {
            runs.push(run(together, variables.clone(), identifiers.clone()));
        }
        for item in alone {
            let (mut variables, mut identifiers) = (variables.clone(), identifiers.clone());
            for (_, name, values) in bound(&item).into_iter().flatten() {
                variables.insert(name.clone(), values.clone());
                // The dashboard's own constant may be a name in a query, a reader's value never.
                identifiers.remove(name);
            }
            runs.push(run(vec![item], variables, identifiers));
        }
        let mut answers = futures_util::future::join_all(runs).await.into_iter();
        let mut response = answers.next().unwrap_or(QueryResponse { panel_options: None, results: BTreeMap::new() });
        for answer in answers {
            response.results.extend(answer.results);
        }
        response
    }

    /// The items to run again because their source refused them with the selection: without the
    /// filter the refusal names, or without any. `readable` says for a `refId` whether the caller
    /// may see its source's own words.
    fn again(&mut self, response: &QueryResponse, readable: impl Fn(&str) -> bool) -> Vec<QueryItem> {
        let mut items = Vec::new();
        for (ref_id, taken) in &mut self.taken {
            let bound = self.bound.entry(ref_id.clone()).or_default();
            let Some(QueryOutcome::Err { error }) = response.results.get(ref_id) else { continue };
            // Anything else (busy, out of time) says nothing about the filter.
            if (taken.is_empty() && bound.is_empty())
                || !matches!(error.code.as_str(), "query_rejected" | "datasource_error")
            {
                continue;
            }
            let own = error.reason.as_deref().is_some_and(about_the_filter);
            let named = error.params.as_ref().and_then(|p| p.get("key")).filter(|_| own);
            let is_named = |f: &AdhocFilter| named.is_some_and(|key| *key == f.key);
            let any_named = taken.iter().any(|(_, f)| is_named(f));
            let (dropped, kept): (Vec<_>, Vec<_>) =
                std::mem::take(taken).into_iter().partition(|(_, f)| !any_named || is_named(f));
            *taken = kept;
            let mut places: Vec<usize> = dropped.into_iter().map(|(i, _)| i).collect();
            if !any_named {
                places.extend(std::mem::take(bound).into_iter().map(|(i, _, _)| i));
            }
            for i in places {
                if let Some(outcome) = self.outcomes.get_mut(ref_id).and_then(|o| o.get_mut(i)) {
                    *outcome = refused_at_source(&outcome.key, error, own, readable(ref_id));
                }
            }
            items.extend(self.plain.get(ref_id).cloned());
        }
        for item in &mut items {
            self.fill(item);
        }
        items
    }

    /// Notes on every answer what became of the selection, and remembers the fields of whole
    /// results.
    fn finish(mut self, state: &AppState, response: &mut QueryResponse) {
        for (ref_id, outcome) in &mut response.results {
            let QueryOutcome::Ok { result, selection, .. } = outcome else { continue };
            let narrowed = self.taken.get(ref_id).is_some_and(|t| !t.is_empty())
                || self.bound.get(ref_id).is_some_and(|b| !b.is_empty());
            if let Some(key) = self.keys.get(ref_id).filter(|_| !narrowed) {
                state.selection.remember(*key, Fields::of(result), no_rows(result));
            }
            if let Some(filters) = self.outcomes.remove(ref_id) {
                *selection = Some(SelectionOutcome { filters, cut: result.is_cut() });
            }
        }
    }
}

/// The filters that did not narrow `outcome`.
pub fn not_narrowed(outcome: &QueryOutcome) -> impl Iterator<Item = &FilterOutcome> {
    left_out(match outcome {
        QueryOutcome::Ok { selection, .. } => selection.as_ref(),
        QueryOutcome::Err { .. } => None,
    })
}

/// The filters of `selection` that did not narrow its result.
pub fn left_out(selection: Option<&SelectionOutcome>) -> impl Iterator<Item = &FilterOutcome> {
    selection.into_iter().flat_map(|s| &s.filters).filter(|f| f.status == FilterStatus::NotApplied)
}

/// The code of the notices `notes` makes.
pub const NOTE: &str = "selection.filter_not_applied";

/// A notice for each filter that did not narrow the result, for a file that leaves Kalzit.
pub fn notes<'a>(left: impl Iterator<Item = &'a FilterOutcome>) -> Vec<Notice> {
    let keys: BTreeSet<&str> = left.map(|f| f.key.as_str()).collect();
    let note = |key| {
        let message = format!("the filter on {key} does not narrow this result");
        datasources::Detail::new(NOTE, message).with("key", key).notice(NoticeSeverity::Warning)
    };
    keys.into_iter().map(note).collect()
}

/// Refuses a file that would look filtered by the fields of `left` and is not, unless the request
/// accepts that.
pub fn refuse_unfiltered<'a>(left: impl Iterator<Item = &'a FilterOutcome>, accepted: bool) -> ApiResult<()> {
    let keys: BTreeSet<&str> = left.map(|f| f.key.as_str()).collect();
    if keys.is_empty() || accepted {
        return Ok(());
    }
    let fields = keys.into_iter().collect::<Vec<_>>().join(", ");
    Err(ApiError::validation(format!("the filters on {fields} do not narrow every result of this file"))
        .with_field("filters")
        .because("selection.export_unfiltered")
        .param("fields", fields))
}

/// Says in the notices of each result which filters did not narrow it; answers the results
/// concerned.
pub fn note_not_narrowed(response: &mut QueryResponse) -> BTreeSet<String> {
    let mut concerned = BTreeSet::new();
    for (ref_id, outcome) in &mut response.results {
        let notes = notes(not_narrowed(outcome));
        let QueryOutcome::Ok { result, .. } = outcome else { continue };
        for note in notes {
            result.add_notice(note);
            concerned.insert(ref_id.clone());
        }
    }
    concerned
}

/// What a filter answers whose query the source refused.
fn refused_at_source(key: &str, error: &ErrorBody, own: bool, readable: bool) -> FilterOutcome {
    match &error.reason {
        Some(reason) if own => {
            let mut outcome = not_applied(key, reason, &error.message);
            outcome.params = error.params.clone().map(|mut p| {
                // The name the reader sent, not the source's.
                p.entry("key".into()).and_modify(|k| *k = key.to_string());
                p
            });
            outcome
        }
        _ if readable => {
            let mut outcome = not_applied(key, REFUSED.0, &format!("{}: {}", REFUSED.1, error.message));
            outcome.params = Some(BTreeMap::from([("detail".to_string(), error.message.clone())]));
            outcome
        }
        _ => not_applied(key, REFUSED.0, REFUSED.1),
    }
}

#[cfg(test)]
mod tests;
