//! The freely designed sign-in page: what its settings refuse, what anyone may read of them, the
//! picture, the own text pages, the methods on the page and the ways back (docs/api/sign-in-page.md).

use base64::Engine;

use super::*;

on_both_databases! {
    the_look_reaches_the_public_answer_and_nothing_else: |_| {};
    values_that_do_not_fit_together_are_refused: |_| {};
    texts_follow_the_language_and_an_announcement_its_window: |_| {};
    the_picture_is_cleaned_stored_served_and_undone: |_| {};
    files_that_are_no_fitting_picture_are_refused: |_| {};
    own_pages_are_public_versioned_and_limited: |_| {};
    methods_keep_their_order_and_never_leave_the_page_without_a_way_in: |_| {};
    two_admins_do_not_overwrite_each_others_ways_in: |_| {};
    a_reset_from_the_command_line_brings_the_standard_page_back: |_| {};
    the_environment_ignores_the_settings_and_keeps_them: |c| c.sign_in_page_default = true;
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// A PNG of this size with a text chunk, whose sums are right.
fn picture(width: u32, height: u32) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |name: &[u8], body: &[u8]| {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(body);
        // CRC-32, bit by bit: the crate the server uses is none of the tests'.
        let sum = [name, body].concat().iter().fold(u32::MAX, |sum, byte| {
            (0..8).fold(sum ^ u32::from(*byte), |s, _| if s & 1 == 1 { s >> 1 ^ 0xedb8_8320 } else { s >> 1 })
        });
        out.extend_from_slice(&(!sum).to_be_bytes());
    };
    let mut head = [width.to_be_bytes(), height.to_be_bytes()].concat();
    head.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(b"IHDR", &head);
    chunk(b"tEXt", b"Comment\0taken at home");
    chunk(b"IDAT", b"pixels");
    chunk(b"IEND", b"");
    out
}

impl TestApp {
    async fn look(&self, lang: &str) -> Value {
        let r = self.send(Method::GET, &format!("/api/branding?lang={lang}"), None, None).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body["signIn"].clone()
    }

    async fn set(&self, key: &str, value: Value) -> Reply {
        let all = self.get("/admin/settings", &self.owner).await;
        let version =
            all.body["items"].as_array().unwrap().iter().find(|s| s["key"] == key).unwrap()["version"].clone();
        self.patch(&format!("/admin/settings/{key}"), json!({ "value": value, "version": version }), &self.owner).await
    }

    async fn provider(&self, id: &str, kind: &str, position: i64) {
        sqlx::query(
            "INSERT INTO sso_providers (id, slug, kind, name, position, enabled, config, create_accounts, \
             trust_provider_mfa, checked_at, version, created_at, updated_at) \
             VALUES ($1, $1, $2, $3, $4, 1, '{}', 1, 0, 1, 1, 0, 0)",
        )
        .bind(id)
        .bind(kind)
        .bind(id.to_uppercase())
        .bind(position)
        .execute(&self.state.db)
        .await
        .unwrap();
    }

    async fn public_methods(&self, query: &str) -> Value {
        self.send(Method::GET, &format!("/api/auth/providers{query}"), None, None).await.body
    }
}

fn reason(r: &Reply) -> &str {
    r.body["error"]["reason"].as_str().unwrap_or("")
}

