//! The selection of a dashboard in graph panels (`selection`, docs/api/datasources.md,
//! "Selection"): network and hierarchy panels read only the stream, and graph queries take a
//! selection only through a parameter. With the graph kind of `graph_tests`.

use std::collections::BTreeMap;
use std::time::Duration;

use axum::http::StatusCode;
use http_body_util::BodyExt;
use serde_json::{Value, json};

use super::super::graph_stream::{Hold, Job, Origins, respond};
use super::super::query;
use super::{NOW, T, lines_of, of_type, result_id};
use crate::graph_hold::{HoldLimits, Owner};

/// A dashboard whose panel `g1` runs `queries` (by `refId`) and follows `land` through the list
/// `laender`, and `platz` through the list of numbers `plaetze`. Its id.
async fn dashboard(t: &T, source: &str, queries: &[(&str, Value)]) -> String {
    t.setting("server", "cross_filter.enabled", json!(true)).await;
    let list = |name: &str| json!({ "name": name, "type": "constant", "current": [] });
    let targets: Vec<Value> =
        queries.iter().map(|(id, q)| json!({ "refId": id, "datasourceId": source, "query": q })).collect();
    let model = json!({
        "schemaVersion": crate::dashboards::model::SCHEMA_VERSION, "title": "Handel",
        "timeRange": { "from": "now-6h", "to": "now" }, "variables": [list("laender"), list("plaetze")],
        "panels": [{ "id": "g1", "type": "network", "title": "Wer kauft was",
                     "grid": { "x": 0, "y": 0, "w": 12, "h": 8 }, "targets": targets }],
    });
    let follows = json!([{ "field": "land", "parameter": "laender" },
                         { "field": "platz", "parameter": "plaetze", "values": "number" }]);
    let body = json!({ "model": model, "selection": { "panels": { "g1": { "follows": follows } } } });
    let created = t.post("~/dashboards", body, &t.owner).await;
    assert!(created.status.is_success(), "{}", created.text());
    created.json()["id"].as_str().unwrap().to_string()
}

fn asked(filters: Value) -> Value {
    json!({ "timeRange": { "from": NOW - 3_600_000, "to": NOW }, "cursors": {}, "filters": filters })
}

fn is(key: &str, values: Value) -> Value {
    json!({ "key": key, "operator": "in", "value": "", "values": values })
}

async fn stream(t: &T, dashboard: &str, share: &str, filters: Value, cookie: &str) -> Vec<Value> {
    let path = format!("~/dashboards/{dashboard}/panels/g1/query/stream{share}");
    let r = t.post(&path, asked(filters), cookie).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text());
    r.lines()
}

/// The `end` line of the query `ref_id`.
fn end<'a>(lines: &'a [Value], ref_id: &str) -> &'a Value {
    of_type(lines, "end").into_iter().find(|l| l["refId"] == ref_id).unwrap_or_else(|| panic!("{lines:?}"))
}

fn outcomes(selection: &Value) -> Vec<String> {
    let one = |f: &Value| format!("{} {}", f["status"].as_str().unwrap(), f["reason"].as_str().unwrap_or(""));
    selection["filters"].as_array().unwrap().iter().map(|f| one(f).trim().to_string()).collect()
}

