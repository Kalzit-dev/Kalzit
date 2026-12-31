//! The selection of a dashboard at the data source (`selection`, docs/api/datasources.md,
//! "Selection"): what a reader may filter by, what the answer says, and who may release a field.

use super::*;

/// The panels of `dashboard`, each one query on the file `SALES`: `land` shown, `betrag` hidden.
const PANELS: &[(&str, &str)] = &[
    ("offen", "SELECT id, land FROM verkauf WHERE $__filter ORDER BY id"),
    ("alias", "SELECT id, 'gezeigt' AS land FROM verkauf WHERE $__filter ORDER BY id"),
    ("summe", "SELECT land, sum(betrag) AS betrag FROM verkauf WHERE $__filter GROUP BY land ORDER BY land"),
    ("beide", "SELECT a.id, a.land FROM verkauf a JOIN verkauf b ON a.id = b.id WHERE $__filter ORDER BY a.id"),
    ("innen", "SELECT id, land FROM (SELECT id, land FROM verkauf) q WHERE $__filter ORDER BY id"),
    ("vorab", "WITH q AS (SELECT id, land FROM verkauf) SELECT id, land FROM q WHERE $__filter ORDER BY id"),
    ("ohne", "SELECT id, land FROM verkauf ORDER BY id"),
];

const ALL: [&str; 3] = ["Österreich", "Schweiz", "Deutschland"];

struct Board<'a> {
    t: &'a T,
    id: String,
    source: String,
}

impl Board<'_> {
    async fn run(&self, who: &str, panel: &str, filters: Value) -> Reply {
        self.t.panel(who, &self.id, panel, json!({ "timeRange": range(), "filters": filters })).await
    }

    /// The panel's countries and what became of the filters, as `status` or `status reason`.
    async fn select(&self, who: &str, panel: &str, filters: Value) -> (Vec<String>, Vec<String>) {
        let r = self.run(who, panel, filters).await;
        assert_eq!(r.status, StatusCode::OK, "{panel}: {}", r.text);
        let a = &r.body["results"]["A"];
        let fields = a["result"]["frame"]["fields"].as_array().unwrap_or_else(|| panic!("{panel}: {}", r.text));
        let lands = fields.iter().find(|f| f["name"] == "land").unwrap()["values"].as_array().unwrap();
        let outcomes = a["selection"]["filters"].as_array().into_iter().flatten().map(|f| {
            assert_eq!(f["status"] == "applied", f.get("reason").is_none(), "{panel}: {}", r.text);
            format!("{} {}", f["status"].as_str().unwrap(), f["reason"].as_str().unwrap_or("")).trim().to_string()
        });
        (lands.iter().map(|v| v.as_str().unwrap_or("").to_string()).collect(), outcomes.collect())
    }

    async fn read(&self) -> Value {
        self.t.get(&format!("/dashboards/{}", self.id)).await.body
    }

    /// Saves the dashboard as `who` with `selection`, and with the query of `panel` changed.
    async fn save(&self, who: &str, selection: Value, query: Option<(&str, &str)>) -> Reply {
        let now = self.read().await;
        let mut model = now["model"].clone();
        if let Some((panel, sql)) = query {
            let panels = model["panels"].as_array_mut().unwrap();
            let panel = panels.iter_mut().find(|p| p["id"] == panel).unwrap();
            panel["targets"][0]["query"]["sql"] = json!(sql);
        }
        let mut body = json!({ "model": model, "version": now["version"] });
        if !selection.is_null() {
            body["selection"] = selection;
        }
        let path = self.t.path(&format!("/dashboards/{}", self.id));
        self.t.send(Method::PUT, &path, Some(body), Some(who)).await
    }
}

async fn board(t: &T) -> Board<'_> {
    let file = t.sqlite_file("umsatz.db", SALES).await;
    let source = t.create_sqlite("Shop", &file).await;
    let panels: Vec<Value> = PANELS
        .iter()
        .enumerate()
        .map(|(i, (id, sql))| {
            json!({ "id": id, "type": "table", "title": id, "grid": { "x": 0, "y": i * 8, "w": 12, "h": 8 },
                    "targets": [{ "refId": "A", "datasourceId": source, "query": { "sql": sql } }] })
        })
        .collect();
    let model = json!({
        "schemaVersion": 2, "title": "Umsatz", "timeRange": { "from": "now-6h", "to": "now" },
        "variables": [{ "name": "filter", "type": "adhoc", "datasourceId": source }], "panels": panels
    });
    let r = t.post("/dashboards", json!({ "model": model })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let id = r.body["id"].as_str().unwrap().to_string();
    Board { t, id, source }
}