async fn the_look_reaches_the_public_answer_and_nothing_else(t: TestApp) {
    let standard = t.look("de").await;
    assert_eq!(
        (&standard["layout"], &standard["formSide"], &standard["scheme"], &standard["logoPosition"]),
        (&json!("split"), &json!("left"), &json!("visitor"), &json!("form"))
    );
    for absent in ["picture", "accent", "banner"] {
        assert_eq!(standard[absent], Value::Null, "{absent}");
    }
    assert_eq!(standard["links"], json!([]));

    for (key, value) in [
        ("signin.layout", json!("full")),
        ("signin.form_side", json!("center")),
        ("signin.scheme", json!("dark")),
        ("signin.accent", json!("#e0a14a")),
        ("signin.logo_size", json!("large")),
        ("signin.logo_position", json!("corner")),
        ("signin.picture_dim", json!(45)),
        ("signin.picture_focus", json!({ "x": 70, "y": 35 })),
        (
            "signin.links",
            json!({
                "imprint": { "target": "https://nordheim.example/impressum" },
                "privacy": { "target": "/seite/datenschutz" },
                "support": { "target": "mailto:daten@nordheim.example", "shown": false },
                "own": [{ "label": { "de": "Regeln", "en": "Rules" }, "target": "/seite/regeln" }],
            }),
        ),
    ] {
        let r = t.set(key, value).await;
        assert_eq!(r.status, StatusCode::OK, "{key}: {}", r.body);
    }
    let look = t.look("en").await;
    assert_eq!(
        (&look["layout"], &look["formSide"], &look["scheme"], &look["accent"], &look["logoSize"]),
        (&json!("full"), &json!("center"), &json!("dark"), &json!("#e0a14a"), &json!("large"))
    );
    // Links to pages that do not exist and links not shown stay out.
    assert_eq!(
        look["links"],
        json!([{ "kind": "imprint", "label": "", "target": "https://nordheim.example/impressum" }])
    );
    assert!(!look.to_string().contains("daten@nordheim.example"), "{look}");

    // Only a server admin changes any of it.
    let erika = t.member("Erika", "admin").await;
    let r = t.patch("/admin/settings/signin.layout", json!({ "value": "none", "version": 1 }), &erika).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
}

