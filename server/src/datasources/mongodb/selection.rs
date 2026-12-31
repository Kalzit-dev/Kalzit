//! The filters of a dashboard's selection in a MongoDB query (docs/api/datasources.md,
//! "Selection"): one `$match` before the stored stages, built from typed values, for a field the
//! stored stages hand on unchanged.

use std::str::FromStr;

use mongodb::bson::{Bson, DateTime, Decimal128, Document, doc, oid::ObjectId};
use serde_json::Value;

use super::Query;
use super::pipeline;
use crate::datasources::SourceError;
use crate::shapes::{AdhocFilter, FilterOperator};

/// Stages that must stay first; a `$match` after them leaves out the same documents.
const FIRST: &[&str] = &["$search", "$vectorSearch", "$geoNear"];

fn not_plain() -> SourceError {
    SourceError::rejected(
        "mongodb.filter_not_plain",
        "the query does not show that this field is one of the collection",
    )
}

fn no_field(name: &str) -> SourceError {
    SourceError::rejected("mongodb.filter_key", "a filter names no field of the collection").with("key", name)
}

/// `name` where it is a path of the collection's documents that the query's results hold
/// unchanged. Anything the check does not know counts as a change.
pub fn plain_field(query: &Value, name: &str) -> Result<String, SourceError> {
    let query: Query = serde_json::from_value(query.clone()).map_err(|_| not_plain())?;
    if !is_path(name) {
        return Err(not_plain());
    }
    let kept = match &query.pipeline {
        None => match pipeline::parse_document("projection", query.projection.as_deref())? {
            None => true,
            Some(projection) => projection_keeps(&projection, name),
        },
        Some(text) => match pipeline::parse("pipeline", text)? {
            Bson::Array(stages) => stages.iter().all(|stage| stage_keeps(stage, name)),
            _ => false,
        },
    };
    if kept { Ok(name.to_string()) } else { Err(not_plain()) }
}

/// The collection whose field `name` an editor released for `query`, where `name` can be a path
/// of its documents.
pub fn released_from(query: &Value, name: &str) -> Result<String, SourceError> {
    let query: Query = serde_json::from_value(query.clone()).map_err(|_| not_plain())?;
    if !is_path(name) {
        return Err(no_field(name));
    }
    pipeline::check_collection(&query.collection)?;
    Ok(query.collection)
}

/// A path of plain keys: no operator, no array element (`posten[].id`).
fn is_path(name: &str) -> bool {
    let key = |k: &str| !k.is_empty() && !k.starts_with('$') && !k.contains(['[', ']', '\0']);
    !name.is_empty() && name.split('.').all(key)
}

/// Whether one of the two paths holds the other, or they are the same.
fn overlap(a: &str, b: &str) -> bool {
    let within =
        |inner: &str, outer: &str| inner.strip_prefix(outer).is_some_and(|r| r.is_empty() || r.starts_with('.'));
    within(a, b) || within(b, a)
}

fn flag(value: &Bson) -> Option<bool> {
    match value {
        Bson::Boolean(b) => Some(*b),
        Bson::Int32(n) => Some(*n != 0),
        Bson::Int64(n) => Some(*n != 0),
        Bson::Double(n) => Some(*n != 0.0),
        _ => None,
    }
}

/// Whether a projection hands `name` on: every entry about it keeps it as it is, and where the
/// projection lists what stays, it is on the list.
fn projection_keeps(projection: &Document, name: &str) -> bool {
    let about = projection.iter().filter(|(key, _)| overlap(key, name));
    let mut kept = false;
    for (key, value) in about {
        // Only a field with everything in it, not a part of what `name` holds.
        if flag(value) != Some(true) || !name.starts_with(key.as_str()) {
            return false;
        }
        kept = true;
    }
    let excludes = |(key, value): (&String, &Bson)| key != "_id" && flag(value) == Some(false);
    let only_id = projection.iter().all(|(key, value)| key == "_id" && flag(value) == Some(false));
    kept || name == "_id" || only_id && !projection.is_empty() || projection.iter().any(excludes)
}