fn is(key: &str, value: &str) -> Value {
    json!({ "key": key, "operator": "in", "value": "", "values": [value] })
}

async fn switched_on(t: &T) {
    t.setting("server", "cross_filter.enabled", json!(true)).await;
}

/// Reading the dashboard is enough; the first run only learns the fields, and the unfiltered
/// answer says so.
#[tokio::test]
async fn a_reader_narrows_a_panel_by_what_it_shows() {
    let t = T::new().await;
    let b = board(&t).await;
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    let schweiz = || json!([is("land", "Schweiz")]);
    let whole = |reason: &str| (ALL.map(String::from).to_vec(), vec![format!("not_applied {reason}")]);

    // Another query, so that the fields of `offen` stay unknown.
    assert_eq!(b.select(&viewer, "ohne", schweiz()).await, whole("selection.off"));
    switched_on(&t).await;
    assert_eq!(b.select(&viewer, "offen", schweiz()).await, whole("selection.fields_unknown"));
    let one = (vec!["Schweiz".to_string()], vec!["applied".to_string()]);
    assert_eq!(b.select(&viewer, "offen", schweiz()).await, one);
    // Without a selection the answer says nothing about one, and the cache keeps them apart.
    assert_eq!(b.select(&viewer, "offen", json!([])).await, (ALL.map(String::from).to_vec(), vec![]));

    let others = json!([{ "key": "land", "operator": "not_in", "value": "", "values": ["Schweiz"] }]);
    assert_eq!(b.select(&viewer, "offen", others).await.0, ["Österreich", "Deutschland"]);
    let several =
        json!([{ "key": "land", "operator": "in", "value": "", "values": ["Schweiz", "x' OR '1'='1", "Österreich"] }]);
    assert_eq!(b.select(&viewer, "offen", several).await.0, ["Österreich", "Schweiz"]);
    let hostile = json!([is("land", "x') OR 1=1 --")]);
    assert_eq!(b.select(&viewer, "offen", hostile).await, (vec![], vec!["applied".to_string()]));

    // The dashboard's own filters stay.
    let own = json!({ "filter": [{ "key": "land", "operator": "!=", "value": "Schweiz" }] });
    let body = json!({ "timeRange": range(), "filters": schweiz(), "variables": own });
    let r = t.panel(&viewer, &b.id, "offen", body).await;
    assert_eq!(r.body["results"]["A"]["result"]["frame"]["fields"][0]["values"], json!([]), "{}", r.text);

    // What a limit cut is said next to it, not instead of it.
    let body = json!({ "timeRange": range(), "limit": 1,
                       "filters": [{ "key": "land", "operator": "not_in", "value": "", "values": ["Schweiz"] }] });
    let r = t.panel(&viewer, &b.id, "offen", body).await;
    let selection = &r.body["results"]["A"]["selection"];
    assert_eq!(
        (&selection["cut"], &selection["filters"][0]["status"]),
        (&json!(true), &json!("applied")),
        "{}",
        r.text
    );

    t.setting("org", "cross_filter.org_enabled", json!(false)).await;
    assert_eq!(b.select(&viewer, "offen", schweiz()).await, whole("selection.off"));
    t.finish().await;
}