async fn values_that_do_not_fit_together_are_refused(t: TestApp) {
    let r = t.set("signin.form_side", json!("center")).await;
    assert_eq!((r.code(), r.field(), reason(&r)), ("validation", "value", "sign_in_page.split_centered"));
    // Together with a layout that has a middle it is fine, and the layout cannot be taken back alone.
    let both = json!({ "changes": [
        { "key": "signin.form_side", "value": "center", "version": 0 },
        { "key": "signin.layout", "value": "none", "version": 0 },
    ] });
    let r = t.post("/admin/settings/batch", both, &t.owner).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(reason(&t.set("signin.layout", json!("split")).await), "sign_in_page.split_centered");
    let back = json!({ "changes": [{ "key": "signin.layout", "reset": true, "version": 1 }] });
    let r = t.post("/admin/settings/batch", back, &t.owner).await;
    assert_eq!((r.field(), reason(&r)), ("changes", "sign_in_page.split_centered"), "{}", r.body);

    // A colour readable on dark only needs the page to stay dark.
    let r = t.set("signin.accent", json!("#f4e27a")).await;
    assert_eq!(reason(&r), "sign_in_page.accent_contrast", "{}", r.body);
    assert_eq!(r.body["error"]["params"]["surface"], json!("light"));
    assert_eq!(t.set("signin.scheme", json!("dark")).await.status, StatusCode::OK);
    assert_eq!(t.set("signin.accent", json!("#f4e27a")).await.status, StatusCode::OK);
    assert_eq!(reason(&t.set("signin.scheme", json!("visitor")).await), "sign_in_page.accent_contrast");
    // Written past the check all the same (two changes at once): the page falls back, readable.
    sqlx::query("UPDATE server_settings SET value = '\"visitor\"' WHERE key = 'signin.scheme'")
        .execute(&t.state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE server_settings SET value = '\"split\"' WHERE key = 'signin.layout'")
        .execute(&t.state.db)
        .await
        .unwrap();
    let look = t.look("de").await;
    assert_eq!((&look["accent"], &look["layout"]), (&Value::Null, &json!("none")), "{look}");

    for (key, value) in [
        ("signin.links", json!({ "imprint": { "target": "javascript:alert(1)" } })),
        ("signin.links", json!({ "imprint": { "target": "//evil.example" } })),
        ("signin.picture_dim", json!(81)),
        ("signin.logo_size", json!("huge")),
        ("signin.banner", json!({ "text": { "de": "Wartung" }, "kind": "note" })),
        ("signin.methods", json!([])),
    ] {
        let r = t.set(key, value.clone()).await;
        assert!(r.status == StatusCode::UNPROCESSABLE_ENTITY || r.status == StatusCode::CONFLICT, "{key} {value}");
    }
}

async fn texts_follow_the_language_and_an_announcement_its_window(t: TestApp) {
    // One text for every language, as before.
    assert_eq!(t.set("signin.notice", json!("Neu hier?")).await.status, StatusCode::OK);
    assert_eq!(t.look("en").await["notice"], json!("Neu hier?"));
    // A field per language, with the old one written along by the settings page.
    let texts = json!({ "notice": { "de": "Neu hier?", "en": "New here?" }, "welcome": { "en": "Hello" } });
    assert_eq!(t.set("signin.texts", texts).await.status, StatusCode::OK);
    let (de, en) = (t.look("de").await, t.look("en").await);
    assert_eq!((&de["notice"], &en["notice"]), (&json!("Neu hier?"), &json!("New here?")));
    assert_eq!(de["welcome"], json!("Hello"), "the other language, when the page's has none");
    // Neither which language is missing nor the other text is public.
    assert!(!de.to_string().contains("New here?"), "{de}");
    // Changed on its own, by a release that knows only this one.
    assert_eq!(t.set("signin.notice", json!("Neuer Text")).await.status, StatusCode::OK);
    assert_eq!(t.look("en").await["notice"], json!("Neuer Text"));

    let now = t.clock.now_ms();
    let banner = |from: i64, until: i64| json!({ "text": { "de": "**Wartung** am Samstag" }, "kind": "warning", "from": from, "until": until });
    let r = t.set("signin.banner", banner(now, now + 91 * DAY_MS)).await;
    assert_eq!((r.field(), reason(&r)), ("value", "sign_in_page.banner_end"), "{}", r.body);
    assert_eq!(t.set("signin.banner", banner(now + 60_000, now + 120_000)).await.status, StatusCode::OK);
    assert_eq!(t.look("de").await["banner"], Value::Null, "not before its start");
    t.clock.advance_ms(60_000);
    assert_eq!(
        t.look("en").await["banner"],
        json!({ "text": "**Wartung** am Samstag", "kind": "warning" }),
        "without its times"
    );
    t.clock.advance_ms(60_000);
    assert_eq!(t.look("de").await["banner"], Value::Null, "not after its end");
}

async fn the_picture_is_cleaned_stored_served_and_undone(t: TestApp) {
    let path = "/admin/branding/sign-in-picture";
    let fetch = |query: &str, etag: Option<String>| {
        let uri = format!("/api/branding/sign-in-picture{query}");
        let mut req = Request::builder().uri(uri).header(header::HOST, "kalzit.test");
        if let Some(tag) = etag {
            req = req.header(header::IF_NONE_MATCH, tag);
        }
        t.app.clone().oneshot(req.body(Body::empty()).unwrap())
    };
    assert_eq!(fetch("", None).await.unwrap().status(), StatusCode::NOT_FOUND);
    let body = json!({ "data": b64(&picture(1600, 900)), "fileName": "C:\\Fotos\\hafen.png" });
    let saved = t.put(path, body, &t.owner).await;
    assert_eq!(saved.status, StatusCode::OK, "{}", saved.body);
    let current = &saved.body["current"];
    assert_eq!((&current["width"], &current["fileName"]), (&json!(1600), &json!("hafen.png")));
    assert_eq!((&current["updatedBy"], &saved.body["previous"]), (&json!("Jörg Müller"), &Value::Null));
    let sha = current["sha256"].as_str().unwrap().to_string();

    let look = t.look("de").await;
    assert_eq!(
        look["picture"],
        json!({ "contentType": "image/png", "sha256": sha, "x": 50, "y": 50, "dim": 30 }),
        "neither the file's name nor who uploaded it"
    );
    for _ in 0..2 {
        let res = fetch(&format!("?v={}", &sha[..16]), None).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let head = |name: header::HeaderName| res.headers()[name].to_str().unwrap().to_string();
        assert_eq!(head(header::CONTENT_TYPE), "image/png");
        assert_eq!(head(header::X_CONTENT_TYPE_OPTIONS), "nosniff");
        assert!(head(header::CONTENT_SECURITY_POLICY).contains("sandbox"));
        assert!(head(header::CACHE_CONTROL).contains("immutable"));
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        assert!(!bytes.windows(4).any(|w| w == b"home"), "the comment is gone");
        assert!(bytes.windows(6).any(|w| w == b"pixels"));
    }
    let res = fetch("", Some(format!("\"{sha}\""))).await.unwrap();
    assert_eq!(res.status(), StatusCode::NOT_MODIFIED);
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-cache", "only the address with the hash is kept for good");
    assert_eq!(res.into_body().collect().await.unwrap().to_bytes().len(), 0);

    // Replace, undo, remove, undo.
    let next = t.put(path, json!({ "data": b64(&picture(2000, 1000)) }), &t.owner).await;
    assert_eq!((&next.body["current"]["width"], &next.body["previous"]["width"]), (&json!(2000), &json!(1600)));
    let back = t.post(&format!("{path}/restore"), json!({}), &t.owner).await;
    assert_eq!((&back.body["current"]["width"], &back.body["previous"]["width"]), (&json!(1600), &json!(2000)));
    let gone = t.delete(path, &t.owner).await;
    assert_eq!((&gone.body["current"], &gone.body["previous"]["width"]), (&Value::Null, &json!(1600)));
    assert_eq!(t.look("de").await["picture"], Value::Null);
    let back = t.post(&format!("{path}/restore"), json!({}), &t.owner).await;
    assert_eq!(back.body["current"]["width"], json!(1600));
    // Without a picture area nobody loads it, so the page does not name it.
    assert_eq!(t.set("signin.layout", json!("none")).await.status, StatusCode::OK);
    assert_eq!(t.look("de").await["picture"], Value::Null);
    let actions = t.actions().await;
    for action in ["updated", "removed", "restored"] {
        assert!(actions.contains(&format!("branding.sign_in_picture_{action}")), "{actions:?}");
    }
    // The account goes, the picture stays.
    sqlx::query("UPDATE sign_in_pictures SET updated_by = NULL").execute(&t.state.db).await.unwrap();
    assert_eq!(t.get(path, &t.owner).await.body["current"]["updatedBy"], Value::Null);
}

async fn files_that_are_no_fitting_picture_are_refused(t: TestApp) {
    let path = "/admin/branding/sign-in-picture";
    let mut damaged = picture(100, 100);
    damaged.truncate(60);
    let large = [picture(100, 100), vec![0; 2 * 1024 * 1024]].concat();
    for (bytes, expected) in [
        (b"<svg xmlns=\"http://www.w3.org/2000/svg\"><script/></svg>".to_vec(), "sign_in_page.picture_type"),
        (b"GIF89a".to_vec(), "sign_in_page.picture_type"),
        (damaged, "sign_in_page.picture_damaged"),
        (picture(4097, 100), "sign_in_page.picture_pixels"),
        (large, "sign_in_page.picture_bytes"),
    ] {
        let r = t.put(path, json!({ "data": b64(&bytes), "fileName": "bild.png" }), &t.owner).await;
        assert_eq!((r.code(), r.field(), reason(&r)), ("validation", "data", expected), "{}", r.body);
    }
    let r = t.put(path, json!({ "data": "kein base64!" }), &t.owner).await;
    assert_eq!((r.code(), r.field()), ("validation", "data"));
    let r = t.put(path, json!({ "data": "A".repeat(3 * 1024 * 1024) }), &t.owner).await;
    assert_eq!(r.status, StatusCode::PAYLOAD_TOO_LARGE, "{}", r.body);
    assert_eq!(t.get(path, &t.owner).await.body, json!({ "current": null, "previous": null }));
}

async fn own_pages_are_public_versioned_and_limited(t: TestApp) {
    let page = |title: &str, version: i64| {
        json!({ "title": { "de": title, "en": "" }, "text": { "de": "# Angaben\n\n<b>Nordheim</b>", "en": "" },
                "version": version })
    };
    let made = t.put("/admin/pages/impressum", page("Impressum", 0), &t.owner).await;
    assert_eq!((made.status, &made.body["version"]), (StatusCode::OK, &json!(1)), "{}", made.body);
    let read = t.send(Method::GET, "/api/pages/impressum?lang=en", None, None).await;
    // As it was written: the UI makes elements of it, never HTML.
    assert_eq!(read.body, json!({ "slug": "impressum", "title": "Impressum", "text": "# Angaben\n\n<b>Nordheim</b>" }));
    assert_eq!(t.send(Method::GET, "/api/pages/unbekannt", None, None).await.status, StatusCode::NOT_FOUND);
    let stale = t.put("/admin/pages/impressum", page("Anders", 0), &t.owner).await;
    assert_eq!((stale.status, stale.code()), (StatusCode::CONFLICT, "version_conflict"), "{}", stale.body);
    assert_eq!(t.put("/admin/pages/impressum", page("Anders", 1), &t.owner).await.body["version"], json!(2));
    let r = t.put("/admin/pages/Im%20Pressum", page("X", 0), &t.owner).await;
    assert_eq!((r.field(), reason(&r)), ("slug", "sign_in_page.slug_invalid"), "{}", r.body);
    let r = t.put("/admin/pages/leer", page("", 0), &t.owner).await;
    assert_eq!((r.code(), r.field()), ("validation", "title"), "{}", r.body);

    // The footer names a page only while it exists.
    let links = json!({ "imprint": { "target": "/seite/impressum" } });
    assert_eq!(t.set("signin.links", links).await.status, StatusCode::OK);
    assert_eq!(t.look("de").await["links"][0]["target"], json!("/seite/impressum"));
    for slug in ["a", "b", "c", "d"] {
        assert_eq!(t.put(&format!("/admin/pages/{slug}"), page(slug, 0), &t.owner).await.status, StatusCode::OK);
    }
    let r = t.put("/admin/pages/e", page("e", 0), &t.owner).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "sign_in_page.page_limit"), "{}", r.body);
    assert_eq!(t.get("/admin/pages", &t.owner).await.body["items"].as_array().unwrap().len(), 5);
    assert_eq!(t.delete("/admin/pages/impressum", &t.owner).await.status, StatusCode::NO_CONTENT);
    assert_eq!(t.look("de").await["links"], json!([]));
    let viewer = t.member("Ben", "viewer").await;
    assert_eq!(t.get("/admin/pages", &viewer).await.status, StatusCode::FORBIDDEN);
}

