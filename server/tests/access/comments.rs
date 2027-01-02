//! Comments (docs/api/comments.md): who reads, writes, changes and deletes them, whom a text may
//! mention, and what is left when a person, a panel or a right goes.

use super::*;

const ENABLED: &str = "collaboration.comments_enabled";

fn model(panels: &[(&str, &str)]) -> Value {
    let panels: Vec<Value> = panels
        .iter()
        .enumerate()
        .map(|(i, (id, title))| {
            json!({ "id": id, "type": "text", "title": title, "grid": { "x": 0, "y": i * 4, "w": 12, "h": 4 },
                    "targets": [], "transformations": [], "options": {}, "fieldConfig": {} })
        })
        .collect();
    json!({ "schemaVersion": 1, "title": "Leitstand", "timeRange": { "from": "now-6h", "to": "now" }, "panels": panels })
}

struct World {
    t: TestApp,
    org: String,
    owner: Session,
    /// The dashboard, in the organization's open part.
    dash: String,
}

impl World {
    async fn new(url: Option<String>) -> World {
        let t = test_app(url).await;
        let (owner, org) = t.setup().await;
        t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
        let body = json!({ "model": model(&[("p1", "Durchsatz"), ("p2", "Störungen")]) });
        let r = t.post(&format!("/api/orgs/{org}/dashboards"), body, &owner).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        let dash = r.body["id"].as_str().unwrap().to_string();
        World { t, org, owner, dash }
    }

    async fn member(&self, name: &str, role: &str) -> Session {
        self.t.member(&self.owner, &self.org, name, &format!("{}@example.de", name.to_lowercase()), role).await
    }

    fn at(&self, rest: &str) -> String {
        format!("/api/orgs/{}/dashboards/{}{rest}", self.org, self.dash)
    }

    async fn say(&self, body: Value, who: &Session) -> Reply {
        self.t.post(&self.at("/comments"), body, who).await
    }

    /// A new thread; its id.
    async fn thread(&self, text: &str, who: &Session) -> String {
        let r = self.say(json!({ "text": text }), who).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        r.body["thread"]["id"].as_str().unwrap().to_string()
    }

    async fn list(&self, query: &str, who: &Session) -> Value {
        let r = self.t.get(&self.at(&format!("/comments{query}")), who).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body
    }

    /// Whom `who` may mention, by name.
    async fn offered(&self, q: &str, who: &Session) -> (Vec<String>, Vec<String>) {
        let r = self.t.get(&self.at(&format!("/mentionable?q={q}")), who).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        assert!(!r.body.to_string().contains("example.de"), "no address: {}", r.body);
        let names = |list: &str| {
            r.body[list].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap().to_string()).collect()
        };
        (names("people"), names("teams"))
    }
}

fn reason(r: &Reply) -> (StatusCode, &str) {
    (r.status, r.body["error"]["reason"].as_str().unwrap_or(""))
}