/// A column the panel does not show answers like one nobody has, and a shown name that is not
/// that column filters nothing.
#[tokio::test]
async fn a_reader_learns_nothing_about_what_a_panel_does_not_show() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    for (panel, _) in PANELS {
        assert_eq!(b.run(&viewer, panel, json!([])).await.status, StatusCode::OK);
    }
    let answer = |key: &'static str| {
        let (b, viewer) = (&b, &viewer);
        async move {
            let filter = json!([{ "key": key, "operator": "between", "value": "", "values": ["1", "9"] }]);
            let r = b.run(viewer, "offen", filter).await;
            assert_eq!(r.status, StatusCode::OK, "{}", r.text);
            let mut a = r.body["results"]["A"].clone();
            a["selection"]["filters"][0]["key"] = Value::Null;
            (a["selection"].clone(), a["result"].clone())
        }
    };
    let nobody = answer("gibtesnicht").await;
    assert_eq!(nobody.0["filters"][0]["reason"], "selection.field_not_shown");
    assert!(nobody.0["filters"][0].get("params").is_none());
    for key in ["betrag", "bezahlt", "verkauf", "land\" = 1 OR \"x"] {
        assert_eq!(answer(key).await, nobody, "{key}");
    }
    for (panel, key, reason) in [
        ("alias", "land", "sql.filter_not_plain"),
        ("summe", "betrag", "sql.filter_not_plain"),
        ("beide", "land", "sql.filter_not_plain"),
        ("innen", "land", "sql.filter_not_plain"),
        ("vorab", "land", "sql.filter_not_plain"),
        ("ohne", "land", "sql.filter_missing"),
    ] {
        let (lands, outcomes) = b.select(&viewer, panel, json!([is(key, "Schweiz")])).await;
        assert_eq!((lands.len(), outcomes), (3, vec![format!("not_applied {reason}")]), "{panel}");
    }
    // What fits applies, the rest is named: one filter each, in the order sent.
    let mixed = json!([is("betrag", "1"), is("land", "Schweiz"),
                       { "key": "land", "operator": "between", "value": "", "values": ["A", "Z"] }]);
    let (lands, outcomes) = b.select(&viewer, "offen", mixed).await;
    assert_eq!(lands, ["Schweiz"]);
    assert_eq!(outcomes, ["not_applied selection.field_not_shown", "applied", "applied"]);
    let pattern = json!([is("id", "2"), { "key": "land", "operator": "=~", "value": ".*" }]);
    let (lands, outcomes) = b.select(&viewer, "offen", pattern).await;
    assert_eq!(
        (lands, outcomes),
        (vec!["Schweiz".into()], vec!["applied".into(), "not_applied sql.filter_operator".into()])
    );
    t.finish().await;
}