#[tokio::test]
async fn a_graph_panel_follows_through_its_parameter() {
    let t = T::new().await;
    let source = t.source().await;
    let read = json!({ "nodes": 9, "laender": "$laender", "plaetze": "$plaetze" });
    let mut fixed = read.clone();
    fixed["fest"] = json!(true);
    let id = dashboard(&t, &source, &[("A", read), ("B", fixed)]).await;
    let (_, viewer) = t.member("vera", "viewer").await;
    let nodes = |lines: &[Value]| {
        let items = of_type(lines, "nodes").into_iter().filter(|l| l["refId"] == "A");
        items.flat_map(|l| l["items"].as_array().unwrap().clone()).collect::<Vec<_>>()
    };

    let lines = stream(&t, &id, "", json!([]), &viewer).await;
    assert_eq!((end(&lines, "A")["nodes"].clone(), end(&lines, "A").get("selection")), (json!(9), None));
    assert_eq!(nodes(&lines)[0]["properties"]["bezeichner"], json!(true), "the dashboard's own constant may be a name");

    let lines = stream(&t, &id, "", json!([is("land", json!(["DE", "x'] OR true //"]))]), &viewer).await;
    assert_eq!(outcomes(&end(&lines, "A")["selection"]), ["applied"]);
    let found = nodes(&lines);
    assert_eq!(found.len(), 3, "{lines:?}");
    for node in &found {
        assert_eq!(node["properties"]["land"], "DE");
        assert_eq!(node["properties"]["bezeichner"], json!(false), "a reader's value never is");
    }
    // The other query reads the same variable but not as a list: it says so, and keeps the
    // dashboard's value.
    let b = end(&lines, "B");
    assert_eq!(
        (b["nodes"].clone(), outcomes(&b["selection"])),
        (json!(9), vec!["not_applied cypher.filter_parameter".into()])
    );

    // Numbers reach the source as numbers.
    let both = json!([is("platz", json!(["3", "4"])), is("land", json!(["DE"]))]);
    let lines = stream(&t, &id, "", both, &viewer).await;
    assert_eq!(outcomes(&end(&lines, "A")["selection"]), ["applied", "applied"]);
    assert_eq!(nodes(&lines).iter().map(|n| n["id"].clone()).collect::<Vec<_>>(), [json!("n3")]);

    // What a list cannot say narrows nothing.
    for (filters, expected, count) in [
        (json!([is("platz", json!(["drei"]))]), vec!["not_applied selection.parameter_values"], 9),
        (json!([is("land", json!([null]))]), vec!["not_applied selection.parameter_values"], 9),
        (
            json!([{ "key": "land", "operator": "between", "value": "", "values": ["A", "Z"] }]),
            vec!["not_applied selection.parameter_values"],
            9,
        ),
        // One parameter holds one list.
        (
            json!([is("land", json!(["DE"])), is("land", json!(["AT"]))]),
            vec!["applied", "not_applied selection.parameter"],
            3,
        ),
        (json!([is("name", json!(["Kunde 0"]))]), vec!["not_applied query.filters_unsupported"], 9),
    ] {
        let lines = stream(&t, &id, "", filters.clone(), &viewer).await;
        let a = end(&lines, "A");
        assert_eq!(
            (a["nodes"].clone(), outcomes(&a["selection"])),
            (json!(count), expected.into_iter().map(String::from).collect()),
            "{filters}"
        );
        // The panel route says the same.
        let r = t.post(&format!("~/dashboards/{id}/panels/g1/query"), asked(filters.clone()), &viewer).await;
        let answer = &r.json()["results"]["A"];
        assert_eq!(answer["selection"], a["selection"], "{filters}");
        assert_eq!(answer["result"]["graph"]["nodes"].as_array().unwrap().len(), count, "{filters}");
    }
    let path = format!("~/dashboards/{id}/panels/g1/query/stream");
    let r = t.post(&path, asked(json!([is("", json!(["x"]))])), &viewer).await;
    assert_eq!((r.status, r.reason().0.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "query.filters_invalid"));
    t.finish().await;
}

/// A refusal of the source runs the query again without the selection, and its own words reach
/// only people with a right to the source.
#[tokio::test]
async fn a_refused_parameter_answers_whole_and_keeps_the_sources_words() {
    let t = T::new().await;
    let source = t.source().await;
    let id = dashboard(&t, &source, &[("A", json!({ "nodes": 9, "laender": "$laender" }))]).await;
    let (_, viewer) = t.member("vera", "viewer").await;
    let broken = json!([is("land", json!(["kaputt"]))]);
    for (who, sees) in [(&t.owner, true), (&viewer, false)] {
        let lines = stream(&t, &id, "", broken.clone(), who).await;
        let a = end(&lines, "A");
        assert_eq!(
            (a["nodes"].clone(), outcomes(&a["selection"])),
            (json!(9), vec!["not_applied selection.refused".into()])
        );
        assert_eq!(a["selection"]["filters"][0].get("params").is_some(), sees, "{a}");
        assert_eq!(a.to_string().contains("shard s7"), sees, "{a}");
        let r = t.post(&format!("~/dashboards/{id}/panels/g1/query"), asked(broken.clone()), who).await;
        assert_eq!(r.json()["results"]["A"]["selection"], a["selection"], "{}", r.text());
    }
    t.finish().await;
}

