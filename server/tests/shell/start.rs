//! The start page: a person's own views and the default they follow (docs/api/start.md).

use super::*;

on_both_databases! {
    views_are_made_saved_ordered_and_deleted;
    views_belong_to_one_person;
    blocks_follow_the_rights_of_their_person;
    what_a_person_may_not_read_cannot_be_referred_to;
    layouts_out_of_bounds_are_refused;
    saves_at_the_same_time_do_not_overwrite_each_other;
    the_default_follows_rights_and_setup;
    the_default_of_the_team_comes_before_the_one_of_the_organization;
    views_of_a_later_version_stay_as_they_are;
    attention_has_one_kind_per_right;
    a_grant_or_a_team_is_right_enough;
    views_go_with_what_they_belong_to;
}

fn block(id: &str, kind: &str, grid: [u32; 4], settings: Value) -> Value {
    let [x, y, w, h] = grid;
    json!({ "id": id, "type": kind, "grid": { "x": x, "y": y, "w": w, "h": h }, "settings": settings })
}

fn doc(blocks: Vec<Value>) -> Value {
    json!({ "schema": 1, "blocks": blocks })
}

/// A document as an answer has it, the way the page sends it back.
fn sent_back(answer: &Value) -> Value {
    let mut doc = answer["doc"].clone();
    for block in doc["blocks"].as_array_mut().unwrap() {
        block.as_object_mut().unwrap().remove("available");
    }
    doc
}

fn kinds(view: &Value) -> Vec<&str> {
    view["doc"]["blocks"].as_array().unwrap().iter().map(|b| b["type"].as_str().unwrap()).collect()
}

fn reason(r: &Reply) -> &str {
    r.body["error"]["reason"].as_str().unwrap_or_default()
}

fn names(page: &Value) -> Vec<&str> {
    page["views"].as_array().unwrap().iter().map(|v| v["name"].as_str().unwrap()).collect()
}

impl TestApp {
    async fn start(&self, who: &str) -> Value {
        let r = self.get("~/start", who).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body
    }

    async fn new_view(&self, name: &str, blocks: Vec<Value>, who: &str) -> Value {
        let r = self.post("~/start/views", json!({ "name": name, "from": "empty", "doc": doc(blocks) }), who).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        r.body
    }

    async fn save(&self, id: &Value, body: Value, who: &str) -> Reply {
        let path = format!("~/start/views/{}", id.as_str().unwrap());
        self.send(Method::PUT, &self.path(&path), Some(body), Some(who)).await
    }

    async fn sql(&self, sql: &'static str, id: &str) {
        sqlx::query(sql).bind(id).execute(&self.state.db).await.unwrap();
    }

    async fn rows(&self) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM start_views").fetch_one(&self.state.db).await.unwrap()
    }
}

async fn views_are_made_saved_ordered_and_deleted(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    // Following: no row, nothing to save.
    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], page["views"].as_array().unwrap().len()), (&json!("builtin"), 1));
    let view = &page["views"][0];
    for none in ["id", "name", "version", "basedOn", "updatedAt"] {
        assert_eq!(view[none], Value::Null, "{none}");
    }
    assert_eq!(page["limits"], json!({ "views": 8, "blocks": 24, "queryBlocks": 6, "bytes": 65536 }));

    // The first "done": the default, changed.
    let mut own = sent_back(view);
    own["blocks"].as_array_mut().unwrap().remove(0);
    let r = t.post("~/start/views", json!({ "name": " Alltag ", "from": "default", "doc": own }), &vera).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let daily = r.body;
    assert_eq!(
        (&daily["name"], &daily["version"], &daily["basedOn"]),
        (&json!("Alltag"), &json!(1), &json!("builtin"))
    );
    assert_eq!(kinds(&daily).len(), kinds(view).len() - 1);
    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], names(&page)), (&json!("own"), vec!["Alltag"]));

    // An empty one, a copy, and the default as it is.
    let empty = t.post("~/start/views", json!({ "name": "Leer", "from": "empty" }), &vera).await.body;
    assert_eq!((kinds(&empty).len(), &empty["basedOn"]), (0, &Value::Null));
    let r = t.post("~/start/views", json!({ "name": "Kopie", "from": "view", "viewId": daily["id"] }), &vera).await;
    assert_eq!((r.status, &r.body["doc"], &r.body["basedOn"]), (StatusCode::CREATED, &daily["doc"], &json!("builtin")));
    let copy = r.body;
    let plain = t.post("~/start/views", json!({ "name": "Vorgabe", "from": "default" }), &vera).await.body;
    assert_eq!(&plain["doc"], &view["doc"]);

    // Saving counts the version and moves the time.
    t.clock.advance_ms(5000);
    let note = block("n", "note", [0, 0, 8, 3], json!({ "title": "Übergabe", "text": "- <b>Müller</b> anrufen" }));
    let mut layout = doc(vec![note.clone()]);
    layout["narrowOrder"] = json!(["n"]);
    let r = t.save(&empty["id"], json!({ "version": 1, "name": "Schicht", "doc": layout }), &vera).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!((&r.body["version"], &r.body["name"]), (&json!(2), &json!("Schicht")));
    assert_eq!(r.body["updatedAt"], t.clock.now_ms());
    assert_eq!(r.body["doc"]["blocks"][0]["settings"], note["settings"], "a note is text, kept as it is");
    assert_eq!(r.body["doc"]["narrowOrder"], json!(["n"]));
    let path = format!("~/start/views/{}", empty["id"].as_str().unwrap());
    assert_eq!(t.get(&path, &vera).await.body, r.body);

    // Names: 1 to 40 characters, one per person.
    for (name, status) in [
        ("Kopie", StatusCode::CONFLICT),
        ("  ", StatusCode::UNPROCESSABLE_ENTITY),
        ("a\tb", StatusCode::UNPROCESSABLE_ENTITY),
        (&"ü".repeat(41) as &str, StatusCode::UNPROCESSABLE_ENTITY),
    ] {
        let r = t.save(&empty["id"], json!({ "version": 2, "name": name, "doc": doc(vec![]) }), &vera).await;
        assert_eq!((r.status, r.field()), (status, "name"), "{name:?}: {}", r.body);
        let r = t.post("~/start/views", json!({ "name": name, "from": "empty" }), &vera).await;
        assert_eq!((r.status, r.field()), (status, "name"), "{name:?}: {}", r.body);
    }
    // Another person may use the same name.
    let emil = t.member("Emil", "editor").await;
    t.new_view("Kopie", vec![], &emil).await;

    // The order names each view once.
    let ids = [&plain["id"], &copy["id"], &empty["id"], &daily["id"]];
    let order = async |ids: Value| {
        t.send(Method::PUT, &t.path("~/start/order"), Some(json!({ "viewIds": ids })), Some(&vera)).await
    };
    let r = order(json!(ids)).await;
    assert_eq!((r.status, names(&r.body)), (StatusCode::OK, vec!["Vorgabe", "Kopie", "Schicht", "Alltag"]));
    let foreign = t.start(&emil).await["views"][0]["id"].clone();
    for wrong in [json!(ids[..3]), json!([ids[0], ids[0], ids[1], ids[2]]), json!([ids[0], ids[1], ids[2], foreign])] {
        let r = order(wrong).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "viewIds"));
    }
    assert_eq!(names(&t.start(&vera).await), ["Vorgabe", "Kopie", "Schicht", "Alltag"]);

    // Eight at most.
    for i in 5..=8 {
        t.new_view(&format!("Ansicht {i}"), vec![], &vera).await;
    }
    let r = t.post("~/start/views", json!({ "name": "Neunte", "from": "empty" }), &vera).await;
    assert_eq!((r.status, r.code()), (StatusCode::UNPROCESSABLE_ENTITY, "validation"), "{}", r.body);
    assert_eq!((reason(&r), &r.body["error"]["params"]["max"]), ("start.views_full", &json!("8")));

    // A reset takes the default and keeps the name and the place.
    let reset =
        async |id: &Value| t.post(&format!("~/start/views/{}/reset", id.as_str().unwrap()), Value::Null, &vera).await;
    let r = reset(&empty["id"]).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let back = &r.body["views"][2];
    assert_eq!((&back["name"], &back["version"], &back["basedOn"]), (&json!("Schicht"), &json!(3), &json!("builtin")));
    assert_eq!(back["doc"], view["doc"]);

    // All but one can go; the last one is reset, and its person follows again.
    let page = t.start(&vera).await;
    let views = page["views"].as_array().unwrap();
    for gone in &views[1..] {
        let r = t.delete(&format!("~/start/views/{}", gone["id"].as_str().unwrap()), &vera).await;
        assert_eq!(r.status, StatusCode::NO_CONTENT, "{}", r.body);
    }
    let r = t.delete(&format!("~/start/views/{}", views[0]["id"].as_str().unwrap()), &vera).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "start.last_view"), "{}", r.body);
    let r = reset(&views[0]["id"]).await;
    assert_eq!((r.status, &r.body["origin"]), (StatusCode::OK, &json!("builtin")));
    assert_eq!(t.rows().await, 1, "only Emil's is left");
}

