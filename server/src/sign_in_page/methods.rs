//! The sign-in methods on the page (`signin.methods`): their order, the label of each button and
//! whether it stands there. That is all this decides. A method not shown stays set up and works for
//! everyone who knows its address; it is turned off in the sign-in settings (`sso`), never here.
//!
//! LDAP directories have no button: people type their directory password into the password form.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::Localized;
use crate::sso::LocalPolicy;
use crate::sso::store::ProviderRow;

pub const PASSKEY: &str = "passkey";
pub const PASSWORD: &str = "password";
const MAX_LABEL_CHARS: usize = 60;
/// More than any server has providers.
const MAX_METHODS: usize = 200;

/// One entry of the setting, which is empty until someone arranges the methods.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Method {
    /// `passkey`, `password` or a provider's id.
    pub id: String,
    /// The button's text; empty for "Mit {Name} anmelden".
    pub label: Localized,
    /// Always true for the password form, which has a setting of its own (`signin.password_form`).
    pub shown: bool,
}

impl Default for Method {
    fn default() -> Self {
        Self { id: String::new(), label: Localized::default(), shown: true }
    }
}

impl Method {
    pub fn named(id: &str) -> Self {
        Self { id: id.to_string(), ..Self::default() }
    }
}

pub fn read(value: &Value) -> Result<Vec<Method>, String> {
    serde_json::from_value(value.clone()).map_err(|e| e.to_string())
}

/// The rule of the setting.
pub fn check_value(key: &str, value: &Value) -> Result<(), String> {
    let methods = read(value).map_err(|e| format!("{key}: {e}"))?;
    if methods.len() > MAX_METHODS {
        return Err(format!("{key} takes at most {MAX_METHODS} methods"));
    }
    for (i, method) in methods.iter().enumerate() {
        if method.id.is_empty() || method.id.len() > 64 || methods[..i].iter().any(|m| m.id == method.id) {
            return Err(format!("{key} names every method once"));
        }
        method.label.check(&format!("{key}.label"), MAX_LABEL_CHARS, false)?;
    }
    Ok(())
}

/// Whether people sign in through a button of this provider.
pub fn has_button(provider: &ProviderRow) -> bool {
    matches!(provider.kind.as_str(), "oidc" | "saml")
}

/// Every method there is, in the stored order: what the setting does not know yet (a new provider)
/// comes after the other providers, and what is gone is left out.
pub fn arrange(stored: &[Method], providers: &[ProviderRow]) -> Vec<Method> {
    let known = |id: &str| id == PASSKEY || id == PASSWORD || providers.iter().any(|p| p.id == id && has_button(p));
    let mut out: Vec<Method> = stored.iter().filter(|m| known(&m.id)).cloned().collect();
    for provider in providers.iter().filter(|p| has_button(p)) {
        if !out.iter().any(|m| m.id == provider.id) {
            let after = out.iter().rposition(|m| m.id != PASSKEY && m.id != PASSWORD).map_or(0, |i| i + 1);
            out.insert(after, Method::named(&provider.id));
        }
    }
    for id in [PASSKEY, PASSWORD] {
        if !out.iter().any(|m| m.id == id) {
            out.push(Method::named(id));
        }
    }
    for method in out.iter_mut().filter(|m| m.id == PASSWORD) {
        method.shown = true;
    }
    out
}

/// Whether everyone who may sign in finds a way on the page: a provider's button, or the password
/// form where it lets someone in. A passkey alone is none, since not everyone has one.
pub fn way_in(methods: &[Method], providers: &[ProviderRow], policy: &LocalPolicy) -> bool {
    let enabled = |p: &&ProviderRow| p.enabled != 0;
    let button =
        providers.iter().filter(enabled).any(|p| has_button(p) && methods.iter().any(|m| m.id == p.id && m.shown));
    let form = policy.password_form != "hidden"
        && (policy.local_on || providers.iter().filter(enabled).any(|p| p.kind == "ldap"));
    button || form
}

/// The new order of `stored` after the providers alone were ordered (`PUT /admin/sign-in/order`):
/// they change places among themselves.
pub fn reordered(stored: &[Method], providers: &[ProviderRow], ids: &[String]) -> Vec<Method> {
    let arranged = arrange(stored, providers);
    let mut next = ids.iter().filter_map(|id| arranged.iter().find(|m| m.id == *id));
    arranged
        .iter()
        .map(|m| if m.id == PASSKEY || m.id == PASSWORD { m } else { next.next().unwrap_or(m) })
        .cloned()
        .collect()
}