/// A held result says what it was narrowed by to everyone it is shown to, and is no other
/// selection's result.
#[tokio::test]
async fn a_held_result_keeps_its_selection() {
    let t = T::new().await;
    let source = t.source().await;
    let id = dashboard(&t, &source, &[("A", json!({ "nodes": 18_000, "laender": "$laender" }))]).await;
    let share = "?share=seite-1:0";
    let german = || json!([is("land", json!(["DE"]))]);

    let first = stream(&t, &id, share, german(), &t.owner).await;
    let a = end(&first, "A");
    assert_eq!((a["held"].clone(), a["nodes"].clone()), (json!(true), json!(6_000)), "{a}");
    assert_eq!(outcomes(&a["selection"]), ["applied"]);
    let again = stream(&t, &id, share, german(), &t.owner).await;
    assert_eq!(result_id(&again), result_id(&first), "answered from the held result");
    assert_eq!(end(&again, "A")["selection"], a["selection"]);

    let whole = stream(&t, &id, share, json!([]), &t.owner).await;
    assert_ne!(result_id(&whole), result_id(&first));
    assert_eq!((end(&whole, "A")["nodes"].clone(), end(&whole, "A").get("selection")), (json!(18_000), None));
    let other = stream(&t, &id, share, json!([is("land", json!(["kaputt"]))]), &t.owner).await;
    assert_ne!(result_id(&other), result_id(&whole), "whole too, but it has something to say");
    assert_eq!(outcomes(&end(&other, "A")["selection"]), ["not_applied selection.refused"]);

    // Its file does not look filtered when it is not.
    let export = async |lines: &[Value], accept: bool| {
        let body = json!({ "format": "json", "acceptUnfiltered": accept });
        t.post(&format!("~/graph/results/{}/export", result_id(lines)), body, &t.owner).await
    };
    assert_eq!(export(&first, false).await.status, StatusCode::OK);
    let r = export(&other, false).await;
    assert_eq!((r.status, r.reason().0.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "selection.export_unfiltered"));
    let r = export(&other, true).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text());
    assert!(r.text().contains("selection.filter_not_applied"));
    t.finish().await;
}

/// What a cancelled read leaves says what the selection did to it, so nobody takes it for the whole
/// graph or for a narrowed one it is not.
#[tokio::test]
async fn a_cancelled_read_keeps_what_the_selection_did() {
    let t = T::new().await;
    let source = t.source().await;
    let read = json!({ "nodes": 300_000, "laender": "$laender", "pauseMs": 20, "every": 500 });
    let id = dashboard(&t, &source, &[("A", read)]).await;
    let (owner_id,): (String,) =
        sqlx::query_as("SELECT id FROM users WHERE email = 'joerg@example.de'").fetch_one(&t.state.db).await.unwrap();
    let ctx = crate::sharing::creator_ctx(&t.state, &t.org, Some(&owner_id)).await.unwrap().unwrap();
    let hold = Hold {
        owner: Owner::Person { org_id: t.org.clone(), user_id: owner_id },
        origins: Origins::Free(BTreeMap::from([("A".to_string(), source)])),
        limits: HoldLimits::load(&t.state, &t.org).await.unwrap(),
        keep_partial: true,
        quiet: false,
        share: None,
        replaces: None,
    };
    let state = t.state.clone();
    let job: Job = Box::pin(async move {
        let filters = json!([is("land", json!(["DE"])), is("name", json!(["Kunde 0"]))]);
        let filters = serde_json::from_value(filters).unwrap();
        let asked = crate::selection::Asked { dashboard_id: &id, panel_id: "g1", filters, counted: false };
        let model = crate::sharing::creator_model(&state, &ctx, &id).await?.unwrap();
        let req = serde_json::from_value(self::asked(json!([]))).unwrap();
        Ok(query::run_asked_panel(&state, &ctx, &model, &model.panels[0], req, &asked).await?.0)
    });

    let mut body = respond(t.state.clone(), hold, job).into_body();
    let mut seen = Vec::new();
    let mut held = String::new();
    while let Some(frame) = body.frame().await {
        seen.extend_from_slice(&frame.unwrap().into_data().unwrap_or_default());
        let lines = lines_of(&seen[..seen.iter().rposition(|b| *b == b'\n').map_or(0, |p| p + 1)]);
        if of_type(&lines, "progress").iter().any(|p| p["nodes"].as_u64().unwrap_or(0) > 0) {
            held = of_type(&lines, "start")[0]["resultId"].as_str().unwrap().to_string();
            break;
        }
    }
    drop(body);
    let mut found = None;
    for _ in 0..100 {
        found = t.state.graph_results.get(&held, NOW, |_| true).ok();
        if found.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let found = found.expect("what was read is held");
    let selection = serde_json::to_value(&found.selection).unwrap();
    assert!(!found.complete);
    assert_eq!(outcomes(&selection), ["applied", "not_applied query.filters_unsupported"], "{selection}");
    assert_eq!(selection["cut"], true);
    assert!(found.graph.nodes.iter().all(|n| n.properties["land"] == "DE"));
    drop(found);
    let export = async |accept: bool| {
        let body = json!({ "format": "json", "acceptUnfiltered": accept });
        t.post(&format!("~/graph/results/{held}/export"), body, &t.owner).await
    };
    let r = export(false).await;
    assert_eq!((r.status, r.reason().0.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "selection.export_unfiltered"));
    let r = export(true).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text());
    assert!(r.text().contains("selection.filter_not_applied"));
    t.finish().await;
}