async fn a_conversation_on(url: Option<String>) {
    let w = World::new(url).await;
    let (ada, eda) = (w.member("Ada", "viewer").await, w.member("Eda", "editor").await);
    let body =
        json!({ "text": " Der Einbruch war die Wartung. ", "panelId": "p1", "timeRange": { "from": 10, "to": 20 } });
    let r = w.say(body, &ada).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let thread = r.body["thread"].clone();
    let id = thread["id"].as_str().unwrap().to_string();
    assert_eq!((&thread["panelTitle"], &thread["timeRange"]), (&json!("Durchsatz"), &json!({ "from": 10, "to": 20 })));
    assert_eq!(thread["comments"][0]["text"], "Der Einbruch war die Wartung.");
    assert_eq!(r.body["counts"], json!({ "open": 1, "resolved": 0, "panels": { "p1": 1 } }));
    let r = w.say(json!({ "text": "Danke", "threadId": id }), &eda).await;
    let reply = r.body["thread"]["comments"][1]["id"].as_str().unwrap().to_string();
    w.thread("Zum Ganzen", &w.owner).await;

    let seen = w.list("", &ada).await;
    assert_eq!(seen["items"].as_array().unwrap().len(), 2);
    assert_eq!(
        (&seen["mayWrite"], &seen["readOnly"], &seen["mayModerate"]),
        (&json!(true), &Value::Null, &json!(false))
    );
    let comments = &seen["items"][1]["comments"];
    assert_eq!((&comments[0]["own"], &comments[1]["own"]), (&json!(true), &json!(false)));
    assert_eq!(comments[1]["author"]["name"], "Eda");
    assert_eq!(w.list("?panelId=p1", &ada).await["items"].as_array().unwrap().len(), 1);
    let first = w.list("?limit=1", &ada).await;
    let next = w.list(&format!("?limit=1&cursor={}", first["nextCursor"].as_str().unwrap()), &ada).await;
    assert_eq!((&next["items"][0]["id"], &next["nextCursor"]), (&json!(id), &Value::Null));

    // Changing: only one's own, whatever the role.
    let (own, other) = (w.at(&format!("/comments/{id}")), w.at(&format!("/comments/{reply}")));
    let r = w.t.patch(&own, json!({ "text": "Geplante Wartung." }), &ada).await;
    assert_eq!((r.status, &r.body["thread"]["comments"][0]["text"]), (StatusCode::OK, &json!("Geplante Wartung.")));
    assert!(r.body["thread"]["comments"][0]["editedAt"].is_i64());
    for (path, who) in [(&own, &w.owner), (&other, &ada)] {
        let r = w.t.patch(path, json!({ "text": "x" }), who).await;
        assert_eq!(reason(&r), (StatusCode::FORBIDDEN, "comments.not_yours"));
    }
    assert_eq!(reason(&w.t.delete(&other, &ada).await), (StatusCode::FORBIDDEN, "comments.not_yours"));

    // Done and open again: whoever may comment.
    let r = w.t.post(&format!("{own}/resolve"), json!({}), &eda).await;
    assert_eq!((r.status, &r.body["thread"]["resolvedBy"]["name"]), (StatusCode::OK, &json!("Eda")), "{}", r.body);
    assert_eq!(r.body["counts"], json!({ "open": 1, "resolved": 1, "panels": {} }));
    let r = w.say(json!({ "text": "Noch etwas", "threadId": id }), &ada).await;
    assert_eq!(reason(&r), (StatusCode::CONFLICT, "comments.resolved"));
    assert_eq!(w.list("?state=resolved", &ada).await["items"][0]["id"], json!(id));
    assert_eq!(w.t.post(&format!("{other}/resolve"), json!({}), &eda).await.status, StatusCode::NOT_FOUND, "a reply");
    assert_eq!(w.t.post(&format!("{own}/reopen"), json!({}), &ada).await.status, StatusCode::OK);

    // An answered comment leaves a line without its text; the last answer takes it along.
    let r = w.t.delete(&own, &eda).await;
    let gone = &r.body["thread"]["comments"][0];
    assert_eq!((&gone["text"], &gone["deletedBy"]["name"]), (&json!(""), &json!("Eda")), "{}", r.body);
    assert_eq!(w.t.patch(&own, json!({ "text": "x" }), &ada).await.status, StatusCode::NOT_FOUND);
    let r = w.t.delete(&other, &eda).await;
    assert_eq!((r.status, &r.body["thread"]), (StatusCode::OK, &Value::Null));
    assert_eq!(w.list("?state=all", &ada).await["items"].as_array().unwrap().len(), 1);

    // Recorded without a word of it.
    let actions = w.t.audit_actions().await;
    let count = |action: &str| actions.iter().filter(|a| *a == action).count();
    let counted = ["created", "updated", "deleted", "resolved", "reopened"].map(|a| count(&format!("comment.{a}")));
    assert_eq!(counted, [3, 1, 2, 1, 1]);
    let texts: Vec<(String,)> = sqlx::query_as("SELECT summary FROM audit_events WHERE action LIKE 'comment.%'")
        .fetch_all(&w.t.state.db)
        .await
        .unwrap();
    assert!(texts.iter().all(|(s,)| !s.contains("Wartung") && !s.contains("Danke")), "{texts:?}");
    w.t.finish().await;
}