async fn views_belong_to_one_person(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    let ada = t.member("Ada", "admin").await;
    let note = block("n", "note", [0, 0, 8, 3], json!({ "text": "Nur für mich" }));
    let view = t.new_view("Meins", vec![note], &vera).await;
    let path = format!("~/start/views/{}", view["id"].as_str().unwrap());
    // Neither an admin nor the owner, a server admin, gets it or learns that it is there.
    for who in [&ada, &t.owner] {
        let unknown = t.get("~/start/views/01900000-0000-7000-8000-000000000000", who).await;
        let read = t.get(&path, who).await;
        assert_eq!((read.status, &read.body), (StatusCode::NOT_FOUND, &unknown.body));
        let save = t.save(&view["id"], json!({ "version": 1, "name": "X", "doc": doc(vec![]) }), who).await;
        assert_eq!((save.status, &save.body), (StatusCode::NOT_FOUND, &unknown.body));
        assert_eq!(t.delete(&path, who).await.status, StatusCode::NOT_FOUND);
        assert_eq!(t.post(&format!("{path}/reset"), Value::Null, who).await.status, StatusCode::NOT_FOUND);
        let copied = json!({ "name": "Kopie", "from": "view", "viewId": view["id"] });
        let r = t.post("~/start/views", copied, who).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "viewId"));
        assert_eq!(t.start(who).await["origin"], "builtin");
    }
    assert_eq!(t.get(&path, &vera).await.body, view, "nothing changed");

    // The same person in another organization has other views there.
    let (other, _) = t.foreign_org_with("Fremd").await;
    let vera_id = t.user_id("Vera").await;
    sqlx::query("INSERT INTO org_members (org_id, user_id, role, created_at) VALUES ($1, $2, 'viewer', 0)")
        .bind(&other)
        .bind(&vera_id)
        .execute(&t.state.db)
        .await
        .unwrap();
    let there = t.get(&format!("/orgs/{other}/start"), &vera).await;
    assert_eq!((there.status, &there.body["origin"]), (StatusCode::OK, &json!("builtin")), "{}", there.body);
    let r = t.get(&format!("/orgs/{other}/start/views/{}", view["id"].as_str().unwrap()), &vera).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND);
    let body = json!({ "name": "Meins", "from": "empty" });
    assert_eq!(t.post(&format!("/orgs/{other}/start/views"), body, &vera).await.status, StatusCode::CREATED);
    // Who is no member reaches nothing.
    let stranger = t.get(&format!("/orgs/{other}/start"), &ada).await;
    assert_eq!(stranger.status, StatusCode::NOT_FOUND);
}

/// A dashboard with a panel `p1`, and an exploration, both inside `folder`.
async fn targets(t: &TestApp, folder: &str) -> (String, String) {
    let mut with_panel = model("Tresorzahlen");
    with_panel["panels"] =
        json!([{ "id": "p1", "type": "text", "title": "Geheim", "grid": { "x": 0, "y": 0, "w": 8, "h": 4 } }]);
    let dashboard = id_of(t.post("~/dashboards", json!({ "folderId": folder, "model": with_panel }), &t.owner).await);
    let exploration = uuid::Uuid::now_v7().to_string();
    sqlx::query(
        "INSERT INTO analyses (id, org_id, folder_id, title, search_title, body, version, exploration, created_at, \
         updated_at) VALUES ($1, $2, $3, 'Tresornetz', 'tresornetz', '{}', 1, 1, 0, 0)",
    )
    .bind(&exploration)
    .bind(&t.org)
    .bind(folder)
    .execute(&t.state.db)
    .await
    .unwrap();
    (dashboard, exploration)
}

