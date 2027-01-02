//! Profile pictures and tasks (docs/api/profiles.md): who sees them, uploads, removals.

use image::{ExtendedColorType, ImageEncoder, Rgb, RgbImage};

use super::*;

const ENABLED: &str = "collaboration.pictures_enabled";

fn png(color: [u8; 3], side: u32) -> Vec<u8> {
    let mut out = Vec::new();
    let picture = RgbImage::from_pixel(side, side, Rgb(color));
    image::codecs::png::PngEncoder::new(&mut out).write_image(&picture, side, side, ExtendedColorType::Rgb8).unwrap();
    out
}

struct Answer {
    status: StatusCode,
    headers: HeaderMap,
    bytes: Vec<u8>,
}

impl Answer {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.bytes).unwrap_or(Value::Null)
    }

    fn reason(&self) -> String {
        self.json()["error"]["reason"].as_str().unwrap_or_default().to_string()
    }

    fn header(&self, name: &str) -> &str {
        self.headers.get(name).map_or("", |v| v.to_str().unwrap())
    }
}

impl TestApp {
    async fn raw(&self, method: Method, path: &str, body: Vec<u8>, headers: &[(&str, &str)], who: &Session) -> Answer {
        let mut req = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "kalzit.test")
            .header(header::COOKIE, &who.cookie);
        for (name, value) in headers {
            req = req.header(*name, *value);
        }
        let res = self.app.clone().oneshot(req.body(Body::from(body)).unwrap()).await.unwrap();
        let (status, headers) = (res.status(), res.headers().clone());
        self.clock.advance_ms(1);
        Answer { status, headers, bytes: res.into_body().collect().await.unwrap().to_bytes().to_vec() }
    }

    async fn upload(&self, file: Vec<u8>, who: &Session) -> Answer {
        self.raw(Method::PUT, "/api/me/picture", file, &[], who).await
    }

    async fn picture(&self, of: &Session, who: &Session) -> StatusCode {
        self.raw(Method::GET, &format!("/api/users/{}/picture", of.user_id), vec![], &[], who).await.status
    }

    /// What `who` reads about `of`: the task and whether a picture shows; `None` for nothing.
    async fn about(&self, of: &Session, who: &Session) -> Option<(String, bool)> {
        let r = self.get(&format!("/api/people?ids={}", of.user_id), who).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        let one = r.body["items"].as_array().unwrap().first()?.clone();
        Some((one["job"].as_str().unwrap().to_string(), !one["picture"].is_null()))
    }
}