#[tokio::test]
async fn a_conversation() {
    a_conversation_on(None).await;
}

#[tokio::test]
async fn a_conversation_on_postgres() {
    let Some(base) = common::postgres_url("comments") else { return };
    let schema = common::postgres_schema(&base).await;
    a_conversation_on(Some(schema.url.clone())).await;
    schema.drop_now().await;
}

#[tokio::test]
async fn writing_needs_the_permission_and_what_the_organization_asks_for() {
    let w = World::new(None).await;
    let (ada, eda) = (w.member("Ada", "viewer").await, w.member("Eda", "editor").await);
    let id = w.thread("Von Ada", &ada).await;
    let roles = format!("/api/orgs/{}/roles", w.org);
    let role = async |name: &str, permissions: Value| {
        let body = json!({ "name": name, "permissions": permissions });
        w.t.post(&roles, body, &w.owner).await.body["id"].as_str().unwrap().to_string()
    };
    let reads = role("Liest", json!(["dashboards:read"])).await;
    let talks = role("Redet", json!(["dashboards:read", "comments:write"])).await;
    let (ria, tom) = (w.member("Ria", &reads).await, w.member("Tom", &talks).await);
    let refused = async |who: &Session| {
        let r = w.say(json!({ "text": "x" }), who).await;
        assert!(matches!(r.status, StatusCode::CREATED | StatusCode::FORBIDDEN), "{}", r.body);
        r.status == StatusCode::FORBIDDEN
    };
    // A custom role without the permission reads and does not write, nor look for people.
    assert!(refused(&ria).await);
    let seen = w.list("", &ria).await;
    assert_eq!((&seen["mayWrite"], &seen["readOnly"]), (&json!(false), &json!("permission")));
    assert_eq!(w.t.get(&w.at("/mentionable"), &ria).await.status, StatusCode::FORBIDDEN);
    assert!(!refused(&tom).await);

    // "From: edit" goes for everyone who may not edit this dashboard, also with a custom role
    // that holds the permission.
    let settings = format!("/api/orgs/{}/settings", w.org);
    w.t.set(&settings, "collaboration.comments_from", json!("edit"), &w.owner).await;
    for who in [&ada, &tom] {
        let r = w.say(json!({ "text": "x" }), who).await;
        assert_eq!(reason(&r), (StatusCode::FORBIDDEN, "comments.editors_only"));
    }
    assert_eq!(w.list("", &ada).await["readOnly"], "organization");
    assert!(!refused(&eda).await);
    // Their own comment they may still take back.
    assert_eq!(w.t.delete(&w.at(&format!("/comments/{id}")), &ada).await.status, StatusCode::OK);

    // Off for the organization, then on the server: nothing is shown, nothing is lost.
    w.t.set(&settings, "collaboration.org_comments_enabled", json!(false), &w.owner).await;
    assert_eq!(reason(&w.t.get(&w.at("/comments"), &w.owner).await), (StatusCode::CONFLICT, "comments.off"));
    w.t.set(&settings, "collaboration.org_comments_enabled", json!(true), &w.owner).await;
    assert_eq!(w.list("", &w.owner).await["counts"]["open"], 2);
    w.t.set("/api/admin/settings", ENABLED, json!(false), &w.owner).await;
    assert_eq!(reason(&w.say(json!({ "text": "x" }), &w.owner).await), (StatusCode::CONFLICT, "comments.off"));
    w.t.finish().await;
}