async fn blocks_follow_the_rights_of_their_person(t: TestApp) {
    let vault = t.folder("Tresor", None, true).await;
    let (dashboard, exploration) = targets(&t, &vault).await;
    let vera = t.member("Vera", "viewer").await;
    let grant = t.grant("Vera", "folder", &vault, "view").await;
    let panel = json!({ "dashboardId": dashboard, "panelId": "p1", "title": "Tresorstand", "refresh": "1m" });
    let blocks = vec![
        block("p", "panel", [0, 0, 8, 5], panel.clone()),
        block("f", "folder", [8, 0, 8, 7], json!({ "folderId": vault })),
        block("g", "graph", [16, 0, 8, 7], json!({ "explorationId": exploration })),
        block("r", "alertRules", [0, 5, 8, 5], json!({ "folderId": vault, "states": ["firing"] })),
        block("n", "note", [0, 10, 8, 3], json!({ "text": "bleibt" })),
    ];
    let view = t.new_view("Alltag", blocks, &vera).await;
    let path = format!("~/start/views/{}", view["id"].as_str().unwrap());
    let available = |view: &Value| -> Vec<bool> {
        view["doc"]["blocks"].as_array().unwrap().iter().map(|b| b["available"].as_bool().unwrap()).collect()
    };
    assert_eq!(available(&view), [true; 5]);

    // Without the right every block stands where it was, and says nothing of what it showed.
    assert_eq!(t.delete(&format!("~/grants/{grant}"), &t.owner).await.status, StatusCode::NO_CONTENT);
    let lost = t.get(&path, &vera).await.body;
    assert_eq!(available(&lost), [false, false, false, false, true]);
    assert_eq!(lost, t.start(&vera).await["views"][0]);
    let text = lost.to_string();
    for word in [dashboard.as_str(), &vault, &exploration, "Tresor", "Geheim", "firing"] {
        assert!(!text.contains(word), "{word} in {text}");
    }
    assert_eq!(lost["doc"]["blocks"][0]["grid"], view["doc"]["blocks"][0]["grid"]);

    // The view can still be saved, and what is unavailable keeps its settings.
    let mut changed = sent_back(&lost);
    changed["blocks"][0]["grid"]["y"] = json!(20);
    changed["blocks"].as_array_mut().unwrap().remove(2);
    let r = t.save(&view["id"], json!({ "version": 1, "name": "Alltag", "doc": changed }), &vera).await;
    assert_eq!((r.status, available(&r.body)), (StatusCode::OK, vec![false, false, false, true]), "{}", r.body);
    // A copy of it gives no more away.
    let copy = json!({ "name": "Kopie", "from": "view", "viewId": view["id"] });
    let copy = t.post("~/start/views", copy, &vera).await.body;
    assert_eq!(copy["doc"], r.body["doc"]);
    // As a new block the same reference is refused.
    let again = doc(vec![block("neu", "panel", [0, 0, 8, 5], panel.clone())]);
    let r = t.save(&view["id"], json!({ "version": 2, "name": "Alltag", "doc": again }), &vera).await;
    assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "doc"));

    // With the right the blocks are back, in the copy too.
    t.grant("Vera", "folder", &vault, "view").await;
    for id in [&view["id"], &copy["id"]] {
        let back = t.get(&format!("~/start/views/{}", id.as_str().unwrap()), &vera).await.body;
        assert_eq!(available(&back), [true; 4]);
        assert_eq!(back["doc"]["blocks"][0]["settings"], panel);
        assert_eq!(back["doc"]["blocks"][0]["grid"]["y"], 20);
    }

    // The trash takes the panel away, the restore brings it back.
    assert_eq!(t.delete(&format!("~/dashboards/{dashboard}"), &t.owner).await.status, StatusCode::NO_CONTENT);
    assert_eq!(available(&t.get(&path, &vera).await.body), [false, true, true, true]);
    let r = t.post(&format!("~/dashboards/{dashboard}/restore"), Value::Null, &t.owner).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(available(&t.get(&path, &vera).await.body), [true; 4]);
    // So does a dashboard without that panel.
    t.sql("UPDATE dashboard_versions SET model = REPLACE(model, 'p1', 'p2') WHERE dashboard_id = $1", &dashboard).await;
    assert_eq!(available(&t.get(&path, &vera).await.body), [false, true, true, true]);

    // A role without alerts: the rules go, whatever the folder.
    let role = json!({ "name": "Leser", "permissions": ["dashboards:read", "folders:read"] });
    let role = id_of(t.post("~/roles", role, &t.owner).await);
    sqlx::query("UPDATE org_members SET role = $1 WHERE user_id = $2")
        .bind(&role)
        .bind(t.user_id("Vera").await)
        .execute(&t.state.db)
        .await
        .unwrap();
    assert_eq!(available(&t.get(&path, &vera).await.body), [false, true, false, true]);
    let types: Vec<Value> = t.start(&vera).await["blockTypes"].as_array().unwrap().clone();
    let types: Vec<&str> = types.iter().map(|b| b["type"].as_str().unwrap()).collect();
    // The graph through the grant on the folder; the list of analyses needs the role.
    assert_eq!(types, ["favorites", "recents", "folder", "panel", "graph", "activity", "note", "learn"]);
}