async fn only_people_of_a_shared_organization_see_a_picture_on(t: TestApp) {
    let (owner, org) = t.setup().await;
    let ada = t.member(&owner, &org, "Ada", "ada@example.de", "viewer").await;
    let bob = t.member(&owner, &org, "Bob", "bob@example.de", "viewer").await;
    let eve = t.user(&owner, "Eve", "eve@example.de").await;
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    assert_eq!(t.upload(png([200, 0, 0], 80), &ada).await.status, StatusCode::OK);
    let r = t.patch("/api/me", json!({ "job": " Leitung Instandhaltung " }), &ada).await;
    assert_eq!((r.status, &r.body["job"]), (StatusCode::OK, &json!("Leitung Instandhaltung")), "{}", r.body);
    assert_eq!(r.body["name"], "Ada");

    let task = "Leitung Instandhaltung".to_string();
    for who in [&ada, &bob, &owner] {
        assert_eq!(t.picture(&ada, who).await, StatusCode::OK);
        assert_eq!(t.about(&ada, who).await, Some((task.clone(), true)));
    }
    // Someone of no shared organization reads the same as about a person who does not exist.
    let unknown = t.raw(Method::GET, &format!("/api/users/{}/picture", uuid()), vec![], &[], &eve).await;
    let hidden = t.raw(Method::GET, &format!("/api/users/{}/picture", ada.user_id), vec![], &[], &eve).await;
    assert_eq!(
        (hidden.status, hidden.json()["error"]["message"].clone()),
        (StatusCode::NOT_FOUND, unknown.json()["error"]["message"].clone())
    );
    assert_eq!(t.about(&ada, &eve).await, None);
    assert_eq!(
        t.send(Method::GET, &format!("/api/users/{}/picture", ada.user_id), None, None).await.status,
        StatusCode::UNAUTHORIZED
    );

    // An organization in the trash is none that is shared.
    let r = t.post("/api/admin/orgs", json!({ "name": "Zweite", "ownerUserId": eve.user_id }), &owner).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let second = r.body["id"].as_str().unwrap().to_string();
    t.join(&second, &ada.user_id, "viewer").await;
    assert_eq!(t.picture(&ada, &eve).await, StatusCode::OK);
    sqlx::query("UPDATE orgs SET deleted_at = 1 WHERE id = $1").bind(&second).execute(&t.state.db).await.unwrap();
    assert_eq!(t.picture(&ada, &eve).await, StatusCode::NOT_FOUND);
    assert_eq!(t.about(&ada, &eve).await, None);
    sqlx::query("UPDATE orgs SET deleted_at = NULL WHERE id = $1").bind(&second).execute(&t.state.db).await.unwrap();

    // Each organization may turn pictures off for its members; the task stays. It says what is on,
    // so the UI asks for nothing that is off.
    let r = t.get(&format!("/api/orgs/{org}"), &bob).await;
    assert_eq!(r.body["together"], json!({ "pictures": true, "presence": false, "comments": false }), "{}", r.body);
    t.set(&format!("/api/orgs/{org}/settings"), "collaboration.org_pictures_enabled", json!(false), &owner).await;
    let r = t.get(&format!("/api/orgs/{org}"), &bob).await;
    assert_eq!(r.body["together"]["pictures"], json!(false), "{}", r.body);
    assert_eq!(t.picture(&ada, &bob).await, StatusCode::NOT_FOUND);
    assert_eq!(t.about(&ada, &bob).await, Some((task.clone(), false)));
    for who in [&ada, &owner, &eve] {
        assert_eq!(t.picture(&ada, who).await, StatusCode::OK, "through another organization, or as server admin");
    }

    // Out of the organization, out of sight.
    let r = t.delete(&format!("/api/orgs/{second}/members/{}", ada.user_id), &eve).await;
    assert_eq!(r.status, StatusCode::NO_CONTENT, "{}", r.body);
    assert_eq!(t.picture(&ada, &eve).await, StatusCode::NOT_FOUND);

    // The server's switch hides every picture and keeps them.
    t.set("/api/admin/settings", ENABLED, json!(false), &owner).await;
    for who in [&ada, &owner] {
        assert_eq!(t.picture(&ada, who).await, StatusCode::NOT_FOUND);
    }
    let r = t.upload(png([0, 0, 0], 80), &ada).await;
    assert_eq!((r.status, r.reason().as_str()), (StatusCode::CONFLICT, "pictures.off"));
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    assert_eq!(t.picture(&ada, &ada).await, StatusCode::OK);

    // The person goes, and everything of theirs with them.
    sqlx::query("DELETE FROM users WHERE id = $1").bind(&ada.user_id).execute(&t.state.db).await.unwrap();
    for table in ["profile_pictures", "profile_details"] {
        let sql = sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"));
        let left: i64 = sqlx::query_scalar(sql).fetch_one(&t.state.db).await.unwrap();
        assert_eq!(left, 0, "{table}");
    }
    t.finish().await;
}

#[tokio::test]
async fn only_people_of_a_shared_organization_see_a_picture() {
    only_people_of_a_shared_organization_see_a_picture_on(test_app(None).await).await;
}

#[tokio::test]
async fn only_people_of_a_shared_organization_see_a_picture_on_postgres() {
    let Some(base) = common::postgres_url("profile pictures") else { return };
    let schema = common::postgres_schema(&base).await;
    only_people_of_a_shared_organization_see_a_picture_on(test_app(Some(schema.url.clone())).await).await;
    schema.drop_now().await;
}

