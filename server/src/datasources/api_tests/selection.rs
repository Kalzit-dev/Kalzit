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

/// A release holds for the sources and the variables its queries had: another default source, or
/// another value of a variable they use, may put another column behind the same name.
#[tokio::test]
async fn a_release_belongs_to_the_source_and_the_variables() {
    let t = T::new().await;
    switched_on(&t).await;
    let file = t.sqlite_file("a.db", SALES).await;
    let first = t.create_sqlite("Erste", &file).await;
    let file = t.sqlite_file("b.db", SALES).await;
    let second = t.create_sqlite("Zweite", &file).await;
    let sql = "SELECT ${spalte:identifier} FROM verkauf WHERE id < $bis AND $__filter ORDER BY id";
    let model = |source: &str, label: &str, column: &str, limit: &str, unused: &str| {
        json!({
            "schemaVersion": 2, "title": "Umsatz", "timeRange": { "from": "now-6h", "to": "now" },
            "variables": [
                { "name": "quelle", "type": "datasource", "datasourceKind": "sqlite", "current": source },
                { "name": "spalte", "type": "constant", "label": label, "current": column },
                { "name": "bis", "type": "constant", "current": limit },
                { "name": "frei", "type": "textbox", "current": unused }
            ],
            "panels": [{ "id": "p", "type": "table", "title": "p", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                         "targets": [{ "refId": "A", "datasourceId": "$quelle", "query": { "sql": sql } }] }]
        })
    };
    let settings = json!({ "panels": { "p": { "follows": [{ "field": "betrag" }] } } });
    let start = model(&first, "Spalte", "land", "9", "x");
    let r = t.post("/dashboards", json!({ "model": start, "selection": settings })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    assert_eq!(r.body["selection"]["panels"]["p"]["released"], true, "{}", r.text);
    let id = r.body["id"].as_str().unwrap().to_string();
    let path = t.path(&format!("/dashboards/{id}"));
    let mut version = r.body["version"].clone();

    let outcome = async |variables: Value| {
        let filters = json!([{ "key": "betrag", "operator": "between", "value": "", "values": ["7", "8"] }]);
        let body = json!({ "timeRange": range(), "filters": filters, "variables": variables });
        let r = t.panel(&t.owner, &id, "p", body).await;
        let filter = &r.body["results"]["A"]["selection"]["filters"][0];
        assert!(filter.is_object(), "{}", r.text);
        filter["reason"].as_str().unwrap_or("applied").to_string()
    };
    assert_eq!(outcome(json!({})).await, "applied");
    // The source someone picks for themselves is not the one of the release.
    assert_ne!(outcome(json!({ "quelle": second })).await, "applied");
    assert_eq!(outcome(json!({ "quelle": first })).await, "applied");

    for (what, changed, released) in [
        ("a label and a variable no query uses", model(&first, "Feld", "land", "9", "y"), true),
        ("the default source", model(&second, "Spalte", "land", "9", "x"), false),
        ("the column", model(&first, "Spalte", "id", "9", "x"), false),
        ("a value", model(&first, "Spalte", "land", "8", "x"), false),
        ("as it was released", start, true),
    ] {
        let body = json!({ "model": changed, "version": version });
        let r = t.send(Method::PUT, &path, Some(body), Some(&t.owner)).await;
        assert_eq!(r.status, StatusCode::OK, "{what}: {}", r.text);
        assert_eq!(r.body["selection"]["panels"]["p"]["released"], released, "{what}: {}", r.text);
        version = r.body["version"].clone();
        assert_eq!(outcome(json!({})).await == "applied", released, "{what}");
    }
    t.finish().await;
}

/// What was released for one table is not for another one a reader picks: a variable the query uses
/// as a name must have the value the dashboard stores, and so must one its options depend on. One
/// that is only bound as a value may differ.
#[tokio::test]
async fn a_release_ends_where_a_reader_picks_another_name() {
    let t = T::new().await;
    switched_on(&t).await;
    let tables = "CREATE TABLE kunden (id INTEGER, name TEXT, gehalt INTEGER);
                  INSERT INTO kunden VALUES (1, 'Anna', 10), (2, 'Bert', 20);
                  CREATE TABLE mitarbeiter (id INTEGER, name TEXT, gehalt INTEGER);
                  INSERT INTO mitarbeiter VALUES (1, 'Cora', 10), (2, 'Dirk', 20);";
    let file = t.sqlite_file("personal.db", tables).await;
    let source = t.create_sqlite("Personal", &file).await;
    let sql = "SELECT name FROM ${tabelle:identifier} WHERE id < $bis AND $__filter ORDER BY id";
    let model = json!({
        "schemaVersion": 2, "title": "Personal", "timeRange": { "from": "now-6h", "to": "now" },
        "variables": [
            { "name": "bis", "type": "textbox", "current": "9" },
            { "name": "tabelle", "type": "custom", "options": ["mitarbeiter", "kunden"], "current": "kunden" }
        ],
        "panels": [{ "id": "p", "type": "table", "title": "p", "grid": { "x": 0, "y": 0, "w": 12, "h": 8 },
                     "targets": [{ "refId": "A", "datasourceId": source, "query": { "sql": sql } }] }]
    });
    let settings = json!({ "panels": { "p": { "follows": [{ "field": "gehalt" }] } } });
    let r = t.post("/dashboards", json!({ "model": model, "selection": settings })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let id = r.body["id"].as_str().unwrap().to_string();
    let viewer = t.session_for_role("viewer", Some("viewer")).await;
    let run = async |table: &str, below: &str| {
        let variables = json!({ "tabelle": table, "bis": below });
        let body = json!({ "timeRange": range(), "variables": variables, "filters": [is("gehalt", "10")] });
        // The first run learns the fields the panel shows.
        t.panel(&viewer, &id, "p", body.clone()).await;
        let r = t.panel(&viewer, &id, "p", body).await;
        let a = &r.body["results"]["A"];
        let names = a["result"]["frame"]["fields"][0]["values"].clone();
        (names, a["selection"]["filters"][0]["reason"].as_str().unwrap_or("applied").to_string())
    };
    assert_eq!(run("kunden", "9").await, (json!(["Anna"]), "applied".into()));
    assert_eq!(run("kunden", "8").await, (json!(["Anna"]), "applied".into()), "a bound value");
    let all = (json!(["Cora", "Dirk"]), "selection.field_not_shown".to_string());
    assert_eq!(run("mitarbeiter", "9").await, all, "another table");
    t.finish().await;
}

/// A search cluster, a Prometheus and a Loki in one server, which records what it is asked.
async fn fake_sources(seen: Arc<std::sync::Mutex<Vec<String>>>) -> SocketAddr {
    let app = Router::new().fallback(move |uri: axum::http::Uri, body: String| {
        let seen = seen.clone();
        async move {
            let decoded = |text: &str| -> String {
                url::form_urlencoded::parse(text.as_bytes()).map(|(k, v)| format!("{k}={v} ")).collect()
            };
            let query = decoded(uri.query().unwrap_or_default());
            seen.lock().unwrap().push(format!("{} {query} {body} {}", uri.path(), decoded(&body)));
            let data = |data: Value| json!({ "status": "success", "data": data });
            axum::Json(match uri.path() {
                "/" => json!({ "version": { "number": "9.1.0" } }),
                p if p.starts_with("/_cat/indices") => json!([{ "index": "logs-1" }]),
                p if p.ends_with("/_mapping") => json!({ "logs-1": { "mappings": { "properties": {
                    "ort": { "type": "text", "fields": { "keyword": { "type": "keyword" } } },
                    "notiz": { "type": "text" }
                } } } }),
                p if p.ends_with("/_search") => json!({ "hits": { "hits": [{ "_id": "1", "_source": { "x": 1 } }] } }),
                "/api/v1/labels" => data(json!(["__name__", "ort"])),
                "/loki/api/v1/labels" => data(json!(["ort"])),
                "/api/v1/query_range" => data(json!({ "resultType": "matrix", "result": [
                    { "metric": { "__name__": "up" }, "values": [[1_700_000_000, "1"]] }] })),
                "/loki/api/v1/query_range" => data(json!({ "resultType": "streams", "result": [
                    { "stream": { "app": "a" }, "values": [["1700000000000000000", "Zeile"]] }] })),
                _ => json!({ "error": "unexpected" }),
            })
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

/// A released name goes through the source's own mapping: where the source has no such field, or
/// would compare single words, the answer is the whole one and says so. What the sources tell
/// about their fields is asked once for all the panels that follow.
#[tokio::test]
async fn a_released_field_is_one_the_source_can_compare() {
    let t = T::new().await;
    switched_on(&t).await;
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let addr = fake_sources(seen.clone()).await;
    let mut panels = Vec::new();
    let mut releases = serde_json::Map::new();
    let fields = json!([{ "field": "ort" }, { "field": "notiz" }, { "field": "fehlt" }]);
    for (kind, query) in [
        ("elasticsearch", json!({ "lucene": "*", "index": "logs-1" })),
        ("prometheus", json!({ "expr": "up" })),
        ("loki", json!({ "logql": "{app=\"a\"} | json" })),
    ] {
        let settings = json!({ "url": format!("http://{addr}") });
        let r = t.post("/datasources", json!({ "name": kind, "kind": kind, "settings": settings })).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
        panels.push(json!({ "id": kind, "type": "table", "title": kind, "grid": { "x": 0, "y": 0, "w": 6, "h": 8 },
                            "targets": [{ "refId": "A", "datasourceId": r.body["id"], "query": query }] }));
        releases.insert(kind.to_string(), json!({ "follows": fields }));
    }
    for (i, panel) in panels.iter_mut().enumerate() {
        panel["grid"]["y"] = json!(i * 8);
    }
    let model = json!({ "schemaVersion": 2, "title": "Freigaben", "timeRange": { "from": "now-6h", "to": "now" },
                        "variables": [], "panels": panels });
    let r = t.post("/dashboards", json!({ "model": model, "selection": { "panels": releases } })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let b = Board { t: &t, id: r.body["id"].as_str().unwrap().to_string(), source: String::new() };
    seen.lock().unwrap().clear();
    for (kind, field, reason, sent) in [
        ("elasticsearch", "ort", None, "ort.keyword"),
        ("elasticsearch", "notiz", Some("elasticsearch.filter_words"), ""),
        ("elasticsearch", "fehlt", Some("elasticsearch.filter_unmapped"), ""),
        ("prometheus", "ort", None, "ort=~\"Wien\""),
        ("prometheus", "fehlt", Some("prometheus.filter_no_label"), ""),
        ("loki", "ort", None, "ort=~\"Wien\""),
        ("loki", "fehlt", Some("loki.filter_no_stream_label"), ""),
    ] {
        let r = b.run(&t.owner, kind, json!([is(field, "Wien")])).await;
        let answer = &r.body["results"]["A"];
        assert!(answer["result"].is_object(), "{kind} {field}: {}", r.text);
        let filter = &answer["selection"]["filters"][0];
        assert_eq!(
            (filter["status"] == "applied", filter["reason"].as_str()),
            (reason.is_none(), reason),
            "{}",
            r.text
        );
        let asked = !sent.is_empty() && seen.lock().unwrap().iter().any(|s| s.contains(sent));
        assert_eq!(asked, reason.is_none(), "{kind} {field}: {:?}", seen.lock().unwrap());
        seen.lock().unwrap().retain(|s| s.contains("labels") || s.contains("_mapping"));
    }
    let seen = seen.lock().unwrap().clone();
    for read in ["/_mapping", "/api/v1/labels", "/loki/api/v1/labels"] {
        let path = |s: &str| s.split(' ').next().unwrap().to_string();
        let count =
            seen.iter().map(|s| path(s)).filter(|p| p == read || (read == "/_mapping" && p.ends_with(read))).count();
        assert_eq!(count, 1, "{read}: {seen:?}");
    }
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

    // The same values of another field are another selection, and each dashboard counts its own.
    t.setting("server", "cross_filter.requests_per_minute", json!(1)).await;
    assert_eq!(b.run(&t.owner, "offen", json!([is("land", "1")])).await.status, StatusCode::OK);
    let r = b.run(&t.owner, "offen", json!([is("id", "1")])).await;
    assert_eq!(r.body["error"]["reason"], "selection.too_many", "{}", r.text);
    let r = t.post("/dashboards", json!({ "model": b.read().await["model"] })).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let copy = Board { t: &t, id: r.body["id"].as_str().unwrap().to_string(), source: b.source.clone() };
    assert_eq!(copy.run(&t.owner, "offen", json!([is("id", "1")])).await.status, StatusCode::OK);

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

/// A panel's file holds the rows the panel shows. One that would look filtered and is not needs a
/// word of the caller, and says so inside where the format has a place for it.
#[tokio::test]
async fn a_file_holds_what_the_selection_left() {
    let t = T::new().await;
    let b = board(&t).await;
    switched_on(&t).await;
    let export = |format: &'static str, filters: Value, accept: Option<bool>| {
        let path = t.path(&format!("/dashboards/{}/panels/offen/export", b.id));
        let mut body = json!({ "timeRange": range(), "format": format, "language": "en", "filters": filters });
        if let Some(accept) = accept {
            body["acceptUnfiltered"] = json!(accept);
        }
        let req = Request::builder()
            .method(Method::POST)
            .uri(path)
            .header(header::HOST, "kalzit.test")
            .header(header::COOKIE, &t.owner)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let app = t.app.clone();
        async move {
            let r = app.oneshot(req).await.unwrap();
            let status = r.status();
            (status, r.into_body().collect().await.unwrap().to_bytes().to_vec())
        }
    };
    // The text of every sheet of an Excel file, one string per part that is there.
    let sheets = |bytes: &[u8]| -> Vec<String> {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut read = |name: &str| {
            let mut text = String::new();
            let found = zip.by_name(name).ok().map(|mut f| std::io::Read::read_to_string(&mut f, &mut text).unwrap());
            found.map(|_| text)
        };
        let names = ["xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/sharedStrings.xml"];
        names.iter().filter_map(|n| read(n)).collect()
    };
    assert_eq!(b.run(&t.owner, "offen", json!([])).await.status, StatusCode::OK);
    for format in ["csv", "json", "xlsx"] {
        let read = |bytes: &[u8]| match format {
            "xlsx" => sheets(bytes).concat(),
            _ => String::from_utf8(bytes.to_vec()).unwrap(),
        };
        // Applied: the rows that are left, and no note.
        let (status, bytes) = export(format, json!([is("land", "Schweiz")]), None).await;
        let text = read(&bytes);
        assert_eq!(status, StatusCode::OK, "{format}: {text}");
        assert!(text.contains("Schweiz") && !text.contains("Deutschland"), "{format}: {text}");
        assert!(!text.contains("does not narrow"), "{format}: {text}");

        // One of two filters does nothing: no file, and its name.
        let partly = || json!([is("land", "Schweiz"), is("betrag", "1")]);
        for accept in [None, Some(false)] {
            let (status, bytes) = export(format, partly(), accept).await;
            let error: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{format}: {error}");
            let error = &error["error"];
            assert_eq!(error["reason"], "selection.export_unfiltered", "{format}: {error}");
            assert_eq!((&error["field"], &error["params"]["fields"]), (&json!("filters"), &json!("betrag")));
        }
        let (status, bytes) = export(format, partly(), Some(true)).await;
        let text = read(&bytes);
        assert_eq!(status, StatusCode::OK, "{format}: {text}");
        assert!(text.contains("Schweiz") && !text.contains("Deutschland"), "{format}: {text}");
        let noted = text.contains("betrag") && text.contains("does not narrow this result");
        assert_eq!(noted, format != "csv", "{format}: {text}");
    }
    let (_, bytes) = export("xlsx", json!([is("land", "Schweiz")]), Some(true)).await;
    assert!(!sheets(&bytes).concat().contains("does not narrow"), "accepting it changes no filtered file");
    let empty = json!([{ "key": "land", "operator": "in", "value": "", "values": [] }]);
    assert_eq!(export("json", empty, Some(true)).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    t.finish().await;
}

/// The comparisons with a list belong to the selection: a filter variable takes none, and nothing
/// keeps one.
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

        // The bar does not offer them, not for one run either.
        let body = json!({ "timeRange": range, "variables": variables });
        let r = t.panel(&t.owner, &b.id, "offen", body).await;
        assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{operator}: {}", r.text);
        let error = &r.body["error"];
        assert_eq!(
            (&error["reason"], &error["params"]["operator"], &error["field"]),
            (&json!("variables.filter_operator"), &json!(operator), &json!("variables")),
            "{}",
            r.text
        );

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