async fn what_a_person_may_not_read_cannot_be_referred_to(t: TestApp) {
    let vault = t.folder("Tresor", None, true).await;
    let (dashboard, exploration) = targets(&t, &vault).await;
    let open = t.folder("Vertrieb", None, false).await;
    let (shown, plain) = targets(&t, &open).await;
    let (other, foreign) = t.foreign_org_with("Fremd").await;
    sqlx::query(
        "INSERT INTO folders (id, org_id, name, version, created_at, updated_at) VALUES ('ff', $1, 'Fremd', 1, 0, 0)",
    )
    .bind(&other)
    .execute(&t.state.db)
    .await
    .unwrap();
    let saved = t.dashboard("Kein Netz", None).await;
    sqlx::query("UPDATE analyses SET exploration = 0 WHERE id = $1").bind(&plain).execute(&t.state.db).await.unwrap();
    let team = id_of(t.post("~/teams", json!({ "name": "Technik" }), &t.owner).await);
    let vera = t.member("Vera", "viewer").await;

    let refused = async |kind: &str, settings: Value, who: &str| {
        let body =
            json!({ "name": "Neu", "from": "empty", "doc": doc(vec![block("b", kind, [0, 0, 8, 7], settings)]) });
        let r = t.post("~/start/views", body, who).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "doc"), "{kind}: {}", r.body);
        r.body
    };
    // What is hidden, in the other organization, of another kind or not there at all answers alike.
    let nothing = refused("folder", json!({ "folderId": "gibt-es-nicht" }), &vera).await;
    for (kind, settings) in [
        ("folder", json!({ "folderId": vault })),
        ("folder", json!({ "folderId": "ff" })),
        ("alertRules", json!({ "folderId": vault })),
        ("activity", json!({ "folderId": vault })),
        ("activity", json!({ "teamId": team })),
        ("activity", json!({ "teamId": "gibt-es-nicht" })),
        ("panel", json!({ "dashboardId": dashboard, "panelId": "p1" })),
        ("panel", json!({ "dashboardId": foreign, "panelId": "p1" })),
        ("panel", json!({ "dashboardId": shown, "panelId": "p9" })),
        ("panel", json!({ "dashboardId": saved, "panelId": "p1" })),
        ("graph", json!({ "explorationId": exploration })),
        ("graph", json!({ "explorationId": plain })),
        // Kinds a viewer has no right to.
        ("sources", json!({})),
        ("reports", json!({})),
        ("fromYou", json!({})),
        ("quickActions", json!({})),
        ("firstSteps", json!({})),
    ] {
        assert_eq!(refused(kind, settings, &vera).await, nothing, "{kind}");
    }
    // Not even the owner refers to the other organization, or to a team without being in it.
    assert_eq!(refused("panel", json!({ "dashboardId": foreign, "panelId": "p1" }), &t.owner).await, nothing);
    assert_eq!(refused("activity", json!({ "teamId": team }), &t.owner).await, nothing);
    assert_eq!(t.rows().await, 0);

    let vera_id = t.user_id("Vera").await;
    let r = t
        .send(
            Method::PUT,
            &t.path(&format!("~/teams/{team}/members/{vera_id}")),
            Some(json!({ "role": "member" })),
            Some(&t.owner),
        )
        .await;
    assert!(r.status.is_success(), "{}", r.body);
    let mine = vec![
        block("t", "activity", [0, 0, 8, 7], json!({ "teamId": team, "period": "14d" })),
        block("f", "folder", [8, 0, 8, 7], json!({ "folderId": open })),
        block("p", "panel", [16, 0, 8, 7], json!({ "dashboardId": shown, "panelId": "p1" })),
    ];
    let view = t.new_view("Alltag", mine, &vera).await;
    assert!(view["doc"]["blocks"].as_array().unwrap().iter().all(|b| b["available"] == true), "{view}");
}

async fn layouts_out_of_bounds_are_refused(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    let view = t.new_view("Alltag", vec![], &vera).await;
    let note = |i: usize, text: &str| block(&format!("n{i}"), "note", [0, 0, 4, 3], json!({ "text": text }));
    let mut hidden = note(0, "");
    hidden["available"] = json!(true);
    for (name, layout) in [
        ("no document", json!("leer")),
        ("another schema", json!({ "schema": 2, "blocks": [] })),
        ("too many blocks", doc((0..25).map(|i| note(i, "")).collect())),
        ("too large", doc((0..17).map(|i| note(i, &"x".repeat(4000))).collect())),
        ("smaller than the kind allows", doc(vec![block("n", "note", [0, 0, 3, 3], json!({}))])),
        ("wider than the grid", doc(vec![block("n", "note", [20, 0, 5, 3], json!({}))])),
        ("an unknown kind", doc(vec![block("n", "wetter", [0, 0, 8, 3], json!({}))])),
        ("an unknown setting", doc(vec![block("n", "note", [0, 0, 8, 3], json!({ "html": "<b>" }))])),
        ("a field of the answer", doc(vec![hidden])),
        ("one id twice", doc(vec![note(0, ""), note(0, "")])),
    ] {
        let r = t.save(&view["id"], json!({ "version": 1, "name": "Alltag", "doc": layout }), &vera).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "doc"), "{name}: {}", r.body);
    }
    for (layout, code, max) in [
        (doc((0..25).map(|i| note(i, "")).collect()), "start.blocks_full", "24"),
        (doc((0..17).map(|i| note(i, &"x".repeat(4000))).collect()), "start.view_too_large", "64"),
    ] {
        let r = t.save(&view["id"], json!({ "version": 1, "name": "Alltag", "doc": layout }), &vera).await;
        assert_eq!((reason(&r), &r.body["error"]["params"]["max"]), (code, &json!(max)));
    }
    // Far beyond the limit the body is not even read.
    let huge = doc(vec![note(0, &"x".repeat(300 * 1024))]);
    let r = t.save(&view["id"], json!({ "version": 1, "name": "Alltag", "doc": huge }), &vera).await;
    assert_eq!((r.status, r.code()), (StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large"));
    // Unknown fields next to it, and a source without its view.
    let r = t.save(&view["id"], json!({ "version": 1, "name": "A", "doc": doc(vec![]), "orgId": "x" }), &vera).await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY);
    for body in [json!({ "name": "B", "from": "view" }), json!({ "name": "B", "from": "empty", "viewId": view["id"] })]
    {
        let r = t.post("~/start/views", body, &vera).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "viewId"));
    }
    assert_eq!(t.get(&format!("~/start/views/{}", view["id"].as_str().unwrap()), &vera).await.body, view);
}