#[tokio::test]
async fn a_mention_never_gives_a_dashboard_away() {
    let w = World::new(None).await;
    let (ada, bob) = (w.member("Ada", "viewer").await, w.member("Bob", "viewer").await);
    let eve = w.t.user(&w.owner, "Eve", "eve@example.de").await;
    let team = async |name: &str, members: &[&Session]| {
        let r = w.t.post(&format!("/api/orgs/{}/teams", w.org), json!({ "name": name }), &w.owner).await;
        let id = r.body["id"].as_str().unwrap().to_string();
        for m in members {
            let path = format!("/api/orgs/{}/teams/{id}/members/{}", w.org, m.user_id);
            let r = w.t.put(&path, json!({ "role": "member" }), &w.owner).await;
            assert!(r.status.is_success(), "{}", r.body);
        }
        id
    };
    let (north, south) = (team("Nord", &[&ada, &bob]).await, team("Süd", &[&bob]).await);
    let (people, teams) = w.offered("", &ada).await;
    assert_eq!(people.len(), 2, "Bob and the owner, not oneself, nobody from outside: {people:?}");
    assert_eq!(teams, ["Nord", "Süd"]);

    // The dashboard moves into a restricted folder that only Ada is let into.
    let folders = format!("/api/orgs/{}/folders", w.org);
    let r = w.t.post(&folders, json!({ "name": "Geheim", "restricted": true }), &w.owner).await;
    let folder = r.body["id"].as_str().unwrap_or_else(|| panic!("{}", r.body)).to_string();
    let grant = json!({ "subjectType": "user", "subjectId": ada.user_id, "resourceType": "folder", "resourceId": folder,
                        "level": "view" });
    let r = w.t.post(&format!("/api/orgs/{}/grants", w.org), grant, &w.owner).await;
    assert!(r.status.is_success(), "{}", r.body);
    let sql = "UPDATE dashboards SET folder_id = $1 WHERE id = $2";
    sqlx::query(sql).bind(&folder).bind(&w.dash).execute(&w.t.state.db).await.unwrap();

    // The owner reached into the restricted folder above, which is recorded.
    let reached = async || w.t.audit_actions().await.iter().filter(|a| a.contains("admin_access")).count();
    let before = reached().await;
    assert_eq!(w.t.get(&w.at("/comments"), &bob).await.status, StatusCode::NOT_FOUND);
    assert_eq!(w.t.get(&w.at("/mentionable"), &bob).await.status, StatusCode::NOT_FOUND);
    let (people, teams) = w.offered("", &ada).await;
    assert_eq!((people.len(), teams), (1, vec!["Nord".to_string()]), "only the owner, and the team Ada is in");
    // Someone who may not read it and someone who does not exist look the same.
    let nobody = "0193a000-0000-7000-8000-000000000001";
    let mut answers = Vec::new();
    for token in [
        format!("user:{}", bob.user_id),
        format!("user:{}", eve.user_id),
        format!("user:{nobody}"),
        format!("team:{south}"),
    ] {
        let r = w.say(json!({ "text": format!("@[{token}] schau") }), &ada).await;
        assert_eq!(reason(&r), (StatusCode::UNPROCESSABLE_ENTITY, "comments.mention_unknown"));
        answers.push(r.body["error"].to_string());
    }
    answers.dedup();
    assert_eq!(answers.len(), 1, "{answers:?}");
    let text = format!("@[user:{}] und @[team:{north}], @Bob bleibt Text", w.owner.user_id);
    let r = w.say(json!({ "text": text }), &ada).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let mentions = r.body["thread"]["comments"][0]["mentions"].as_array().unwrap();
    assert_eq!(mentions.len(), 2);
    // Looking for people was no reading of the dashboard by them.
    assert_eq!(reached().await, before);

    // Many who may not read it stand before the one who may, and so do their teams.
    let run = async |sql: &'static str, values: &[&str]| {
        let mut query = sqlx::query(sql);
        for value in values {
            query = query.bind(value.to_string());
        }
        query.execute(&w.t.state.db).await.unwrap();
    };
    let team = async |name: &str, member: &str| {
        let id = format!("t-{name}");
        let sql = "INSERT INTO teams (id, org_id, name, name_key, created_at) VALUES ($1, $2, $3, $4, 0)";
        run(sql, &[&id, &w.org, name, &name.to_lowercase()]).await;
        let sql = "INSERT INTO team_members (team_id, user_id, role, created_at) VALUES ($1, $2, 'member', 0)";
        run(sql, &[&id, member]).await;
    };
    for n in 0..60 {
        let id = format!("u-{n}");
        let sql = "INSERT INTO users (id, email, name, created_at) VALUES ($1, $2, $3, 0)";
        run(sql, &[&id, &format!("{id}@example.de"), &format!("Mia {n:02}")]).await;
        w.t.join(&w.org, &id, "viewer").await;
        team(&format!("Mitte {n:02}"), &id).await;
    }
    let last = w.member("Miz", "admin").await;
    team("Mitte Zuletzt", &last.user_id).await;
    assert_eq!(w.offered("mi", &ada).await, (vec!["Miz".to_string()], vec!["Mitte Zuletzt".to_string()]));
    w.t.finish().await;
}