fn stage_keeps(stage: &Bson, name: &str) -> bool {
    let Some((stage, body)) = stage.as_document().filter(|d| d.len() == 1).and_then(|d| d.iter().next()) else {
        return false;
    };
    // What a stage adds under a path of its own.
    let adds_elsewhere =
        |field: &str| body.as_document().and_then(|d| d.get_str(field).ok()).is_some_and(|to| !overlap(to, name));
    match stage.as_str() {
        "$match" | "$sort" | "$limit" | "$skip" | "$search" | "$vectorSearch" => true,
        "$geoNear" => {
            let shown = body.as_document().is_some_and(|d| d.contains_key("includeLocs"));
            adds_elsewhere("distanceField") && (!shown || adds_elsewhere("includeLocs"))
        }
        "$addFields" | "$set" => body.as_document().is_some_and(|d| d.keys().all(|key| !overlap(key, name))),
        "$project" => body.as_document().is_some_and(|d| projection_keeps(d, name)),
        "$unset" => match body {
            Bson::String(key) => !overlap(key, name),
            Bson::Array(keys) => keys.iter().all(|k| k.as_str().is_some_and(|key| !overlap(key, name))),
            _ => false,
        },
        "$lookup" | "$graphLookup" => adds_elsewhere("as"),
        "$unwind" => {
            let path = body.as_str().or_else(|| body.as_document().and_then(|d| d.get_str("path").ok()));
            let index = body.as_document().is_none_or(|d| !d.contains_key("includeArrayIndex"));
            path.and_then(|p| p.strip_prefix('$')).is_some_and(|p| !overlap(p, name))
                && (index || adds_elsewhere("includeArrayIndex"))
        }
        _ => false,
    }
}

/// Where the `$match` of a selection goes: first, but after the stages that must be first
/// themselves and the query's own first `$match` (which may search by text).
pub fn place(stages: &[Document]) -> Result<usize, SourceError> {
    let name = |i: usize| stages.get(i).and_then(|s| s.keys().next()).map(String::as_str);
    let after = match name(0) {
        Some("$searchMeta") => return Err(not_plain()),
        Some(first) if FIRST.contains(&first) => 1,
        _ => 0,
    };
    Ok(if name(after) == Some("$match") { after + 1 } else { after })
}

/// The filters as one `$match`, `None` without any. A field is a key of its own and every value
/// stands under an operator, so neither is ever read as anything else.
pub fn matches(filters: &[AdhocFilter]) -> Result<Option<Document>, SourceError> {
    if filters.is_empty() {
        return Ok(None);
    }
    let conditions = filters.iter().map(condition).collect::<Result<Vec<_>, _>>()?;
    let narrowed = doc! { "$and": conditions };
    pipeline::check_built(&[doc! { "$match": narrowed.clone() }])?;
    Ok(Some(narrowed))
}

fn condition(filter: &AdhocFilter) -> Result<Document, SourceError> {
    if !is_path(&filter.key) {
        return Err(no_field(&filter.key));
    }
    let one = [Some(filter.value.clone())];
    let list = |values: &[Option<String>]| -> Vec<Bson> {
        let any = |v: &Option<String>| v.as_deref().map_or_else(|| vec![Bson::Null], readings);
        values.iter().flat_map(any).collect()
    };
    let test = match filter.operator {
        FilterOperator::Equal => doc! { "$in": list(&one) },
        FilterOperator::NotEqual => doc! { "$nin": list(&one) },
        FilterOperator::In => doc! { "$in": list(&filter.values) },
        FilterOperator::NotIn => doc! { "$nin": list(&filter.values) },
        FilterOperator::Less => doc! { "$lt": ends(&[&filter.value]).remove(0) },
        FilterOperator::Greater => doc! { "$gt": ends(&[&filter.value]).remove(0) },
        FilterOperator::Between => {
            let values: Vec<&str> = filter.values.iter().flatten().map(String::as_str).collect();
            let [from, to] = <[Bson; 2]>::try_from(ends(&values)).map_err(|_| not_plain())?;
            let upper = if filter.upper_included { "$lte" } else { "$lt" };
            doc! { "$gte": from, upper: to }
        }
        FilterOperator::Matches | FilterOperator::NotMatches => {
            let message = format!("MongoDB takes no {} in a selection", filter.operator.as_str());
            return Err(SourceError::rejected("query.filter_operator", message)
                .with("operator", filter.operator.as_str())
                .with("key", &filter.key));
        }
    };
    Ok(doc! { filter.key.clone(): test })
}