async fn saves_at_the_same_time_do_not_overwrite_each_other(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    let view = t.new_view("Alltag", vec![], &vera).await;
    let from = |device: &str| {
        let note = block("n", "note", [0, 0, 8, 3], json!({ "text": device }));
        json!({ "version": 1, "name": "Alltag", "doc": doc(vec![note]) })
    };
    // Two devices that read the same version: one saves, the other gets what is stored now.
    let (a, b) = tokio::join!(t.save(&view["id"], from("eins"), &vera), t.save(&view["id"], from("zwei"), &vera));
    let (won, lost) = if a.status == StatusCode::OK { (a, b) } else { (b, a) };
    assert_eq!((won.status, &won.body["version"]), (StatusCode::OK, &json!(2)), "{}", won.body);
    assert_eq!((lost.status, lost.code()), (StatusCode::CONFLICT, "version_conflict"), "{}", lost.body);
    assert_eq!(lost.body["current"], won.body);
    let ahead = json!({ "version": 9, "name": "Alltag", "doc": doc(vec![]) });
    assert_eq!(t.save(&view["id"], ahead, &vera).await.code(), "version_conflict");

    // One name, asked for twice at once.
    let twice = json!({ "name": "Nacht", "from": "empty" });
    let (a, b) =
        tokio::join!(t.post("~/start/views", twice.clone(), &vera), t.post("~/start/views", twice.clone(), &vera));
    let mut got = [a.status, b.status];
    got.sort();
    assert_eq!(got, [StatusCode::CREATED, StatusCode::CONFLICT], "{} {}", a.body, b.body);

    // The last two views, deleted at once: one stays.
    let page = t.start(&vera).await;
    let paths: Vec<String> = page["views"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| format!("~/start/views/{}", v["id"].as_str().unwrap()))
        .collect();
    let (a, b) = tokio::join!(t.delete(&paths[0], &vera), t.delete(&paths[1], &vera));
    let mut got = [a.status, b.status];
    got.sort();
    assert_eq!(got, [StatusCode::NO_CONTENT, StatusCode::CONFLICT], "{} {}", a.body, b.body);

    // Seven, and two more at once: one of them is the eighth.
    for i in 2..=7 {
        t.new_view(&format!("Ansicht {i}"), vec![], &vera).await;
    }
    let one = |name: &str| json!({ "name": name, "from": "empty" });
    let (a, b) = tokio::join!(
        t.post("~/start/views", one("Achte"), &vera),
        t.post("~/start/views", one("Auch die achte"), &vera)
    );
    let mut got = [a.status, b.status];
    got.sort();
    assert_eq!(got, [StatusCode::CREATED, StatusCode::UNPROCESSABLE_ENTITY], "{} {}", a.body, b.body);
    assert_eq!(t.rows().await, 8);
}

async fn the_default_follows_rights_and_setup(t: TestApp) {
    // A new installation: the owner sets things up, and learns.
    let page = t.start(&t.owner).await;
    assert_eq!(kinds(&page["views"][0])[..2], ["firstSteps", "learn"], "{page}");
    assert_eq!(page["blockTypes"].as_array().unwrap().len(), 16);
    let first = page["blockTypes"].as_array().unwrap().iter().find(|b| b["type"] == "firstSteps").unwrap();
    assert_eq!(
        first,
        &json!({ "type": "firstSteps", "minW": 8, "minH": 4, "w": 16, "h": 6, "multiple": false, "queries": false,
                 "parts": ["datasource", "explore", "dashboard", "members"] })
    );
    // A viewer has nothing to set up and sees only what they may use, without a gap at the top.
    let vera = t.member("Vera", "viewer").await;
    let page = t.start(&vera).await;
    let seen = &page["views"][0];
    assert_eq!(kinds(seen), ["attention", "favorites", "recents", "activity", "learn"]);
    assert!(seen["doc"]["blocks"].as_array().unwrap().iter().all(|b| b["available"] == true));
    let y = |kind: &str| {
        let blocks = seen["doc"]["blocks"].as_array().unwrap();
        blocks.iter().find(|b| b["type"] == kind).unwrap()["grid"]["y"].as_u64().unwrap()
    };
    assert_eq!((y("attention"), y("favorites"), y("learn")), (0, 5, 12));

    // Everything is there: the first steps are gone.
    t.dashboard("Umsatz", None).await;
    assert_eq!(kinds(&t.start(&t.owner).await["views"][0])[0], "firstSteps", "a data source is missing");
    t.datasource("shop").await;
    let kinds_now: Vec<String> = kinds(&t.start(&t.owner).await["views"][0]).into_iter().map(str::to_string).collect();
    assert_eq!(kinds_now, ["attention", "sources", "favorites", "recents", "activity", "fromYou", "learn"]);

    // Tips off: no learning, neither in the default nor among the blocks.
    let r = t.patch("/me/preferences", json!({ "showTips": false }), &vera).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let page = t.start(&vera).await;
    assert!(!kinds(&page["views"][0]).contains(&"learn"));
    assert!(!page["blockTypes"].as_array().unwrap().iter().any(|b| b["type"] == "learn"));
}

/// Their routes are still to come, so the rows are written here.
async fn the_default_of_the_team_comes_before_the_one_of_the_organization(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    let team = id_of(t.post("~/teams", json!({ "name": "Vertrieb" }), &t.owner).await);
    let other = id_of(t.post("~/teams", json!({ "name": "Technik" }), &t.owner).await);
    let path = t.path(&format!("~/teams/{team}/members/{}", t.user_id("Vera").await));
    let r = t.send(Method::PUT, &path, Some(json!({ "role": "member" })), Some(&t.owner)).await;
    assert!(r.status.is_success(), "{}", r.body);
    let (org_name,): (String,) =
        sqlx::query_as("SELECT name FROM orgs WHERE id = $1").bind(&t.org).fetch_one(&t.state.db).await.unwrap();
    let default = async |kind: &str, team: Option<&str>, text: &str| {
        let blocks = [
            block("n", "note", [0, 0, 8, 3], json!({ "text": text })),
            block("q", "quickActions", [8, 0, 8, 4], json!({})),
        ];
        sqlx::query(
            "INSERT INTO start_views (id, org_id, owner_kind, team_id, name, position, doc, version, updated_at) \
             VALUES ($1, $2, $3, $4, 'Vorgabe', 1, $5, 1, 0)",
        )
        .bind(format!("v{text}"))
        .bind(&t.org)
        .bind(kind)
        .bind(team)
        .bind(json!({ "schema": 1, "blocks": blocks, "narrowOrder": [] }).to_string())
        .execute(&t.state.db)
        .await
        .unwrap();
    };
    let text = |page: &Value| page["views"][0]["doc"]["blocks"][0]["settings"]["text"].clone();
    let work_in = async |team: Value| {
        let body = json!({ "teamId": team });
        let r = t.send(Method::PUT, &t.path("~/team-context"), Some(body), Some(&vera)).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    };

    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], &page["default"]), (&json!("builtin"), &json!({ "origin": "builtin", "name": null })));

    default("org", None, "org").await;
    default("team", Some(&other), "other").await;
    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], &page["default"]), (&json!("org"), &json!({ "origin": "org", "name": org_name })));
    assert_eq!((text(&page), kinds(&page["views"][0])), (json!("org"), vec!["note"]), "only what a viewer may use");
    assert!(!page.to_string().contains("Technik"), "{page}");

    default("team", Some(&team), "team").await;
    let of_team = json!({ "origin": "team", "name": "Vertrieb" });
    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], &page["default"], text(&page)), (&json!("team"), &of_team, json!("team")));
    // All areas: no team, so the organization's.
    work_in(Value::Null).await;
    assert_eq!(t.start(&vera).await["origin"], "org");
    work_in(json!(team)).await;

    // A view of one's own remembers where it came from, and still says what a reset goes back to.
    let made = t.post("~/start/views", json!({ "name": "Alltag", "from": "default" }), &vera).await;
    assert_eq!((made.status, &made.body["basedOn"]), (StatusCode::CREATED, &json!("team")), "{}", made.body);
    let page = t.start(&vera).await;
    assert_eq!((&page["origin"], &page["default"]), (&json!("own"), &of_team));

    // One this version cannot read counts as none.
    t.sql("UPDATE start_views SET doc = '{\"schema\": 99}' WHERE id = $1", "vteam").await;
    assert_eq!(t.start(&vera).await["default"]["origin"], "org");
}