fn kinds(answer: &Value) -> Vec<String> {
    let list = answer["methods"].as_array().unwrap();
    list.iter().map(|m| m["slug"].as_str().or(m["kind"].as_str()).unwrap().to_string()).collect()
}

async fn methods_keep_their_order_and_never_leave_the_page_without_a_way_in(t: TestApp) {
    let path = "/admin/sign-in/methods";
    let hide = |ids: &[&str], form: &str, version: &Value| {
        let methods: Vec<Value> = ["saml", "oidc", "passkey", "password"]
            .iter()
            .map(|id| json!({ "id": id, "shown": !ids.contains(id) }))
            .collect();
        json!({ "methods": methods, "passwordForm": form, "version": version })
    };
    // The only way in cannot leave the page.
    let r = t.put(path, json!({ "methods": [], "passwordForm": "hidden", "version": 0 }), &t.owner).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "sign_in_page.last_method"), "{}", r.body);
    let hidden = json!({ "localPassword": "on", "passwordForm": "hidden" });
    let r = t.put("/admin/sign-in/local", hidden.clone(), &t.owner).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "sign_in_page.last_method"), "{}", r.body);

    t.provider("oidc", "oidc", 0).await;
    t.provider("saml", "saml", 1).await;
    let before = t.public_methods("").await;
    assert_eq!((&before["arranged"], before["providers"][0]["slug"].as_str()), (&json!(false), Some("oidc")));
    let r = t.put(path, hide(&["oidc"], "hidden", &json!(0)), &t.owner).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    // Undone: no choice again, and the providers back in the order they had.
    let mut undo = hide(&[], "collapsed", &r.body["version"]);
    undo["methods"] = json!([{ "id": "oidc" }, { "id": "saml" }, { "id": "passkey" }, { "id": "password" }]);
    undo["arranged"] = json!(false);
    let r = t.put(path, undo, &t.owner).await;
    assert_eq!((r.status, &r.body["arranged"]), (StatusCode::OK, &json!(false)), "{}", r.body);
    assert_eq!(t.public_methods("").await["providers"], before["providers"]);
    let r = t.put(path, hide(&["oidc"], "hidden", &r.body["version"]), &t.owner).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let version = r.body["version"].clone();
    let page = t.public_methods("").await;
    assert_eq!((&page["arranged"], kinds(&page)[0].as_str()), (&json!(true), "saml"), "{page}");
    assert!(!page.to_string().contains("oidc"), "a method not shown is not in the public list: {page}");
    assert!(kinds(&t.public_methods("?way=oidc").await).contains(&"oidc".to_string()), "but its address works");
    // The providers' own list has the same order, for the settings and a release before this one.
    let order: Vec<(String,)> =
        sqlx::query_as("SELECT id FROM sso_providers ORDER BY position").fetch_all(&t.state.db).await.unwrap();
    assert_eq!((order[0].0.as_str(), order[1].0.as_str()), ("saml", "oidc"));

    // The last shown provider while the form is hidden; a passkey alone is no way in for everyone.
    let r = t.put(path, hide(&["oidc", "saml"], "hidden", &version), &t.owner).await;
    assert_eq!((r.status, reason(&r)), (StatusCode::CONFLICT, "sign_in_page.last_method"), "{}", r.body);
    let r = t.put(path, hide(&[], "expanded", &json!(0)), &t.owner).await;
    assert_eq!(r.code(), "version_conflict", "{}", r.body);
    // Paused later on: the page shows what is left instead of nothing.
    sqlx::query("UPDATE sso_providers SET enabled = 0 WHERE id = 'saml'").execute(&t.state.db).await.unwrap();
    assert!(kinds(&t.public_methods("").await).contains(&"oidc".to_string()));
    sqlx::query("UPDATE sso_providers SET enabled = 1 WHERE id = 'saml'").execute(&t.state.db).await.unwrap();

    // Ordered in the sign-in settings: the page follows.
    let r = t.put("/admin/sign-in/order", json!({ "ids": ["oidc", "saml"] }), &t.owner).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let list = t.get(path, &t.owner).await.body;
    assert_eq!((&list["methods"][0]["id"], &list["methods"][0]["shown"]), (&json!("oidc"), &json!(false)));
    // The passkey stands in the list as what the page can do at this address.
    let passkey = list["methods"].as_array().unwrap().iter().find(|m| m["kind"] == "passkey").unwrap();
    assert_eq!(passkey["enabled"], t.public_methods("").await["passkeySignIn"], "{list}");
    let ben = t.member("Ben", "admin").await;
    assert_eq!(t.get(path, &ben).await.status, StatusCode::FORBIDDEN);
    assert!(t.actions().await.contains(&"sso.methods_changed".to_string()));
}