fn date(text: &str) -> Option<Bson> {
    let at = chrono::DateTime::parse_from_rfc3339(text).ok()?;
    Some(DateTime::from_millis(at.timestamp_millis()).into())
}

fn number(text: &str) -> Option<Bson> {
    let digits = text.starts_with(|c: char| c.is_ascii_digit() || c == '-');
    let whole = || text.parse::<i64>().map(Bson::Int64).ok();
    let other = || text.parse::<f64>().ok().filter(|n| n.is_finite()).map(Bson::Double);
    if digits { whole().or_else(other) } else { None }
}

/// Every value of the collection that a result shows as `text`: the text itself, and what else
/// it reads as. MongoDB compares numbers of all types with each other, but no text with a number.
fn readings(text: &str) -> Vec<Bson> {
    let mut out = vec![Bson::String(text.to_string())];
    if let Some(n) = number(text) {
        // 0.1 is another number as a decimal than as a double.
        if matches!(n, Bson::Double(_)) {
            out.extend(Decimal128::from_str(text).ok().map(Bson::Decimal128));
        }
        out.push(n);
    }
    out.extend(date(text));
    out.extend(ObjectId::parse_str(text).ok().map(Bson::ObjectId));
    out.extend(text.parse::<bool>().ok().map(Bson::Boolean));
    out
}