/// After going back to this version from a later one, and with a damaged row.
async fn views_of_a_later_version_stay_as_they_are(t: TestApp) {
    let vera = t.member("Vera", "viewer").await;
    let note = |id: &str| block(id, "note", [0, 0, 8, 3], json!({ "text": id }));
    let mut ids = Vec::new();
    for name in ["Heute", "Morgen", "Kaputt"] {
        ids.push(t.new_view(name, vec![note("n")], &vera).await["id"].clone());
    }
    let later = r#"{"schema":2,"blocks":[],"narrowOrder":[],"farbe":"rot"}"#;
    for (id, stored) in [(&ids[1], later), (&ids[2], "{")] {
        sqlx::query("UPDATE start_views SET doc = $1 WHERE id = $2")
            .bind(stored)
            .bind(id.as_str().unwrap())
            .execute(&t.state.db)
            .await
            .unwrap();
    }
    // The page works, and says which ones it cannot show.
    let page = t.start(&vera).await;
    let views = page["views"].as_array().unwrap();
    assert_eq!(names(&page), ["Heute", "Morgen", "Kaputt"]);
    assert_eq!(views.iter().map(|v| v["readable"].as_bool().unwrap()).collect::<Vec<_>>(), [true, false, false]);
    assert_eq!((kinds(&views[0]).len(), kinds(&views[1]).len()), (1, 0));
    // Neither saved over nor copied.
    for id in &ids[1..] {
        let one = t.get(&format!("~/start/views/{}", id.as_str().unwrap()), &vera).await;
        assert_eq!((one.status, &one.body["readable"]), (StatusCode::OK, &json!(false)));
        let r = t.save(id, json!({ "version": 1, "name": "Neu", "doc": doc(vec![note("n")]) }), &vera).await;
        assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "start.view_unreadable"), "{}", r.body);
        let r = t.post("~/start/views", json!({ "name": "Kopie", "from": "view", "viewId": id }), &vera).await;
        assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "start.view_unreadable"), "{}", r.body);
    }
    // Moving keeps them as they are.
    let order = json!({ "viewIds": [ids[1], ids[0], ids[2]] });
    let r = t.send(Method::PUT, &t.path("~/start/order"), Some(order), Some(&vera)).await;
    assert_eq!((r.status, names(&r.body)), (StatusCode::OK, vec!["Morgen", "Heute", "Kaputt"]));
    let stored: String = sqlx::query_scalar("SELECT doc FROM start_views WHERE id = $1")
        .bind(ids[1].as_str().unwrap())
        .fetch_one(&t.state.db)
        .await
        .unwrap();
    assert_eq!(stored, later);
    // On purpose they go: reset, deleted, and reset as the only one.
    let path = |id: &Value| format!("~/start/views/{}", id.as_str().unwrap());
    let r = t.post(&format!("{}/reset", path(&ids[1])), Value::Null, &vera).await;
    assert_eq!((r.status, &r.body["views"][0]["readable"]), (StatusCode::OK, &json!(true)), "{}", r.body);
    for id in &ids[..2] {
        assert_eq!(t.delete(&path(id), &vera).await.status, StatusCode::NO_CONTENT);
    }
    let r = t.post(&format!("{}/reset", path(&ids[2])), Value::Null, &vera).await;
    assert_eq!((r.status, &r.body["origin"]), (StatusCode::OK, &json!("builtin")), "{}", r.body);
}