/// Two admins, one on the sign-in page's methods and one on the local sign-in: whoever saves from
/// what the other has changed since is refused, whichever of the two settings it was.
async fn two_admins_do_not_overwrite_each_others_ways_in(t: TestApp) {
    let (methods, local) = ("/admin/sign-in/methods", "/admin/sign-in/local");
    let form = |form: &str, version: &Value| json!({ "methods": [], "passwordForm": form, "version": version });
    let of_local =
        |form: &str, version: &Value| json!({ "localPassword": "on", "passwordForm": form, "version": version });
    let seen = t.get(methods, &t.owner).await.body["version"].clone();
    assert_eq!(t.get(local, &t.owner).await.body["version"], seen);

    // Only the form is written, the methods stay: the second of the two is refused all the same.
    let first = t.put(methods, form("expanded", &seen), &t.owner).await;
    assert_eq!(first.status, StatusCode::OK, "{}", first.body);
    let second = t.put(methods, form("collapsed", &seen), &t.owner).await;
    assert_eq!((second.status, second.code()), (StatusCode::CONFLICT, "version_conflict"), "{}", second.body);
    assert_eq!(second.body["current"]["passwordForm"], "expanded");
    let other = t.put(local, of_local("collapsed", &seen), &t.owner).await;
    assert_eq!((other.status, other.code()), (StatusCode::CONFLICT, "version_conflict"), "{}", other.body);
    assert_eq!(other.body["current"]["passwordForm"], "expanded");

    // And the other way round: changed in the local sign-in, refused in the methods.
    let seen = first.body["version"].clone();
    let saved = t.put(local, of_local("collapsed", &seen), &t.owner).await;
    assert_eq!(saved.status, StatusCode::OK, "{}", saved.body);
    let late = t.put(methods, form("expanded", &seen), &t.owner).await;
    assert_eq!((late.status, late.code()), (StatusCode::CONFLICT, "version_conflict"), "{}", late.body);
    // A script that names no version works as before.
    let script = json!({ "localPassword": "on", "passwordForm": "expanded" });
    assert_eq!(t.put(local, script, &t.owner).await.status, StatusCode::OK);
}