/// The ends of a range as one type, since MongoDB compares only within one: numbers, times, or
/// text.
fn ends(values: &[&str]) -> Vec<Bson> {
    let all = |read: fn(&str) -> Option<Bson>| values.iter().map(|v| read(v)).collect::<Option<Vec<_>>>();
    all(number).or_else(|| all(date)).unwrap_or_else(|| values.iter().map(|v| Bson::from(*v)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn piped(stages: Value) -> Value {
        json!({ "collection": "orte", "pipeline": stages.to_string() })
    }

    #[test]
    fn a_field_is_plain_where_every_stage_hands_it_on() {
        let plain = |query: &Value, name: &str| plain_field(query, name).is_ok();
        for stages in [
            json!([]),
            json!([{ "$match": { "a": 1 } }, { "$sort": { "a": 1 } }, { "$limit": 5 }]),
            json!([{ "$project": { "kunde": 1, "n": { "$add": ["$a", 1] } } }]),
            json!([{ "$project": { "geheim": 0 } }]),
            json!([{ "$project": { "_id": 0 } }]),
            json!([{ "$set": { "n": "$kunde" } }, { "$unset": ["x", "y.z"] }]),
            json!([{ "$lookup": { "from": "b", "localField": "a", "foreignField": "a", "as": "b" } }]),
            json!([{ "$unwind": "$posten" }]),
            json!([{ "$search": { "text": { "query": "x", "path": "a" } } }]),
            json!([{ "$geoNear": { "near": [0, 0], "distanceField": "weit" } }]),
        ] {
            assert!(plain(&piped(stages.clone()), "kunde"), "{stages}");
        }
        for stages in [
            // Another field under this name.
            json!([{ "$project": { "kunde": "$geheim" } }]),
            json!([{ "$addFields": { "kunde": "$geheim" } }]),
            json!([{ "$set": { "kunde.name": "x" } }]),
            json!([{ "$group": { "_id": "$kunde" } }]),
            json!([{ "$group": { "_id": 1, "kunde": { "$max": "$kunde" } } }]),
            json!([{ "$replaceRoot": { "newRoot": "$geheim" } }]),
            json!([{ "$lookup": { "from": "b", "pipeline": [], "as": "kunde" } }]),
            json!([{ "$unwind": "$kunde" }]),
            json!([{ "$unwind": { "path": "$a", "includeArrayIndex": "kunde" } }]),
            json!([{ "$unionWith": "geheim" }]),
            json!([{ "$facet": { "kunde": [] } }]),
            json!([{ "$geoNear": { "near": [0, 0], "distanceField": "kunde" } }]),
            // Not shown at all, or only a part of it.
            json!([{ "$project": { "a": 1 } }]),
            json!([{ "$project": { "kunde": 0 } }]),
            json!([{ "$project": { "kunde.name": 1 } }]),
            json!([{ "$unset": "kunde" }]),
            json!([{ "$redact": "$$KEEP" }]),
            json!([{ "$neuheit": {} }]),
        ] {
            assert!(!plain(&piped(stages.clone()), "kunde"), "{stages}");
        }
        let find = |projection: Option<&str>| json!({ "collection": "orte", "projection": projection });
        assert!(plain(&find(None), "kunde.name") && plain(&find(Some("{\"kunde\": 1}")), "kunde.name"));
        assert!(!plain(&find(Some("{\"kunde\": \"$geheim\"}")), "kunde"));
        assert!(!plain(&find(Some("{\"a\": 1}")), "kunde"));
        assert!(!plain(&find(Some("{\"kunden\": 1}")), "kunde") && !plain(&find(Some("{\"kun\": 1}")), "kunde"));
        for name in ["$where", "kunde.$gt", "posten[].id", "", "a..b", "$expr"] {
            assert!(!plain(&find(None), name), "{name}");
        }
    }

    fn filter(filter: Value) -> Result<Document, SourceError> {
        let filter: AdhocFilter = serde_json::from_value(filter).unwrap();
        matches(&[filter]).map(|d| d.unwrap().get_array("$and").unwrap()[0].as_document().unwrap().clone())
    }

    #[test]
    fn values_stand_under_an_operator_with_their_type() {
        let list = |op: &str, values: Value| {
            filter(json!({ "key": "a.b", "operator": op, "value": "", "values": values })).unwrap()
        };
        assert_eq!(list("in", json!(["x", null])), doc! { "a.b": { "$in": ["x", Bson::Null] } });
        assert_eq!(list("not_in", json!(["7"])), doc! { "a.b": { "$nin": ["7", 7_i64] } });
        assert_eq!(list("in", json!(["true"])), doc! { "a.b": { "$in": ["true", true] } });
        let half = Decimal128::from_str("0.5").unwrap();
        assert_eq!(list("in", json!(["0.5"])), doc! { "a.b": { "$in": ["0.5", half, 0.5] } });
        let id = "65f0c0a1b2c3d4e5f6a7b8c9";
        assert_eq!(list("in", json!([id])), doc! { "a.b": { "$in": [id, ObjectId::parse_str(id).unwrap()] } });
        assert_eq!(list("between", json!(["1", "2.5"])), doc! { "a.b": { "$gte": 1_i64, "$lt": 2.5 } });
        assert_eq!(list("between", json!(["1", "b"])), doc! { "a.b": { "$gte": "1", "$lt": "b" } });
        let day = list("between", json!(["1970-01-01T00:00:00Z", "1970-01-01T00:00:01Z"]));
        assert_eq!(day, doc! { "a.b": { "$gte": DateTime::from_millis(0), "$lt": DateTime::from_millis(1000) } });
        // Text that looks like an operator, a path or a document stays text.
        for text in ["{\"$gt\": \"\"}", "$geheim", "$$ROOT", "${x}", "nan", "inf"] {
            assert_eq!(list("in", json!([text])), doc! { "a.b": { "$in": [text] } });
        }
        for key in ["$where", "$expr", "a.$gt", "a\0", ""] {
            let e = filter(json!({ "key": key, "operator": "=", "value": "1" })).unwrap_err();
            assert_eq!(e.detail().reason, "mongodb.filter_key", "{key:?}");
        }
        let e = filter(json!({ "key": "a", "operator": "=~", "value": ".*" })).unwrap_err();
        assert_eq!(e.detail().reason, "query.filter_operator");
    }

    #[test]
    fn stages_that_must_be_first_stay_first() {
        let at = |stages: Vec<Document>| place(&stages).ok();
        assert_eq!(at(vec![]), Some(0));
        assert_eq!(at(vec![doc! { "$group": {} }]), Some(0));
        assert_eq!(at(vec![doc! { "$match": { "$text": { "$search": "x" } } }, doc! { "$limit": 1 }]), Some(1));
        for first in FIRST {
            assert_eq!(at(vec![doc! { *first: {} }, doc! { "$limit": 1 }]), Some(1));
        }
        assert_eq!(at(vec![doc! { "$searchMeta": {} }]), None);
    }
}
