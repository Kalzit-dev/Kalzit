//! A connection is built anew after a while and after every change. What the source told goes along
//! only when nothing changed (`datasources::kept`).

use std::sync::atomic::Ordering::SeqCst;

use super::*;
use crate::datasources::jira::kept_tests::{Site, site};
use crate::datasources::targets::TargetPolicy;

impl T {
    /// Asks for issues and tells how often the site was asked for the fields and the time zone.
    async fn ask_jira(&self, ds: &str, site: &Site) -> (usize, usize) {
        let query = json!({ "jql": "project = SHOP" });
        let r = self.query(&self.owner, json!([{ "refId": "A", "datasourceId": ds, "query": query }])).await;
        assert!(r.body["results"]["A"]["result"].is_object(), "{}", r.text);
        (site.fields.load(SeqCst), site.myself.load(SeqCst))
    }
}

#[tokio::test]
async fn what_jira_told_goes_along_only_when_nothing_changed() {
    let t = T::new().await;
    let (addr, site) = site().await;
    let settings = json!({ "deployment": "datacenter", "url": format!("http://{addr}"), "cacheEnabled": false });
    let secrets = json!({ "personalAccessToken": "pat-alt-0123" });
    let source = json!({ "name": "Jira", "kind": "jira", "settings": settings, "secrets": secrets });
    let r = t.post("/datasources", source).await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.text);
    let id = r.body["id"].as_str().unwrap().to_string();
    let registry = &t.state.datasources;

    assert_eq!(t.ask_jira(&id, &site).await, (1, 1));
    let first = registry.cached_connection(&id).unwrap();

    // Its time is over: another connection, but nothing is asked again.
    registry.age_connection(&id);
    assert_eq!(t.ask_jira(&id, &site).await, (1, 1));
    let second = registry.cached_connection(&id).unwrap();
    assert!(!Arc::ptr_eq(&first, &second), "a connection never outlives its time");

    // Other target rules.
    t.set("datasources.allowed_targets", json!(["127.0.0.0/8"]));
    assert_eq!(t.ask_jira(&id, &site).await, (2, 2));

    // Another token, also when the connection's time is over in the same moment.
    registry.age_connection(&id);
    let changed = json!({ "secrets": { "personalAccessToken": "pat-neu-4567" } });
    let r = t.send(Method::PATCH, &t.path(&format!("/datasources/{id}")), Some(changed), Some(&t.owner)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.text);
    assert_eq!(t.ask_jira(&id, &site).await, (3, 3));
    assert_eq!(*site.login.lock().unwrap(), "Bearer pat-neu-4567");

    // The same token stored again, as after a new secrets key: no change.
    let version = async || crate::datasources::resolve_in_org(&t.state.db, &t.org, &id).await.unwrap().updated_at;
    let before = version().await;
    let store = async |token: &str| {
        let patch: crate::secrets::SecretPatch =
            [("personalAccessToken".to_string(), Some(zeroize::Zeroizing::new(token.to_string())))].into();
        let mut tx = crate::db::begin(&t.state.db).await.unwrap();
        crate::secrets::apply_patch(&mut tx, registry.keyring(), &id, &patch).await.unwrap();
        crate::db::commit(tx).await.unwrap();
        registry.age_connection(&id);
    };
    store("pat-neu-4567").await;
    assert_eq!(t.ask_jira(&id, &site).await, (3, 3));

    // Another token without a new version of the source: only the token itself tells.
    store("pat-dritt-89").await;
    assert_eq!(version().await, before);
    assert_eq!(t.ask_jira(&id, &site).await, (4, 4));
    assert_eq!(*site.login.lock().unwrap(), "Bearer pat-dritt-89");
    // And from here on it is the known one.
    registry.age_connection(&id);
    assert_eq!(t.ask_jira(&id, &site).await, (4, 4));
    t.finish().await;
}

/// A change another server made may show only by the row's new version, so that has to be enough.
#[test]
fn an_entry_fits_one_version_one_set_of_rules_and_one_profile() {
    let dir = std::env::temp_dir().join("kalzit-none");
    let rules = |allowed: &[String]| TargetPolicy::new(&dir, "sqlite::memory:", &[], allowed);
    let entry = crate::datasources::Cached {
        updated_at: 7,
        policy: Arc::new(rules(&[])),
        proxy: "profile".into(),
        renew_at: std::time::Instant::now(),
        conn: Arc::default(),
        kept: Default::default(),
    };
    assert!(entry.fits(7, &rules(&[]), "profile"));
    assert!(!entry.fits(8, &rules(&[]), "profile"));
    assert!(!entry.fits(7, &rules(&["10.0.0.0/8".into()]), "profile"));
    assert!(!entry.fits(7, &rules(&[]), "another"));
}