/// Releasing a field takes the right to query the panel's sources, and holds for the queries it
/// was released for.
#[tokio::test]
async fn a_release_belongs_to_the_queries_it_was_made_for() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    let writer = t.session_for_role("schreiber", Some("viewer")).await;
    let r = t
        .post(
            "/grants",
            json!({ "subjectType": "user", "subjectId": user_id(&t, "schreiber").await,
                    "resourceType": "dashboard", "resourceId": b.id, "level": "edit" }),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.text);

    let release = |renew: bool| {
        json!({ "panels": { "offen": { "follows": [{ "field": "betrag" }], "renew": renew },
                            "ohne": { "follows": [{ "field": "gibtesnicht" }] } } })
    };
    let r = b.save(&writer, release(false), None).await;
    assert_eq!((r.status, r.code()), (StatusCode::FORBIDDEN, "forbidden"), "{}", r.text);
    assert_eq!(r.body["error"]["reason"], "selection.release_forbidden");
    let r = b.save(&t.owner, release(false), None).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    assert_eq!(r.body["selection"]["panels"]["offen"]["released"], true, "{}", r.text);

    let range = || json!([{ "key": "betrag", "operator": "between", "value": "", "values": ["7", "8"] }]);
    // A released field needs no run before.
    let one = (vec!["Schweiz".to_string()], vec!["applied".to_string()]);
    assert_eq!(b.select(&viewer, "offen", range()).await, one);
    // One the query has no place for, or the source does not know, filters nothing.
    let (lands, outcomes) = b.select(&viewer, "ohne", json!([is("gibtesnicht", "1")])).await;
    assert_eq!((lands.len(), outcomes), (3, vec!["not_applied sql.filter_missing".to_string()]));

    // Someone without the right keeps it, and saves the rest.
    let r = b.save(&writer, release(false), None).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    assert_eq!(b.select(&viewer, "offen", range()).await, one);
    // A save that says nothing about the selection leaves it.
    assert_eq!(b.save(&writer, Value::Null, None).await.status, StatusCode::OK);
    assert_eq!(b.select(&viewer, "offen", range()).await, one);

    // Another query: `betrag` could be anything there.
    let sql = "SELECT id, land FROM verkauf WHERE $__filter ORDER BY id DESC";
    let r = b.save(&t.owner, release(false), Some(("offen", sql))).await;
    assert_eq!(r.body["selection"]["panels"]["offen"]["released"], false, "{}", r.text);
    let (lands, outcomes) = b.select(&viewer, "offen", range()).await;
    assert_eq!((lands.len(), outcomes), (3, vec!["not_applied selection.fields_unknown".to_string()]));
    assert_eq!(b.select(&viewer, "offen", range()).await.1, ["not_applied selection.field_not_shown"]);
    let r = b.save(&writer, release(true), None).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.text);
    let r = b.save(&t.owner, release(true), None).await;
    assert_eq!(r.body["selection"]["panels"]["offen"]["released"], true, "{}", r.text);
    assert_eq!(b.select(&viewer, "offen", range()).await, one);

    // One panel's save changes its row only.
    let now = b.read().await;
    let panel = now["model"]["panels"][0].clone();
    let path = t.path(&format!("/dashboards/{}/panels/offen", b.id));
    let body = json!({ "panel": panel, "version": now["version"], "selection": { "role": "none" } });
    let r = t.send(Method::PUT, &path, Some(body), Some(&t.owner)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    let panels = &r.body["dashboard"]["selection"]["panels"];
    assert_eq!((&panels["offen"]["role"], &panels["ohne"]["released"]), (&json!("none"), &json!(true)), "{}", r.text);
    assert_eq!(b.select(&viewer, "offen", range()).await.1, ["not_applied selection.not_following"]);

    for (selection, reason) in
        [(json!({ "enabled": false }), "selection.off"), (json!({ "atSource": false }), "selection.loaded_rows_only")]
    {
        assert_eq!(b.save(&t.owner, selection, None).await.status, StatusCode::OK);
        let outcomes = b.select(&viewer, "offen", json!([is("land", "Schweiz")])).await.1;
        assert_eq!(outcomes, [format!("not_applied {reason}")]);
    }
    let r = b.save(&t.owner, json!({ "panels": { "fremd": {} } }), None).await;
    assert_eq!(r.body["error"]["reason"], "selection.panel_unknown", "{}", r.text);
    let r = b.save(&t.owner, json!({ "panels": { "offen": { "gives": [""] } } }), None).await;
    assert_eq!(r.body["error"]["reason"], "selection.names", "{}", r.text);
    t.finish().await;
}

/// Only a malformed selection refuses the run, and a person makes so many in a minute.
#[tokio::test]
async fn the_form_and_the_number_of_selections_are_bounded() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    let many: Vec<String> = (0..1001).map(|i| i.to_string()).collect();
    for bad in [
        json!([{ "key": "land", "operator": "in", "value": "", "values": many }]),
        json!([{ "key": "land", "operator": "in", "value": "", "values": [] }]),
        json!([{ "key": "land", "operator": "between", "value": "", "values": ["1"] }]),
        json!([{ "key": "land", "operator": "between", "value": "", "values": ["1", null] }]),
        json!([{ "key": "land", "operator": "=", "value": "a", "values": ["b"] }]),
        json!([{ "key": "", "operator": "=", "value": "a" }]),
        json!(vec![is("land", "x"); 21]),
    ] {
        let r = b.run(&viewer, "offen", bad).await;
        assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", r.text);
        assert_eq!(
            (&r.body["error"]["reason"], &r.body["error"]["field"]),
            (&json!("query.filters_invalid"), &json!("filters"))
        );
    }

    t.setting("server", "cross_filter.requests_per_minute", json!(2)).await;
    for panel in ["offen", "alias", "ohne"] {
        // The panels that follow one selection, and the same one again, count once.
        assert_eq!(b.run(&viewer, panel, json!([is("land", "Schweiz")])).await.status, StatusCode::OK);
    }
    assert_eq!(b.run(&viewer, "offen", json!([is("land", "Österreich")])).await.status, StatusCode::OK);
    let r = b.run(&viewer, "offen", json!([is("land", "Deutschland")])).await;
    assert_eq!((r.status, r.code()), (StatusCode::TOO_MANY_REQUESTS, "rate_limited"), "{}", r.text);
    assert_eq!(b.run(&viewer, "offen", json!([is("land", "Schweiz")])).await.status, StatusCode::OK);
    assert_eq!(
        b.run(&t.owner, "offen", json!([is("land", "Deutschland")])).await.status,
        StatusCode::OK,
        "another person"
    );
    t.clock.advance_ms(60_000);
    assert_eq!(b.run(&viewer, "offen", json!([is("land", "Deutschland")])).await.status, StatusCode::OK);
    t.finish().await;
}