/// Somebody whose role reads no dashboard, folder or analysis of the organization.
async fn a_grant_or_a_team_is_right_enough(t: TestApp) {
    let folder = t.folder("Vertrieb", None, false).await;
    let (dashboard, exploration) = targets(&t, &folder).await;
    let role = id_of(t.post("~/roles", json!({ "name": "Gast", "permissions": ["teams:read"] }), &t.owner).await);
    let gast = t.member("Gast", "viewer").await;
    let gast_id = t.user_id("Gast").await;
    sqlx::query("UPDATE org_members SET role = $1 WHERE user_id = $2")
        .bind(&role)
        .bind(&gast_id)
        .execute(&t.state.db)
        .await
        .unwrap();
    let types = async || -> Vec<String> {
        let page = t.start(&gast).await;
        page["blockTypes"].as_array().unwrap().iter().map(|b| b["type"].as_str().unwrap().to_string()).collect()
    };
    let panel = || block("p", "panel", [0, 0, 8, 5], json!({ "dashboardId": dashboard, "panelId": "p1" }));
    let create = async |name: &str, blocks: Vec<Value>| {
        t.post("~/start/views", json!({ "name": name, "from": "empty", "doc": doc(blocks) }), &gast).await
    };
    assert_eq!(types().await, ["note", "learn"]);
    assert_eq!(create("Neu", vec![panel()]).await.status, StatusCode::UNPROCESSABLE_ENTITY);

    // A grant on the dashboard: its panel, and nothing of the folder it is in.
    let grant = t.grant("Gast", "dashboard", &dashboard, "view").await;
    assert_eq!(types().await, ["favorites", "recents", "panel", "activity", "note", "learn"]);
    // What they marked and opened is in the lists, whose kind the blocks offer.
    let page = t.start(&gast).await;
    let favorites = page["blockTypes"].as_array().unwrap().iter().find(|b| b["type"] == "favorites").unwrap();
    assert_eq!(favorites["parts"], json!(["dashboards"]));
    assert_eq!(kinds(&page["views"][0]), ["favorites", "recents", "activity", "learn"]);
    let star = t.path(&format!("~/dashboards/{dashboard}/star"));
    assert!(t.send(Method::PUT, &star, None, Some(&gast)).await.status.is_success());
    assert_eq!(t.get("~/stars", &gast).await.body["items"][0]["id"], json!(dashboard));
    let view = create("Panel", vec![panel()]).await;
    assert_eq!((view.status, &view.body["doc"]["blocks"][0]["available"]), (StatusCode::CREATED, &json!(true)));
    let in_folder = || block("f", "folder", [0, 0, 8, 7], json!({ "folderId": folder }));
    assert_eq!(create("Ordner", vec![in_folder()]).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(t.delete(&format!("~/grants/{grant}"), &t.owner).await.status, StatusCode::NO_CONTENT);
    assert_eq!(types().await, ["note", "learn"]);
    assert_eq!(t.start(&gast).await["views"][0]["doc"]["blocks"][0]["available"], json!(false));

    // The team that owns the folder: everything in it.
    let team = id_of(t.post("~/teams", json!({ "name": "Technik" }), &t.owner).await);
    let path = t.path(&format!("~/teams/{team}/members/{gast_id}"));
    let r = t.send(Method::PUT, &path, Some(json!({ "role": "member" })), Some(&t.owner)).await;
    assert!(r.status.is_success(), "{}", r.body);
    sqlx::query("UPDATE folders SET owner_team_id = $1 WHERE id = $2")
        .bind(&team)
        .bind(&folder)
        .execute(&t.state.db)
        .await
        .unwrap();
    assert_eq!(
        types().await,
        ["favorites", "recents", "folder", "panel", "graph", "activity", "note", "learn"]
    );
    let graph = block("g", "graph", [8, 0, 8, 7], json!({ "explorationId": exploration }));
    let r = create("Alles", vec![panel(), in_folder(), graph]).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    assert!(r.body["doc"]["blocks"].as_array().unwrap().iter().all(|b| b["available"] == true), "{}", r.body);
}

async fn views_go_with_what_they_belong_to(t: TestApp) {
    // Leaving the organization ends the views there.
    let gast = t.member("Gast", "viewer").await;
    t.new_view("Alltag", vec![], &gast).await;
    let gast_id = t.user_id("Gast").await;
    assert_eq!(t.delete(&format!("~/members/{gast_id}"), &t.owner).await.status, StatusCode::NO_CONTENT);
    assert_eq!(t.rows().await, 0);
    for name in ["Vera", "Emil"] {
        let who = t.member(name, "viewer").await;
        t.new_view("Alltag", vec![], &who).await;
    }
    let team = id_of(t.post("~/teams", json!({ "name": "Technik" }), &t.owner).await);
    // The defaults of a team and an organization have no route yet; their rows already go along.
    let default = async |id: &str, kind: &str, team: Option<&str>| {
        sqlx::query(
            "INSERT INTO start_views (id, org_id, owner_kind, team_id, name, position, doc, version, updated_at, \
             updated_by) VALUES ($1, $2, $3, $4, 'Vorgabe', 1, '{}', 1, 0, $5)",
        )
        .bind(id)
        .bind(&t.org)
        .bind(kind)
        .bind(team)
        .bind(t.user_id("Emil").await)
        .execute(&t.state.db)
        .await
        .map(|_| ())
    };
    default("vt", "team", Some(&team)).await.unwrap();
    default("vo", "org", None).await.unwrap();
    default("vt2", "team", Some(&team)).await.expect_err("one default per team");
    default("vo2", "org", None).await.expect_err("one default per organization");
    default("vx", "team", None).await.expect_err("a team's default names its team");
    default("vy", "user", None).await.expect_err("a person's view names the person");
    assert_eq!(t.rows().await, 4);

    t.sql("DELETE FROM users WHERE id = $1", &t.user_id("Vera").await).await;
    assert_eq!(t.rows().await, 3);
    // Who saved a default last may go; the default stays.
    t.sql("DELETE FROM users WHERE id = $1", &t.user_id("Emil").await).await;
    assert_eq!(t.rows().await, 2);
    let r = t.delete(&format!("~/teams/{team}"), &t.owner).await;
    assert!(r.status.is_success(), "{}", r.body);
    assert_eq!(t.rows().await, 1);
    let (other, _) = t.foreign_org_with("Fremd").await;
    t.sql("UPDATE start_views SET org_id = $1", &other).await;
    t.sql("DELETE FROM dashboards WHERE org_id = $1", &other).await;
    t.sql("DELETE FROM orgs WHERE id = $1", &other).await;
    assert_eq!(t.rows().await, 0);
}

/// Rows are written straight into the tables: what makes them is tested in its own area.
async fn attention_has_one_kind_per_right(t: TestApp) {
    let now = t.clock.now_ms();
    let hour = 3_600_000;
    let vera = t.member("Vera", "viewer").await;
    let owner_id: String = {
        let r = t.get("/auth/me", &t.owner).await;
        r.body["user"]["id"].as_str().or(r.body["id"].as_str()).unwrap().to_string()
    };
    assert_eq!(t.get("~/start/attention", &vera).await.body, json!({ "rows": [], "more": false }));

    let source = t.datasource("Lagerdatenbank").await;
    sqlx::query("INSERT INTO datasource_health (datasource_id, ok, warnings, tested_at) VALUES ($1, 0, '[]', $2)")
        .bind(&source)
        .bind(now - hour)
        .execute(&t.state.db)
        .await
        .unwrap();
    for (id, name, paused, states) in [
        ("r1", "Fehlerrate", 0_i64, vec![("firing", now - hour), ("no_data", now - 2 * hour), ("firing", now - 3 * hour)]),
        ("r2", "Umsatz", 0, vec![("error", now)]),
        ("r3", "Ruhig", 0, vec![("ok", now), ("pending", now)]),
        ("r4", "Angehalten", 1, vec![("firing", now)]),
    ] {
        sqlx::query(
            "INSERT INTO alert_rules (id, org_id, name, description, datasource_id, query, range_secs, reduce, \
             condition, interval_secs, for_secs, no_data_state, error_state, labels, reminder_secs, paused, version, \
             created_at, updated_at) VALUES ($1, $2, $3, '', $4, '{}', 60, '{}', '{}', 60, 0, 'no_data', 'error', \
             '{\"kunde\":\"Geheim\"}', 0, $5, 1, 0, 0)",
        )
        .bind(id)
        .bind(&t.org)
        .bind(name)
        .bind(&source)
        .bind(paused)
        .execute(&t.state.db)
        .await
        .unwrap();
        for (i, (state, since)) in states.into_iter().enumerate() {
            sqlx::query(
                "INSERT INTO alert_instances (rule_id, fingerprint, org_id, labels, state, state_since) \
                 VALUES ($1, $2, $3, '{\"kunde\":\"Geheim\"}', $4, $5)",
            )
            .bind(id)
            .bind(format!("f{i}"))
            .bind(&t.org)
            .bind(state)
            .bind(since)
            .execute(&t.state.db)
            .await
            .unwrap();
        }
    }
    for (id, starts, ends) in [
        ("s1", now - hour, now + hour),
        ("s2", now - hour, now + 5 * hour),
        ("s3", now + hour / 2, now + hour),
        ("s4", now - 2 * hour, now - hour),
    ] {
        sqlx::query(
            "INSERT INTO alert_silences (id, org_id, matchers, starts_at, ends_at, comment, created_at) \
             VALUES ($1, $2, '[]', $3, $4, 'Wartung Lager', 0)",
        )
        .bind(id)
        .bind(&t.org)
        .bind(starts)
        .bind(ends)
        .execute(&t.state.db)
        .await
        .unwrap();
    }
    let dashboard = t.dashboard("Umsatz", None).await;
    let emil = t.member("Emil", "editor").await;
    let emil_id = t.user_id("Emil").await;
    for (id, owner, suspended, runs) in [
        ("p1", &owner_id, None, vec!["ok", "failed"]),
        ("p2", &owner_id, None, vec!["failed", "ok"]),
        ("p3", &owner_id, Some(now - hour), vec![]),
        ("p4", &emil_id, None, vec!["failed"]),
    ] {
        sqlx::query(
            "INSERT INTO reports (id, org_id, name, description, dashboard_id, variables, schedule, time_zone, formats, \
             language, recipients, owner_id, suspended_at, unsubscribe_key, version, created_at, updated_at) \
             VALUES ($1, $2, $3, '', $4, '{}', '{}', 'UTC', '[]', 'de', '[]', $5, $6, 'k', 1, 0, 0)",
        )
        .bind(id)
        .bind(&t.org)
        .bind(format!("Bericht {id}"))
        .bind(&dashboard)
        .bind(owner)
        .bind(suspended)
        .execute(&t.state.db)
        .await
        .unwrap();
        for (i, status) in (0_i64..).zip(runs) {
            sqlx::query(
                "INSERT INTO report_runs (id, org_id, report_id, trigger_kind, status, not_before, created_at, \
                 finished_at) VALUES ($1, $2, $3, 'schedule', $4, 0, $5, $6)",
            )
            .bind(format!("{id}-{i}"))
            .bind(&t.org)
            .bind(id)
            .bind(status)
            .bind(i)
            .bind(now - hour)
            .execute(&t.state.db)
            .await
            .unwrap();
        }
    }
    sqlx::query(
        "INSERT INTO public_links (id, org_id, dashboard_id, token_hash, created_by, created_at, expires_at, \
         max_window_ms, time_from, time_to, variables) VALUES ('l1', $1, $2, 'h', $3, 0, $4, 1000, 'now-6h', 'now', '{}')",
    )
    .bind(&t.org)
    .bind(&dashboard)
    .bind(&owner_id)
    .bind(now + 24 * hour)
    .execute(&t.state.db)
    .await
    .unwrap();

    let rows = async |query: &str, who: &str| -> Vec<(String, String, String, Value)> {
        let r = t.get(&format!("~/start/attention{query}"), who).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        assert_eq!(r.body["more"], false);
        assert!(!r.body.to_string().contains("Geheim"), "{}", r.body);
        let of = |row: &Value, key: &str| row[key].as_str().unwrap_or_default().to_string();
        let rows = r.body["rows"].as_array().unwrap().iter();
        rows.map(|row| (of(row, "kind"), of(row, "name"), of(row, "reason"), row["at"].clone())).collect()
    };
    let row = |kind: &str, name: &str, reason: &str, at: Value| (kind.into(), name.into(), reason.into(), at);
    let firing = row("rules", "Fehlerrate", "firing", json!(now - 3 * hour));
    let broken = row("rules", "Umsatz", "error", json!(now));
    let silence = row("silences", "Wartung Lager", "ending", json!(now + hour));

    // A viewer: what everybody with the alerts sees, and nothing of the source, reports and links.
    assert_eq!(rows("", &vera).await, [firing.clone(), broken.clone(), silence.clone()]);
    assert_eq!(rows("?kinds=silences,sources", &vera).await, [silence.clone()]);
    // Public sharing is off, so the link is suspended.
    let all = rows("", &t.owner).await;
    assert_eq!(all[..3], [firing, broken, row("sources", "Lagerdatenbank", "unreachable", json!(now - hour))]);
    let mut reports = all[3..5].to_vec();
    reports.sort_by(|a, b| a.1.cmp(&b.1));
    assert_eq!(
        reports,
        [
            row("reports", "Bericht p1", "failed", json!(now - hour)),
            row("reports", "Bericht p3", "suspended", json!(now - hour))
        ]
    );
    assert_eq!(all[5..], [row("shares", "Umsatz", "suspended", Value::Null), silence]);
    // Another person's reports and links are theirs.
    let own = rows("?kinds=reports,shares", &emil).await;
    assert_eq!(own, [row("reports", "Bericht p4", "failed", json!(now - hour))]);

    let r = t.get("~/start/attention?kinds=rules,weather", &vera).await;
    assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, "kinds"));
}