#[tokio::test]
async fn administrators_remove_a_picture_and_the_person_reads_when() {
    let t = test_app(None).await;
    let (owner, org) = t.setup().await;
    let ada = t.member(&owner, &org, "Ada", "ada@example.de", "viewer").await;
    let admin = t.member(&owner, &org, "Alex", "alex@example.de", "admin").await;
    let editor = t.member(&owner, &org, "Bob", "bob@example.de", "editor").await;
    let eve = t.user(&owner, "Eve", "eve@example.de").await;
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    let member = format!("/api/orgs/{org}/members/{}/picture", ada.user_id);
    let server = format!("/api/admin/users/{}/picture", ada.user_id);
    assert_eq!(t.upload(png([1, 2, 3], 80), &ada).await.status, StatusCode::OK);
    for (path, who) in [(&member, &ada), (&member, &editor), (&server, &admin), (&server, &ada)] {
        assert_eq!(t.delete(path, who).await.status, StatusCode::FORBIDDEN, "{path}");
    }
    assert_eq!(t.delete(&member, &eve).await.status, StatusCode::NOT_FOUND);
    // Nobody of this organization.
    let other = format!("/api/orgs/{org}/members/{}/picture", eve.user_id);
    assert_eq!(t.delete(&other, &admin).await.status, StatusCode::NOT_FOUND);
    assert_eq!(t.picture(&ada, &ada).await, StatusCode::OK);

    assert_eq!(t.delete(&member, &admin).await.status, StatusCode::NO_CONTENT);
    let own = t.get("/api/me/picture", &ada).await.body;
    assert!(own["picture"].is_null() && own["removedAt"].is_i64(), "{own}");
    // A second time there is nothing to remove and nothing to record.
    assert_eq!(t.delete(&member, &admin).await.status, StatusCode::NO_CONTENT);

    let own = t.upload(png([1, 2, 3], 80), &ada).await.json();
    assert!(own["picture"].is_string() && own["removedAt"].is_null() && own["origin"] == "own", "{own}");
    assert_eq!(t.delete(&server, &owner).await.status, StatusCode::NO_CONTENT);
    t.upload(png([1, 2, 3], 80), &ada).await;
    let own = t.delete("/api/me/picture", &ada).await.body;
    assert!(own["picture"].is_null() && own["removedAt"].is_null(), "{own}");

    let actions = t.audit_actions().await;
    let count = |action: &str| actions.iter().filter(|a| *a == action).count();
    assert_eq!(count("user.picture_uploaded"), 3);
    assert_eq!(count("user.picture_removed_by_admin"), 2);
    assert_eq!(count("user.picture_removed"), 1);
    let in_org: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM audit_events WHERE org_id = $1 AND action LIKE 'user.picture%'")
            .bind(&org)
            .fetch_one(&t.state.db)
            .await
            .unwrap();
    assert_eq!(in_org, 1);
    t.finish().await;
}

/// An organization whose sign-in rules refuse the session shows nobody, as in its own routes.
#[tokio::test]
async fn an_organization_that_refuses_the_session_shows_nobody() {
    let t = test_app(None).await;
    let (owner, org) = t.setup().await;
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    let ada = t.member(&owner, &org, "Ada", "ada@example.de", "viewer").await;
    let bob = t.member(&owner, &org, "Bob", "bob@example.de", "viewer").await;
    t.upload(png([200, 0, 0], 200), &bob).await;
    let people = format!("/api/people?ids={},{}", ada.user_id, bob.user_id);
    let named = async || t.get(&people, &ada).await.body["items"].as_array().unwrap().len();
    assert_eq!((named().await, t.picture(&bob, &ada).await), (2, StatusCode::OK));
    for (key, value) in [("security.two_factor_required", "everyone"), ("signin.local_password", "off")] {
        sqlx::query("INSERT INTO org_settings (org_id, key, value, version, updated_at) VALUES ($1, $2, $3, 1, 0)")
            .bind(&org)
            .bind(key)
            .bind(json!(value).to_string())
            .execute(&t.state.db)
            .await
            .unwrap();
        kalzit::settings::cache(&t.state).invalidate(Some(&org));
        assert_eq!(t.get(&format!("/api/orgs/{org}"), &ada).await.status, StatusCode::FORBIDDEN, "{key}");
        assert_eq!((named().await, t.picture(&bob, &ada).await), (1, StatusCode::NOT_FOUND), "{key}: only oneself");
        sqlx::query("DELETE FROM org_settings WHERE key = $1").bind(key).execute(&t.state.db).await.unwrap();
        kalzit::settings::cache(&t.state).invalidate(Some(&org));
    }
    assert_eq!((named().await, t.picture(&bob, &ada).await), (2, StatusCode::OK));
    t.finish().await;
}