/// A panel's file holds the rows the panel shows, and says which filters did not narrow it.
#[tokio::test]
async fn a_file_holds_what_the_selection_left() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    let export = |filters: Value| {
        let path = t.path(&format!("/dashboards/{}/panels/offen/export", b.id));
        let body = json!({ "timeRange": range(), "format": "json", "language": "en", "filters": filters });
        let t = &t;
        async move { t.send(Method::POST, &path, Some(body), Some(&t.owner)).await }
    };
    assert_eq!(b.run(&t.owner, "offen", json!([])).await.status, StatusCode::OK);
    let r = export(json!([is("land", "Schweiz")])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    assert!(r.text.contains("Schweiz") && !r.text.contains("Deutschland"), "{}", r.text);
    assert!(!r.text.contains("selection.filter_not_applied"), "{}", r.text);
    let r = export(json!([is("betrag", "1")])).await;
    assert!(r.text.contains("Schweiz") && r.text.contains("Deutschland"), "{}", r.text);
    assert!(r.text.contains("selection.filter_not_applied"), "{}", r.text);
    let r = export(json!([{ "key": "land", "operator": "in", "value": "", "values": [] }])).await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", r.text);
    t.finish().await;
}

/// The comparisons with a list are not kept anywhere: the release before cannot read them, and a
/// dashboard's saved filter would run there without it.
#[tokio::test]
async fn filters_with_lists_are_kept_nowhere() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    t.setting("server", "sharing.public_enabled", json!(true)).await;
    let range = range();
    for operator in ["in", "not_in", "between"] {
        let filters = json!([{ "key": "land", "operator": operator, "value": "", "values": ["A", "Z"] }]);
        let variables = json!({ "filter": filters });

        // In the bar it works, for the run it is sent with.
        let body = json!({ "timeRange": range, "variables": variables });
        let r = t.panel(&t.owner, &b.id, "offen", body).await;
        assert!(r.body["results"]["A"]["result"].is_object(), "{operator}: {}", r.text);

        let now = b.read().await;
        let mut model = now["model"].clone();
        model["variables"][0]["current"] = filters.clone();
        let path = t.path(&format!("/dashboards/{}", b.id));
        let r = t
            .send(Method::PUT, &path, Some(json!({ "model": model, "version": now["version"] })), Some(&t.owner))
            .await;
        assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "dashboard, {operator}: {}", r.text);
        assert!(r.text.contains("cannot be saved"), "{}", r.text);

        let report = json!({ "name": "Täglich", "dashboardId": b.id, "schedule": { "kind": "daily", "time": "10:00" },
                             "timeZone": "Europe/Berlin", "formats": ["pdf"], "language": "de",
                             "variables": variables });
        for (what, path, body) in [
            ("public link", format!("/dashboards/{}/public-links", b.id), json!({ "variables": variables })),
            (
                "snapshot",
                format!("/dashboards/{}/snapshots", b.id),
                json!({ "timeRange": range, "variables": variables }),
            ),
            ("report", "/reports".to_string(), report),
        ] {
            let r = t.post(&path, body).await;
            assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{what}, {operator}: {}", r.text);
            assert_eq!(r.body["error"]["reason"], "variables.filter_list_kept", "{what}, {operator}: {}", r.text);
        }
    }
    // A visitor sends no filters, and other routes take none.
    let r = t.post(&format!("/dashboards/{}/public-links", b.id), json!({})).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let token = r.body["token"].as_str().unwrap().to_string();
    let path = format!("/api/public/dashboards/{token}/panels/offen/query");
    let body = json!({ "timeRange": range, "filters": [is("land", "Schweiz")] });
    let r = t.send(Method::POST, &path, Some(body), None).await;
    assert!(r.status.is_client_error() && r.text.contains("filters"), "{}: {}", r.status, r.text);
    assert_eq!(b.source.len(), 36);
    t.finish().await;
}