/// What anyone may read: the methods on the page and how it shows the password form.
pub struct PublicMethods {
    /// Enabled providers, in order.
    pub providers: Vec<Value>,
    /// Every method in order, with the label where one was written.
    pub methods: Vec<Value>,
    pub password_form: String,
    pub passkey: bool,
}

/// The public list. `way` is the address of one method that is not shown (`/anmelden?weg=...`): a
/// provider's slug, `passkey` or `password`; it stands with the others in this one answer.
pub fn public(
    stored: &[Method],
    providers: &[ProviderRow],
    policy: &LocalPolicy,
    passkey_usable: bool,
    way: Option<&str>,
    pick: impl Fn(&Localized) -> String,
) -> PublicMethods {
    let mut methods = arrange(stored, providers);
    let mut form = policy.password_form.clone();
    if !way_in(&methods, providers, policy) {
        // The last button's provider was paused or deleted since. Whatever is left is shown.
        methods.iter_mut().for_each(|m| m.shown = true);
        if form == "hidden" && !providers.iter().any(|p| p.enabled != 0 && has_button(p)) {
            form = "collapsed".into();
        }
    }
    if let Some(way) = way {
        if let Some(provider) = providers.iter().find(|p| p.slug == way && has_button(p)) {
            methods.iter_mut().filter(|m| m.id == provider.id).for_each(|m| m.shown = true);
        } else if way == PASSKEY {
            methods.iter_mut().filter(|m| m.id == PASSKEY).for_each(|m| m.shown = true);
        } else if way == PASSWORD && form == "hidden" {
            form = "expanded".into();
        }
    }
    let mut out = PublicMethods { providers: Vec::new(), methods: Vec::new(), password_form: form, passkey: false };
    for method in methods.iter().filter(|m| m.shown) {
        let label = pick(&method.label);
        match method.id.as_str() {
            PASSKEY if passkey_usable => {
                out.passkey = true;
                out.methods.push(json!({ "kind": PASSKEY, "label": label }));
            }
            PASSKEY => {}
            PASSWORD if out.password_form != "hidden" => {
                out.methods.push(json!({ "kind": PASSWORD, "label": label }));
            }
            PASSWORD => {}
            id => {
                if let Some(p) = providers.iter().find(|p| p.id == id && p.enabled != 0) {
                    out.providers.push(json!({ "slug": p.slug, "name": p.name, "kind": p.kind, "label": label }));
                    out.methods.push(json!({ "kind": "provider", "slug": p.slug, "label": label }));
                }
            }
        }
    }
    // Directories have no button, but the page says whether a password may be one of theirs.
    for p in providers.iter().filter(|p| p.enabled != 0 && !has_button(p)) {
        out.providers.push(json!({ "slug": p.slug, "name": p.name, "kind": p.kind, "label": "" }));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider(id: &str, kind: &str, enabled: bool) -> ProviderRow {
        ProviderRow {
            id: id.into(),
            slug: format!("{id}-slug"),
            kind: kind.into(),
            name: id.to_uppercase(),
            position: 0,
            enabled: i64::from(enabled),
            config: "{}".into(),
            create_accounts: 1,
            trust_provider_mfa: 0,
            checked_at: Some(1),
            last_sign_in_at: None,
            version: 1,
        }
    }

    fn policy(local_on: bool, form: &str) -> LocalPolicy {
        LocalPolicy { local_on, password_form: form.into(), break_glass: None }
    }

    fn method(id: &str, shown: bool) -> Method {
        Method { shown, ..Method::named(id) }
    }

    fn ids(methods: &[Method]) -> Vec<&str> {
        methods.iter().map(|m| m.id.as_str()).collect()
    }

    fn kinds(list: &[Value]) -> Vec<String> {
        list.iter()
            .map(|m| m.get("slug").or(m.get("kind")).and_then(Value::as_str).unwrap_or_default().to_string())
            .collect()
    }

    #[test]
    fn new_providers_join_the_others_and_gone_ones_leave() {
        let providers = [provider("a", "oidc", true), provider("d", "ldap", true), provider("b", "saml", true)];
        assert_eq!(ids(&arrange(&[], &providers)), ["a", "b", PASSKEY, PASSWORD]);
        let stored = [method(PASSKEY, false), method("gone", true), method("a", true), method(PASSWORD, false)];
        let arranged = arrange(&stored, &providers);
        assert_eq!(ids(&arranged), [PASSKEY, "a", "b", PASSWORD]);
        assert!(!arranged[0].shown && arranged[3].shown, "the form has its own setting");
        let turned = reordered(&stored, &providers, &["b".into(), "d".into(), "a".into()]);
        assert_eq!(ids(&turned), [PASSKEY, "b", "a", PASSWORD]);
    }

    #[test]
    fn a_page_without_a_way_in_is_refused() {
        let on = [provider("a", "oidc", true)];
        let off = [provider("a", "oidc", false)];
        let ldap = [provider("d", "ldap", true)];
        let hidden = [method("a", false)];
        let of = |stored: &[Method], providers: &[ProviderRow], local, form: &str| {
            way_in(&arrange(stored, providers), providers, &policy(local, form))
        };
        assert!(of(&[], &on, false, "hidden"));
        assert!(!of(&hidden, &on, true, "hidden"), "only a passkey is left");
        assert!(of(&hidden, &on, true, "collapsed"));
        assert!(!of(&hidden, &on, false, "collapsed"), "the form lets nobody in");
        assert!(!of(&[], &off, true, "hidden"));
        assert!(!of(&[], &[], true, "hidden"));
        assert!(of(&[], &ldap, false, "collapsed"), "directory accounts use the form");
        assert!(!of(&[], &ldap, false, "hidden"));
    }

    #[test]
    fn the_public_list_holds_only_what_is_shown_until_its_address_is_named() {
        let providers = [provider("a", "oidc", true), provider("b", "saml", true), provider("c", "oidc", false)];
        let mut stored = vec![method("b", false), method(PASSKEY, false), method("a", true)];
        stored[2].label.de = "Weiter".into();
        let of = |form: &str, way: Option<&str>| {
            public(&stored, &providers, &policy(true, form), true, way, |l| l.pick("en", "de").to_string())
        };
        let page = of("collapsed", None);
        assert_eq!(kinds(&page.methods), ["a-slug", PASSWORD]);
        assert_eq!(kinds(&page.providers), ["a-slug"]);
        assert_eq!(page.methods[0]["label"], json!("Weiter"));
        assert!(!page.passkey);
        assert_eq!(kinds(&of("collapsed", Some("b-slug")).methods), ["b-slug", "a-slug", PASSWORD]);
        assert!(of("collapsed", Some(PASSKEY)).passkey);
        assert_eq!(kinds(&of("collapsed", Some("c-slug")).methods), ["a-slug", PASSWORD], "a paused one stays away");
        assert_eq!(kinds(&of("hidden", None).methods), ["a-slug"]);
        let form = of("hidden", Some(PASSWORD));
        assert_eq!(
            (form.password_form.as_str(), kinds(&form.methods)),
            ("expanded", vec!["a-slug".into(), PASSWORD.into()])
        );
    }

    #[test]
    fn a_page_that_lost_its_last_way_shows_what_is_left() {
        let stored = [method("a", true), method("b", false)];
        let of = |providers: &[ProviderRow]| {
            public(&stored, providers, &policy(true, "hidden"), false, None, |_| String::new())
        };
        // The shown provider is paused: the hidden one comes back.
        assert_eq!(kinds(&of(&[provider("a", "oidc", false), provider("b", "oidc", true)]).methods), ["b-slug"]);
        // Nothing is left but the form.
        let page = of(&[provider("a", "oidc", false)]);
        assert_eq!((page.password_form.as_str(), kinds(&page.methods)), ("collapsed", vec![PASSWORD.to_string()]));
    }

    #[test]
    fn the_setting_names_every_method_once() {
        assert!(check_value("k", &json!([])).is_ok());
        assert!(check_value("k", &json!([{ "id": "passkey", "label": { "de": "Los" }, "shown": false }])).is_ok());
        for bad in [
            json!({}),
            json!([{ "id": "" }]),
            json!([{ "id": "a" }, { "id": "a" }]),
            json!([{ "id": "a", "label": { "de": "x".repeat(61) } }]),
            json!([{ "id": "a", "label": { "de": "a\u{202E}b" } }]),
            json!([{ "id": "a", "color": "red" }]),
        ] {
            assert!(check_value("k", &bad).is_err(), "{bad}");
        }
    }
}