#[tokio::test]
async fn what_is_left_when_a_person_or_a_panel_goes() {
    let w = World::new(None).await;
    let ada = w.member("Ada", "viewer").await;
    let bob = w.member("Bob", "viewer").await;
    let text = format!("Frag @[user:{}]", ada.user_id);
    let r = w.say(json!({ "text": text, "panelId": "p2" }), &bob).await;
    let id = r.body["thread"]["id"].as_str().unwrap().to_string();
    w.say(json!({ "text": "Ich weiß es nicht", "threadId": id }), &ada).await;

    // Renamed, then removed: the last title stays with the thread; back again, it is the panel's.
    let save = async |panels: &[(&str, &str)]| {
        let version = w.t.get(&w.at(""), &w.owner).await.body["version"].clone();
        let r = w.t.put(&w.at(""), json!({ "model": model(panels), "version": version }), &w.owner).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    };
    save(&[("p1", "Durchsatz"), ("p2", "Störungen je Anlage")]).await;
    save(&[("p1", "Durchsatz")]).await;
    assert_eq!(w.list("", &bob).await["items"][0]["panelTitle"], "Störungen je Anlage");
    // Nothing of it is in the dashboard itself.
    assert!(!w.t.get(&w.at(""), &w.owner).await.body.to_string().contains("Ich weiß"));

    // The person is deleted: no name is left anywhere.
    sqlx::query("DELETE FROM users WHERE id = $1").bind(&ada.user_id).execute(&w.t.state.db).await.unwrap();
    let thread = w.list("", &bob).await["items"][0].clone();
    assert_eq!((&thread["comments"][1]["author"], &thread["comments"][0]["mentions"]), (&Value::Null, &json!([])));
    assert!(!thread.to_string().contains("Ada"), "{thread}");

    // In the trash it is there only for those who may restore it, and nobody writes; purged,
    // nothing is left.
    let r = w.t.delete(&w.at(""), &w.owner).await;
    assert!(r.status.is_success(), "{}", r.body);
    assert_eq!(w.say(json!({ "text": "x" }), &w.owner).await.status, StatusCode::CONFLICT);
    assert_eq!(w.list("", &w.owner).await["readOnly"], "trash");
    for path in ["/comments".to_string(), format!("/comments/{id}"), "/mentionable".to_string()] {
        assert_eq!(w.t.get(&w.at(&path), &bob).await.status, StatusCode::NOT_FOUND, "{path}");
    }
    assert_eq!(w.say(json!({ "text": "x" }), &bob).await.status, StatusCode::NOT_FOUND);
    let r = w.t.delete(&w.at("/purge"), &w.owner).await;
    assert!(r.status.is_success(), "{}", r.body);
    for table in ["comments", "comment_mentions"] {
        let sql = sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"));
        let left: i64 = sqlx::query_scalar(sql).fetch_one(&w.t.state.db).await.unwrap();
        assert_eq!(left, 0, "{table}");
    }
    w.t.finish().await;
}