#[tokio::test]
async fn a_picture_is_served_small_and_harmless() {
    let t = test_app(None).await;
    let (owner, _) = t.setup().await;
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    let own = t.upload(png([200, 0, 0], 700), &owner).await.json();
    let version = own["picture"].as_str().unwrap().to_string();
    let path = format!("/api/users/{}/picture", owner.user_id);
    for size in [64, 128, 256] {
        let r = t.raw(Method::GET, &format!("{path}?size={size}&v={version}"), vec![], &[], &owner).await;
        let picture = image::load_from_memory_with_format(&r.bytes, image::ImageFormat::Jpeg).unwrap();
        assert_eq!((picture.width(), picture.height()), (size, size));
        for (name, value) in [
            ("content-type", "image/jpeg"),
            ("x-content-type-options", "nosniff"),
            ("content-security-policy", "default-src 'none'; sandbox"),
            ("cross-origin-resource-policy", "same-origin"),
            ("cache-control", "private, no-cache"),
            ("vary", "Cookie"),
        ] {
            assert_eq!(r.header(name), value, "{name}");
        }
        let etag = r.header("etag").to_string();
        let again =
            t.raw(Method::GET, &format!("{path}?size={size}"), vec![], &[("if-none-match", &etag)], &owner).await;
        assert_eq!((again.status, again.bytes.len()), (StatusCode::NOT_MODIFIED, 0));
        assert_eq!(again.header("cache-control"), "private, no-cache");
    }
    assert_eq!(
        t.raw(Method::GET, &format!("{path}?size=4096"), vec![], &[], &owner).await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    // Another picture has another address.
    let next = t.upload(png([0, 0, 200], 700), &owner).await.json();
    assert_ne!(next["picture"], json!(version));
    t.finish().await;
}

#[tokio::test]
async fn uploads_are_checked_and_counted() {
    let t = test_app(None).await;
    let (owner, _) = t.setup().await;
    t.set("/api/admin/settings", ENABLED, json!(true), &owner).await;
    t.set("/api/admin/settings", "collaboration.picture_max_bytes", json!(100 * 1024), &owner).await;
    // What the request says about the file does not count.
    let svg = b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec();
    let r = t.raw(Method::PUT, "/api/me/picture", svg, &[("content-type", "image/png")], &owner).await;
    assert_eq!((r.status, r.reason().as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "pictures.format"));
    let r = t.raw(Method::PUT, "/api/me/picture", png([9, 9, 9], 80), &[("content-type", "text/html")], &owner).await;
    assert_eq!(r.status, StatusCode::OK);
    let r = t.upload(png([9, 9, 9], 40), &owner).await;
    assert_eq!(r.reason(), "pictures.dimensions");
    let r = t.raw(Method::PUT, "/api/me/picture?x=0&y=0&size=81", png([9, 9, 9], 80), &[], &owner).await;
    assert_eq!(r.json()["error"]["field"], "size");
    // Too large, whether the request says so before or not; the first is not even counted.
    for announced in [Some("102401"), None] {
        let headers: Vec<_> = announced.map(|n| ("content-length", n)).into_iter().collect();
        let r = t.raw(Method::PUT, "/api/me/picture", vec![0; 102_401], &headers, &owner).await;
        assert_eq!((r.status, r.reason().as_str()), (StatusCode::PAYLOAD_TOO_LARGE, "pictures.too_large"));
    }
    // Five are counted, the refused ones too.
    assert_eq!(t.get("/api/me/picture", &owner).await.body["uploadsLeft"], 5);
    for left in (0..5).rev() {
        let r = t.upload(png([9, 9, 9], 80), &owner).await;
        assert_eq!((r.status, &r.json()["uploadsLeft"]), (StatusCode::OK, &json!(left)));
    }
    let r = t.upload(png([9, 9, 9], 80), &owner).await;
    assert_eq!((r.status, r.reason().as_str()), (StatusCode::TOO_MANY_REQUESTS, "pictures.too_many"));
    t.clock.advance_ms(3_600_000);
    assert_eq!(t.get("/api/me/picture", &owner).await.body["uploadsLeft"], 10);
    assert_eq!(t.upload(png([9, 9, 9], 80), &owner).await.status, StatusCode::OK);

    for (body, field) in [
        (json!({ "job": "x".repeat(81) }), "job"),
        (json!({ "job": "eins\nzwei" }), "job"),
        (json!({ "name": " " }), "name"),
        (json!({}), ""),
    ] {
        let r = t.patch("/api/me", body, &owner).await;
        assert_eq!((r.status, r.field()), (StatusCode::UNPROCESSABLE_ENTITY, field), "{}", r.body);
    }
    let r = t.patch("/api/me", json!({ "job": "" }), &owner).await;
    assert_eq!(r.body["job"], "");
    let many =
        vec!["x"; 1].into_iter().map(String::from).chain((0..100).map(|i| i.to_string())).collect::<Vec<_>>().join(",");
    assert_eq!(t.get(&format!("/api/people?ids={many}"), &owner).await.field(), "ids");
    t.finish().await;
}