async fn a_reset_from_the_command_line_brings_the_standard_page_back(t: TestApp) {
    t.provider("oidc", "oidc", 0).await;
    assert_eq!(t.set("signin.layout", json!("full")).await.status, StatusCode::OK);
    assert_eq!(t.set("signin.accent", json!("teal")).await.status, StatusCode::OK);
    let body = json!({ "data": b64(&picture(1600, 900)) });
    assert_eq!(t.put("/admin/branding/sign-in-picture", body, &t.owner).await.status, StatusCode::OK);
    let only = json!({ "methods": [{ "id": "oidc" }], "passwordForm": "hidden", "version": 0 });
    assert_eq!(t.put("/admin/sign-in/methods", only, &t.owner).await.status, StatusCode::OK);

    let done = kalzit::sign_in_page::reset::reset(&t.state.db, t.clock.now_ms()).await.unwrap();
    assert_eq!(done, (4, true));
    let look = t.look("de").await;
    assert_eq!((&look["layout"], &look["accent"], &look["picture"]), (&json!("split"), &Value::Null, &Value::Null));
    let page = t.public_methods("").await;
    assert_eq!((&page["arranged"], &page["passwordForm"]), (&json!(false), &json!("collapsed")));
    let pictures = t.get("/admin/branding/sign-in-picture", &t.owner).await.body;
    assert_eq!((&pictures["current"], &pictures["previous"]["width"]), (&Value::Null, &json!(1600)));
    // A page opened before the reset cannot write over it.
    let r = t.patch("/admin/settings/signin.layout", json!({ "value": "none", "version": 1 }), &t.owner).await;
    assert_eq!(r.code(), "version_conflict", "{}", r.body);
    let done = kalzit::sign_in_page::reset::reset(&t.state.db, t.clock.now_ms()).await.unwrap();
    assert_eq!(done, (0, false));
    assert!(t.actions().await.contains(&"signin_page.reset".to_string()));
}

async fn the_environment_ignores_the_settings_and_keeps_them(t: TestApp) {
    assert_eq!(t.set("signin.layout", json!("none")).await.status, StatusCode::OK);
    assert_eq!(t.set("signin.notice", json!("Neu hier?")).await.status, StatusCode::OK);
    let look = t.look("de").await;
    assert_eq!((&look["layout"], &look["notice"]), (&json!("split"), &json!("")), "{look}");
    let kept = t.get("/admin/settings", &t.owner).await.body;
    let layout = kept["items"].as_array().unwrap().iter().find(|s| s["key"] == "signin.layout").unwrap();
    assert_eq!(layout["value"], json!("none"));
    assert_eq!(t.get("/admin/sign-in/methods", &t.owner).await.body["ignored"], json!(true));
    kalzit::sign_in_page::record_ignored(&t.state).await;
    assert!(t.actions().await.contains(&"signin_page.ignored".to_string()));
}