#[tokio::test]
async fn texts_and_rates_are_limited() {
    let w = World::new(None).await;
    let r = w.say(json!({ "text": "a".repeat(4001) }), &w.owner).await;
    assert_eq!(reason(&r), (StatusCode::UNPROCESSABLE_ENTITY, "comments.too_long"));
    for body in [
        json!({ "text": "  " }),
        json!({ "text": "x", "panelId": "p9" }),
        json!({ "text": "x", "timeRange": { "from": 2, "to": 1 } }),
    ] {
        assert_eq!(w.say(body.clone(), &w.owner).await.status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    }
    assert_eq!(w.say(json!({ "text": "x", "threadId": "nichts" }), &w.owner).await.status, StatusCode::NOT_FOUND);
    // The refused thread counted; 29 more are written, then the minute is over.
    for i in 0..29 {
        w.thread(&format!("{i}"), &w.owner).await;
    }
    let r = w.say(json!({ "text": "x" }), &w.owner).await;
    assert_eq!(reason(&r), (StatusCode::TOO_MANY_REQUESTS, "comments.too_many"));
    for _ in 0..60 {
        assert_eq!(w.t.get(&w.at("/mentionable"), &w.owner).await.status, StatusCode::OK);
    }
    let r = w.t.get(&w.at("/mentionable"), &w.owner).await;
    assert_eq!(reason(&r), (StatusCode::TOO_MANY_REQUESTS, "comments.too_many_searches"));
    w.t.finish().await;
}

/// A custom role as 0.9.1 stored it: everything an admin had then, so without `comments:write`.
#[tokio::test]
async fn a_role_from_before_comments_manages_members_and_adds_no_comments() {
    let w = World::new(None).await;
    let sql = "INSERT INTO roles (id, org_id, name, name_key, description, created_at) \
               VALUES ('r-old', $1, 'Leitung', 'leitung', '', 0)";
    sqlx::query(sql).bind(&w.org).execute(&w.t.state.db).await.unwrap();
    for p in kalzit::authz::BuiltinRole::Admin.permissions() {
        if p.as_str() != "comments:write" {
            let sql = "INSERT INTO role_permissions (role_id, permission) VALUES ('r-old', $1)";
            sqlx::query(sql).bind(p.as_str()).execute(&w.t.state.db).await.unwrap();
        }
    }
    let (lea, vic) = (w.member("Lea", "r-old").await, w.member("Vic", "viewer").await);
    let members = format!("/api/orgs/{}/members", w.org);
    let list = w.t.get(&members, &lea).await;
    let row = list.body["items"].as_array().unwrap().iter().find(|m| m["userId"] == vic.user_id.as_str()).unwrap();
    assert_eq!((&row["canChange"], &row["canRemove"]), (&json!(true), &json!(true)), "{row}");
    let told = kalzit::mail::org_admins(&w.t.state.db, &w.org).await.unwrap();
    assert!(told.iter().any(|(id, _)| *id == lea.user_id), "still an admin: {told:?}");

    // Giving and taking roles works; adding the permission to a role does not.
    let vic_path = format!("{members}/{}", vic.user_id);
    for role in ["editor", "viewer"] {
        let r = w.t.patch(&vic_path, json!({ "role": role }), &lea).await;
        assert_eq!(r.status, StatusCode::OK, "{role}: {}", r.body);
    }
    let roles = format!("/api/orgs/{}/roles", w.org);
    let both = json!(["dashboards:read", "comments:write"]);
    let refused = |r: Reply| {
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
        assert!(r.body.to_string().contains("comments:write"), "{}", r.body);
    };
    refused(w.t.post(&roles, json!({ "name": "Redet", "permissions": both }), &lea).await);
    let made = w.t.post(&roles, json!({ "name": "Liest", "permissions": ["dashboards:read"] }), &lea).await;
    assert_eq!(made.status, StatusCode::CREATED, "{}", made.body);
    let made = format!("{roles}/{}", made.body["id"].as_str().unwrap());
    refused(w.t.patch(&made, json!({ "permissions": both }), &lea).await);
    // A role that has it keeps it when someone without it changes the rest.
    assert_eq!(w.t.patch(&made, json!({ "permissions": both }), &w.owner).await.status, StatusCode::OK);
    let more = json!({ "permissions": ["dashboards:read", "folders:read", "comments:write"] });
    let r = w.t.patch(&made, more, &lea).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    w.t.finish().await;
}

#[tokio::test]
async fn a_new_organization_starts_with_the_servers_default() {
    let w = World::new(None).await;
    let from = async |org: &str| {
        let all = w.t.get(&format!("/api/orgs/{org}/settings"), &w.owner).await;
        let items = all.body["items"].as_array().unwrap_or_else(|| panic!("{}", all.body)).clone();
        items.into_iter().find(|s| s["key"] == "collaboration.comments_from").unwrap()["value"].clone()
    };
    let new = async |name: &str| {
        let body = json!({ "name": name, "ownerUserId": w.owner.user_id });
        let r = w.t.post("/api/admin/orgs", body, &w.owner).await;
        assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
        r.body["id"].as_str().unwrap().to_string()
    };
    let before = new("Vorher").await;
    w.t.set("/api/admin/settings", "collaboration.comments_from_default", json!("edit"), &w.owner).await;
    let after = new("Nachher").await;
    assert_eq!((from(&before).await, from(&after).await), (json!("view"), json!("edit")));
    assert_eq!(from(&w.org).await, "view", "those there keep theirs");
    // It is a start, not a limit.
    w.t.set(&format!("/api/orgs/{after}/settings"), "collaboration.comments_from", json!("view"), &w.owner).await;
    assert_eq!(from(&after).await, "view");
    w.t.finish().await;
}

#[tokio::test]
async fn resetting_who_may_comment_leads_back_to_the_servers_default() {
    let w = World::new(None).await;
    let key = "collaboration.comments_from";
    let path = format!("/api/orgs/{}/settings", w.org);
    let read = async || {
        let all = w.t.get(&path, &w.owner).await;
        let items = all.body["items"].as_array().unwrap_or_else(|| panic!("{}", all.body)).clone();
        items.into_iter().find(|s| s["key"] == key).unwrap()
    };
    let reset = async || {
        let version = read().await["version"].clone();
        let body = json!({ "changes": [{ "key": key, "version": version, "reset": true }] });
        let r = w.t.post(&format!("{path}/batch"), body, &w.owner).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body["items"][0].clone()
    };
    w.t.set("/api/admin/settings", "collaboration.comments_from_default", json!("edit"), &w.owner).await;
    // The organization was there before: it keeps its own, and sees where a reset leads.
    let before = read().await;
    assert_eq!((&before["value"], &before["default"]), (&json!("view"), &json!("edit")));
    assert_eq!(reset().await["value"], "edit");
    assert_eq!(read().await["value"], "edit");
    w.t.set("/api/admin/settings", "collaboration.comments_from_default", json!("view"), &w.owner).await;
    assert_eq!(read().await["value"], "edit", "a later default changes no organization");
    assert_eq!(reset().await["value"], "view");
    assert_eq!(read().await["value"], "view");
    w.t.finish().await;
}

#[tokio::test]
async fn a_person_searches_for_people_one_at_a_time() {
    let w = World::new(None).await;
    let ada = w.member("Ada", "viewer").await;
    let path = w.at("/mentionable");
    let running = w.t.state.comments.searching.enter(&ada.user_id, 1, std::time::Duration::ZERO).await.unwrap();
    // The next one waits for it and then gives up; somebody else is not held up.
    let (waited, other) = tokio::join!(w.t.get(&path, &ada), w.t.get(&path, &w.owner));
    assert_eq!(reason(&waited), (StatusCode::TOO_MANY_REQUESTS, "comments.too_many_searches"));
    assert_eq!(other.status, StatusCode::OK, "{}", other.body);
    // The one before it ends: the next goes on, and leaves the place free again.
    let (next, ()) = tokio::join!(w.t.get(&path, &ada), async {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        drop(running);
    });
    assert_eq!(next.status, StatusCode::OK, "{}", next.body);
    assert_eq!(w.t.get(&path, &ada).await.status, StatusCode::OK);
    w.t.finish().await;
}
