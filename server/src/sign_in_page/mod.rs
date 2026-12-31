//! The freely designed sign-in page (docs/api/sign-in-page.md): its picture, colours, layout,
//! footer links, announcement, texts per language and the sign-in methods it shows. Everything here
//! is public the moment it is saved, so the public answer (`Look`) holds only what the page shows,
//! and nothing an admin can choose makes the page unreadable or leaves it without a way in: what
//! would is refused when it is saved (`check_change`, `methods::check`) and left out when it is
//! read all the same (an older value, the environment, two changes at once).

pub mod methods;
pub mod pages;
pub mod picture;
pub mod reset;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::app::AppState;
use crate::appearance::{self, ACCENTS, MIN_TEXT_CONTRAST, MIN_UI_CONTRAST};
use crate::error::{ApiError, ApiResult};
use crate::settings;

/// The languages of the UI, and so of the texts here.
pub const LANGUAGES: &[&str] = &["de", "en"];
pub const LAYOUTS: &[&str] = &["split", "full", "none"];
pub const FORM_SIDES: &[&str] = &["left", "center", "right"];
pub const SCHEMES: &[&str] = &["visitor", "light", "dark"];
pub const LOGO_SIZES: &[&str] = &["small", "medium", "large"];
pub const LOGO_POSITIONS: &[&str] = &["form", "corner", "panel"];
pub const MAX_DIM: i64 = 80;
/// An announcement ends by itself, at the latest after this long.
pub const MAX_BANNER_MS: i64 = 90 * 24 * 60 * 60 * 1000;
const MAX_BANNER_CHARS: usize = 300;
const MAX_LABEL_CHARS: usize = 60;
const MAX_OWN_LINKS: usize = 2;
const MAX_TARGET_BYTES: usize = 2048;

/// The settings of this page the generic settings routes change; `signin.methods` and
/// `signin.password_form` have a route of their own (`routes::sign_in_page`).
pub const SETTINGS: &[&str] = &[
    "signin.layout",
    "signin.form_side",
    "signin.picture_focus",
    "signin.picture_dim",
    "signin.scheme",
    "signin.accent",
    "signin.logo_size",
    "signin.logo_position",
    "signin.links",
    "signin.banner",
    "signin.texts",
    "signin.welcome",
    "signin.notice",
    "signin.organization",
    "signin.server_name",
    "signin.product_line",
    "signin.backdrop",
];
pub const METHODS_KEY: &str = "signin.methods";
pub const FORM_KEY: &str = "signin.password_form";
/// What decides together which ways in the page has. Two routes write it (`PUT
/// /admin/sign-in/methods` and `PUT /admin/sign-in/local`), so both go by one version.
const WAYS: [&str; 4] = [METHODS_KEY, FORM_KEY, "signin.local_password", "signin.break_glass_user"];

/// The version of the ways in as a whole: the sum of the settings' own, which only ever grow.
pub async fn ways_version(state: &AppState) -> ApiResult<i64> {
    let mut version = 0;
    for key in WAYS {
        version += settings::effective(state, key).await?.version;
    }
    Ok(version)
}

/// The same as stored now, for a change in this transaction.
pub async fn stored_ways_version(conn: &mut sqlx::AnyConnection) -> ApiResult<i64> {
    let mut version = 0;
    for key in WAYS {
        let row: Option<(i64,)> = sqlx::query_as("SELECT version FROM server_settings WHERE key = $1")
            .bind(key)
            .fetch_optional(&mut *conn)
            .await?;
        version += row.map_or(0, |(v,)| v);
    }
    Ok(version)
}

/// A text per language; an empty one falls back (`pick`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Localized {
    pub de: String,
    pub en: String,
}

impl Localized {
    fn of(&self, language: &str) -> &str {
        if language == "de" { &self.de } else { &self.en }
    }

    /// The text for a page in `language`: that language, else the server's default language, else
    /// the other one.
    pub fn pick(&self, language: &str, default_language: &str) -> &str {
        let other = if default_language == "de" { "en" } else { "de" };
        [language, default_language, other]
            .into_iter()
            .map(|l| self.of(l))
            .find(|text| !text.trim().is_empty())
            .unwrap_or_default()
    }

    pub fn is_empty(&self) -> bool {
        self.de.trim().is_empty() && self.en.trim().is_empty()
    }

    pub fn check(&self, what: &str, max_chars: usize, multiline: bool) -> Result<(), String> {
        for (language, text) in [("de", &self.de), ("en", &self.en)] {
            appearance::validate_text(text, max_chars, multiline, false)
                .map_err(|e| format!("{what}.{language}: {e}"))?;
        }
        Ok(())
    }
}

/// The point of the picture that stays visible however it is cropped, in percent.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Focus {
    pub x: u8,
    pub y: u8,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Link {
    pub target: String,
    pub shown: bool,
}

impl Default for Link {
    fn default() -> Self {
        Self { target: String::new(), shown: true }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct OwnLink {
    pub label: Localized,
    pub target: String,
    pub shown: bool,
}

impl Default for OwnLink {
    fn default() -> Self {
        Self { label: Localized::default(), target: String::new(), shown: true }
    }
}

/// The footer (`signin.links`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Links {
    pub imprint: Link,
    pub privacy: Link,
    pub support: Link,
    pub own: Vec<OwnLink>,
    /// The admin put away the hint that a German server usually needs an imprint.
    pub hint_hidden: bool,
}

/// The announcement (`signin.banner`); `{}` for none. Times are Unix milliseconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Banner {
    pub text: Localized,
    /// `note` or `warning`.
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub until: Option<i64>,
}

impl Default for Banner {
    fn default() -> Self {
        Self { text: Localized::default(), kind: "note".into(), from: None, until: None }
    }
}

/// The texts per language (`signin.texts`). The settings of one text each from before
/// (`signin.welcome`, ...) stay: see `text_of`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Texts {
    pub welcome: Localized,
    pub notice: Localized,
    pub organization: Localized,
    pub server_name: Localized,
}

fn read<T: serde::de::DeserializeOwned>(key: &str, value: &Value) -> Result<T, String> {
    if !value.is_object() {
        return Err(format!("{key} must be an object"));
    }
    serde_json::from_value(value.clone()).map_err(|e| format!("{key}: {e}"))
}

pub fn check_focus(key: &str, value: &Value) -> Result<(), String> {
    let focus: Focus = read(key, value)?;
    if focus.x > 100 || focus.y > 100 {
        return Err(format!("{key}: x and y are percentages from 0 to 100"));
    }
    Ok(())
}

/// The form of the value; its contrast depends on `signin.scheme` (`check_change`).
pub fn check_accent(key: &str, value: &Value) -> Result<(), String> {
    match value.as_str() {
        Some(s) if s.is_empty() || ACCENTS.contains(&s) || appearance::parse_hex(s).is_some() => Ok(()),
        _ => Err(format!("{key} must be empty, one of {} or a color as #rrggbb", ACCENTS.join(", "))),
    }
}

pub fn check_links(key: &str, value: &Value) -> Result<(), String> {
    let links: Links = read(key, value)?;
    for (name, link) in [("imprint", &links.imprint), ("privacy", &links.privacy), ("support", &links.support)] {
        check_target(&link.target).map_err(|e| format!("{key}.{name}: {e}"))?;
    }
    if links.own.len() > MAX_OWN_LINKS {
        return Err(format!("{key}.own takes at most {MAX_OWN_LINKS} links"));
    }
    for own in &links.own {
        check_target(&own.target).map_err(|e| format!("{key}.own: {e}"))?;
        own.label.check(&format!("{key}.own.label"), MAX_LABEL_CHARS, false)?;
    }
    Ok(())
}

pub fn check_banner(key: &str, value: &Value) -> Result<(), String> {
    let banner: Banner = read(key, value)?;
    banner.text.check(&format!("{key}.text"), MAX_BANNER_CHARS, false)?;
    if !matches!(banner.kind.as_str(), "note" | "warning") {
        return Err(format!("{key}.kind must be note or warning"));
    }
    if banner.text.is_empty() {
        return Ok(());
    }
    let Some(until) = banner.until else { return Err(format!("{key}.until is required: an announcement ends")) };
    if banner.from.is_some_and(|from| from >= until) {
        return Err(format!("{key}.until must be after from"));
    }
    Ok(())
}

pub fn check_texts(key: &str, value: &Value) -> Result<(), String> {
    let texts: Texts = read(key, value)?;
    // The limits of the settings with one text each (`settings::rule`).
    texts.welcome.check(&format!("{key}.welcome"), 280, true)?;
    texts.notice.check(&format!("{key}.notice"), 2000, true)?;
    texts.organization.check(&format!("{key}.organization"), 80, false)?;
    texts.server_name.check(&format!("{key}.serverName"), 80, false)
}

/// Where a link of the public page may lead: `http(s)://` with a host and without credentials,
/// `mailto:` with an address, or a path on this server; empty for no target yet. The UI checks the
/// address again before it writes it into the page.
pub fn check_target(target: &str) -> Result<(), String> {
    if target.is_empty() {
        return Ok(());
    }
    let refused = || Err("the target must be an https:// or mailto: address or a path on this server".to_string());
    if target.len() > MAX_TARGET_BYTES {
        return Err(format!("the target takes at most {MAX_TARGET_BYTES} bytes"));
    }
    if target.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\' || crate::text::is_invisible_format(c)) {
        return refused();
    }
    if target.starts_with('/') {
        return if target == "/" || crate::sso::safe_return_to(Some(target)) != "/" { Ok(()) } else { refused() };
    }
    let Ok(url) = url::Url::parse(target) else { return refused() };
    let written = |scheme: &str| target.get(..scheme.len()).is_some_and(|s| s.eq_ignore_ascii_case(scheme));
    match url.scheme() {
        "http" | "https" => {
            let plain = url.host_str().is_some_and(|h| !h.is_empty())
                && url.username().is_empty()
                && url.password().is_none()
                // `https:host` parses as well, but is not what anyone reads as an address.
                && (written("https://") || written("http://"));
            if plain { Ok(()) } else { refused() }
        }
        "mailto" => match url.path().split_once('@') {
            Some((name, host)) if !name.is_empty() && !host.is_empty() => Ok(()),
            _ => refused(),
        },
        _ => refused(),
    }
}

/// The slug of the own page a target names.
fn own_page(target: &str) -> Option<&str> {
    let rest = target.strip_prefix("/seite/")?;
    crate::sso::valid_slug(rest).then_some(rest)
}

/// Why an accent cannot be read on the surfaces the scheme shows it on, with the numbers.
#[derive(Debug, PartialEq)]
pub struct Unreadable {
    /// `light`, `dark` or `label` (the label on the main button).
    pub surface: &'static str,
    pub ratio: f64,
}

/// Checks `accent` against every surface it can stand on: light and dark when the visitor
/// chooses, else only the chosen one.
pub fn accent_problem(accent: &str, scheme: &str) -> Option<Unreadable> {
    if accent.is_empty() || ACCENTS.contains(&accent) {
        return None;
    }
    let check = appearance::check_accent(accent)?;
    if scheme != "dark" && check.on_light < MIN_UI_CONTRAST {
        return Some(Unreadable { surface: "light", ratio: check.on_light });
    }
    if scheme != "light" && check.on_dark < MIN_UI_CONTRAST {
        return Some(Unreadable { surface: "dark", ratio: check.on_dark });
    }
    (check.label < MIN_TEXT_CONTRAST).then_some(Unreadable { surface: "label", ratio: check.label })
}

/// Refuses a change of settings that do not fit together once all of them are saved. `changes`
/// names each setting with its new value, `None` for a reset to the default.
pub async fn check_change(state: &AppState, changes: &[(&'static str, Option<&Value>)]) -> ApiResult<()> {
    let changed = |keys: &[&str]| changes.iter().any(|(key, _)| keys.contains(key));
    let after = async |key: &'static str| -> ApiResult<Value> {
        match changes.iter().find(|(k, _)| *k == key) {
            Some((_, Some(value))) => Ok((*value).clone()),
            Some((_, None)) => {
                Ok(settings::find(key, settings::Scope::Server).map_or(Value::Null, |def| (def.default)()))
            }
            None => settings::get(state, key).await,
        }
    };
    if changed(&["signin.layout", "signin.form_side"])
        && after("signin.layout").await? == "split"
        && after("signin.form_side").await? == "center"
    {
        return Err(ApiError::validation("a centered form needs the full screen layout or no picture area")
            .because("sign_in_page.split_centered"));
    }
    if changed(&["signin.accent", "signin.scheme"]) {
        let (accent, scheme) = (after("signin.accent").await?, after("signin.scheme").await?);
        let accent = accent.as_str().unwrap_or_default();
        if let Some(problem) = accent_problem(accent, scheme.as_str().unwrap_or_default()) {
            return Err(ApiError::validation(format!(
                "the color {accent} reaches only {:.1}:1 ({})",
                problem.ratio, problem.surface
            ))
            .because("sign_in_page.accent_contrast")
            .param("color", accent)
            .param("surface", problem.surface)
            .param("ratio", format!("{:.1}", problem.ratio)));
        }
    }
    if let Some((key, Some(value))) = changes.iter().find(|(key, _)| *key == "signin.banner") {
        let banner: Banner = read(key, value).map_err(ApiError::validation)?;
        if banner.until.is_some_and(|until| until > state.clock.now_ms().saturating_add(MAX_BANNER_MS)) {
            return Err(ApiError::validation("an announcement ends within 90 days").because("sign_in_page.banner_end"));
        }
    }
    Ok(())
}

/// One of the texts with a field per language. The setting from before with one text for all
/// languages (`old`) is written along by the settings page, so a release that only knows that one
/// still shows the text. Where it says something else than both languages, it was changed on its
/// own (over the API, or by such a release), and counts.
fn text_of(texts: &Localized, old: &str, language: &str, default_language: &str) -> String {
    if !old.trim().is_empty() && old != texts.de && old != texts.en {
        return old.to_string();
    }
    texts.pick(language, default_language).to_string()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicPicture {
    pub content_type: String,
    /// Changes with the picture; the UI puts it into the address.
    pub sha256: String,
    pub x: u8,
    pub y: u8,
    /// How much of the surface's colour covers it, in percent.
    pub dim: i64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct PublicLink {
    /// `imprint`, `privacy`, `support` or `own`.
    pub kind: &'static str,
    /// The label of an own link; empty for the others, whose names the UI knows.
    pub label: String,
    pub target: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct PublicBanner {
    pub text: String,
    pub kind: String,
}

/// What the pages before sign-in look like, as anyone may read it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    pub layout: String,
    pub form_side: String,
    pub picture: Option<PublicPicture>,
    pub scheme: String,
    /// `null`: the server's.
    pub accent: Option<String>,
    pub logo_size: String,
    pub logo_position: String,
    pub links: Vec<PublicLink>,
    /// Only between its start and its end, and without them.
    pub banner: Option<PublicBanner>,
    pub welcome: String,
    pub notice: String,
    pub organization: String,
    pub server_name: String,
    pub product_line: bool,
    pub backdrop: bool,
}

/// The language of an answer: the page's when it names one Kalzit has, else the server's default.
pub async fn language(state: &AppState, asked: Option<&str>) -> ApiResult<(String, String)> {
    let default = settings::get(state, "appearance.default_language").await?;
    let default = default.as_str().unwrap_or("en").to_string();
    let language = asked.filter(|l| LANGUAGES.contains(l)).map_or_else(|| default.clone(), str::to_string);
    Ok((language, default))
}

/// Whether the environment tells the server to ignore the settings of this page
/// (`KALZIT_SIGNIN_PAGE=default`), so a page nobody can use is repaired without signing in.
pub fn ignored(state: &AppState) -> bool {
    state.config.sign_in_page_default
}

/// The value in effect for the page: the default while the settings are ignored.
async fn shown(state: &AppState, key: &'static str) -> ApiResult<Value> {
    if ignored(state) {
        return Ok(settings::find(key, settings::Scope::Server).map_or(Value::Null, |def| (def.default)()));
    }
    settings::get(state, key).await
}

/// How the sign-in page shows the password form (`signin.password_form`).
pub async fn password_form(state: &AppState) -> ApiResult<String> {
    Ok(shown(state, FORM_KEY).await?.as_str().unwrap_or_default().to_string())
}

/// The methods as an admin arranged them; none while the settings are ignored.
pub async fn stored_methods(state: &AppState) -> ApiResult<Vec<methods::Method>> {
    Ok(methods::read(&shown(state, METHODS_KEY).await?).unwrap_or_default())
}

fn public_links(links: &Links, pages: &[String], language: &str, default_language: &str) -> Vec<PublicLink> {
    // A link to a page that does not exist (any more) would lead nowhere.
    let leads =
        |target: &str| !target.is_empty() && own_page(target).is_none_or(|slug| pages.iter().any(|p| p == slug));
    let named = [("imprint", &links.imprint), ("privacy", &links.privacy), ("support", &links.support)]
        .into_iter()
        .filter(|(_, link)| link.shown && leads(&link.target))
        .map(|(kind, link)| PublicLink { kind, label: String::new(), target: link.target.clone() });
    let own = links.own.iter().filter(|link| link.shown && leads(&link.target) && !link.label.is_empty()).map(|link| {
        PublicLink {
            kind: "own",
            label: link.label.pick(language, default_language).to_string(),
            target: link.target.clone(),
        }
    });
    named.chain(own).collect()
}

fn public_banner(banner: &Banner, now: i64, language: &str, default_language: &str) -> Option<PublicBanner> {
    let running = banner.from.is_none_or(|from| from <= now) && banner.until.is_some_and(|until| now < until);
    let text = banner.text.pick(language, default_language);
    (running && !text.is_empty()).then(|| PublicBanner { text: text.to_string(), kind: banner.kind.clone() })
}

/// The look of the pages before sign-in for a visitor who reads `asked`.
pub async fn look(state: &AppState, asked: Option<&str>) -> ApiResult<Look> {
    let (language, default_language) = language(state, asked).await?;
    let text = async |key: &'static str| -> ApiResult<String> {
        Ok(shown(state, key).await?.as_str().unwrap_or_default().to_string())
    };
    let mut layout = text("signin.layout").await?;
    let form_side = text("signin.form_side").await?;
    // The three states two changes at once, the environment or an older rule could still leave.
    if layout == "split" && form_side == "center" {
        layout = "none".into();
    }
    let mut logo_position = text("signin.logo_position").await?;
    if logo_position == "panel" && layout != "split" {
        logo_position = "form".into();
    }
    let scheme = text("signin.scheme").await?;
    let accent = text("signin.accent").await?;
    let accent = (!accent.is_empty() && accent_problem(&accent, &scheme).is_none()).then_some(accent);

    let links: Links = read("signin.links", &shown(state, "signin.links").await?).unwrap_or_default();
    let banner: Banner = read("signin.banner", &shown(state, "signin.banner").await?).unwrap_or_default();
    let texts: Texts = read("signin.texts", &shown(state, "signin.texts").await?).unwrap_or_default();
    let names_pages = [&links.imprint.target, &links.privacy.target, &links.support.target]
        .into_iter()
        .chain(links.own.iter().map(|own| &own.target))
        .any(|target| own_page(target).is_some());
    let pages = if names_pages { pages::slugs(&state.read_db).await? } else { Vec::new() };

    let picture = if layout == "none" || ignored(state) { None } else { picture::current(&state.read_db).await? };
    let focus: Focus =
        read("signin.picture_focus", &shown(state, "signin.picture_focus").await?).unwrap_or(Focus { x: 50, y: 50 });
    let dim = shown(state, "signin.picture_dim").await?.as_i64().unwrap_or(30);
    let old = async |key: &'static str, localized: &Localized| -> ApiResult<String> {
        Ok(text_of(localized, &text(key).await?, &language, &default_language))
    };
    Ok(Look {
        picture: picture.map(|(content_type, sha256)| PublicPicture {
            content_type,
            sha256,
            x: focus.x,
            y: focus.y,
            dim,
        }),
        layout,
        form_side,
        scheme,
        accent,
        logo_size: text("signin.logo_size").await?,
        logo_position,
        links: public_links(&links, &pages, &language, &default_language),
        banner: public_banner(&banner, state.clock.now_ms(), &language, &default_language),
        welcome: old("signin.welcome", &texts.welcome).await?,
        notice: old("signin.notice", &texts.notice).await?,
        organization: old("signin.organization", &texts.organization).await?,
        server_name: old("signin.server_name", &texts.server_name).await?,
        product_line: shown(state, "signin.product_line").await? == Value::Bool(true),
        backdrop: shown(state, "signin.backdrop").await? != Value::Bool(false),
    })
}

/// Records that the environment holds the page at its defaults, once per start.
pub async fn record_ignored(state: &AppState) {
    if !ignored(state) {
        return;
    }
    tracing::warn!("KALZIT_SIGNIN_PAGE=default: the settings of the sign-in page are ignored until it is unset");
    let event = crate::audit::AuditEvent {
        org_id: None,
        actor_user_id: None,
        actor_address: None,
        action: "signin_page.ignored",
        resource_type: Some("settings"),
        resource_id: Some("signin-page"),
        summary: json!({}),
        at_ms: state.clock.now_ms(),
    };
    let recorded = match state.db.acquire().await {
        Ok(mut conn) => crate::audit::record(&mut conn, &event).await,
        Err(e) => Err(e),
    };
    if let Err(e) = recorded {
        tracing::warn!("recording the ignored sign-in page settings in the audit log failed: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn both(de: &str, en: &str) -> Localized {
        Localized { de: de.into(), en: en.into() }
    }

    #[test]
    fn a_text_falls_back_to_the_default_language_and_then_to_the_other() {
        assert_eq!(both("Hallo", "Hello").pick("en", "de"), "Hello");
        assert_eq!(both("Hallo", "").pick("en", "de"), "Hallo");
        assert_eq!(both("", "Hello").pick("de", "de"), "Hello");
        assert_eq!(both(" ", "").pick("de", "en"), "");
    }

    #[test]
    fn the_old_setting_counts_only_when_it_was_changed_on_its_own() {
        let texts = both("Hallo", "Hello");
        // Written along by the settings page.
        assert_eq!(text_of(&texts, "Hallo", "en", "de"), "Hello");
        // Changed by a release that knows only that one.
        assert_eq!(text_of(&texts, "Willkommen", "en", "de"), "Willkommen");
        // Never a text per language: as before.
        assert_eq!(text_of(&Localized::default(), "Willkommen", "en", "de"), "Willkommen");
        assert_eq!(text_of(&texts, "", "en", "de"), "Hello");
    }

    #[test]
    fn targets_lead_to_the_web_a_mail_address_or_this_server() {
        for ok in [
            "",
            "https://nordheim.example/impressum",
            "HTTPS://nordheim.example",
            "http://intranet:8080/x?a=b#c",
            "mailto:daten@nordheim.example",
            "mailto:a@b.example?subject=Kalzit",
            "/seite/datenschutz",
            "/",
        ] {
            assert!(check_target(ok).is_ok(), "{ok}");
        }
        for bad in [
            "javascript:alert(1)",
            "JaVaScRiPt:alert(1)",
            "java\nscript:alert(1)",
            " https://a.example",
            "data:text/html,<script>",
            "vbscript:x",
            "blob:https://a.example/1",
            "file:///etc/passwd",
            "//evil.example",
            "/\\evil.example",
            "/a/..//evil.example",
            "https:evil.example",
            "https://",
            "https://user:pass@a.example",
            "https://a.example\\@b.example",
            "mailto:",
            "mailto:a",
            "impressum",
            "https://a.example/\u{202E}x",
        ] {
            assert!(check_target(bad).is_err(), "{bad}");
        }
        assert!(check_target(&format!("https://a.example/{}", "x".repeat(2048))).is_err());
    }

    #[test]
    fn an_accent_is_checked_only_on_the_surfaces_it_is_shown_on() {
        // A light yellow: unreadable on light, fine on dark.
        assert_eq!(accent_problem("#f4e27a", "visitor").unwrap().surface, "light");
        assert_eq!(accent_problem("#f4e27a", "light").unwrap().surface, "light");
        assert_eq!(accent_problem("#f4e27a", "dark"), None);
        // A deep blue: the other way round.
        assert_eq!(accent_problem("#1e3a8a", "visitor").unwrap().surface, "dark");
        assert_eq!(accent_problem("#1e3a8a", "light"), None);
        for name in ACCENTS {
            assert_eq!(accent_problem(name, "visitor"), None);
        }
        assert_eq!(accent_problem("", "visitor"), None);
    }

    /// Every colour on a coarse grid: what passes has the contrast it needs on each surface shown.
    #[test]
    fn no_accent_that_passes_is_unreadable() {
        let steps = [0u8, 0x33, 0x66, 0x99, 0xcc, 0xff];
        let count = steps.len();
        for number in 0..count.pow(3) {
            let step = |place: u32| steps[number / count.pow(place) % count];
            let hex = format!("#{:02x}{:02x}{:02x}", step(2), step(1), step(0));
            let check = appearance::check_accent(&hex).unwrap();
            for scheme in SCHEMES {
                if accent_problem(&hex, scheme).is_none() {
                    assert!(*scheme == "dark" || check.on_light >= 3.0, "{hex} {scheme}");
                    assert!(*scheme == "light" || check.on_dark >= 3.0, "{hex} {scheme}");
                    assert!(check.label >= 4.5, "{hex} {scheme}");
                }
            }
        }
    }

    #[test]
    fn values_of_the_settings_are_strict() {
        let check = |f: fn(&str, &Value) -> Result<(), String>, value: Value| f("k", &value);
        assert!(check(check_focus, json!({ "x": 0, "y": 100 })).is_ok());
        for bad in [json!({ "x": 101, "y": 0 }), json!({ "x": -1, "y": 0 }), json!({ "x": 1 }), json!([1, 2])] {
            assert!(check(check_focus, bad.clone()).is_err(), "{bad}");
        }
        for ok in [json!(""), json!("teal"), json!("#e0a14a")] {
            assert!(check(check_accent, ok.clone()).is_ok(), "{ok}");
        }
        for bad in [json!("red"), json!("#fff"), json!("#e0a14a;x"), json!(1)] {
            assert!(check(check_accent, bad.clone()).is_err(), "{bad}");
        }
        assert!(check(check_links, json!({})).is_ok());
        let own = |n: usize| json!({ "own": vec![json!({ "label": { "de": "Hilfe" }, "target": "/x" }); n] });
        assert!(check(check_links, own(2)).is_ok());
        assert!(check(check_links, own(3)).is_err());
        assert!(check(check_links, json!({ "imprint": { "target": "javascript:1" } })).is_err());
        assert!(check(check_links, json!({ "home": {} })).is_err());
        assert!(check(check_banner, json!({})).is_ok());
        let banner = |more: Value| {
            let mut value = json!({ "text": { "de": "Wartung" }, "kind": "note", "until": 10 });
            value.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            check(check_banner, value)
        };
        assert!(banner(json!({ "from": 5 })).is_ok());
        assert!(banner(json!({ "from": 10 })).is_err());
        assert!(banner(json!({ "until": null })).is_err(), "an announcement ends");
        assert!(banner(json!({ "kind": "error" })).is_err());
        assert!(banner(json!({ "text": { "de": "x".repeat(301) } })).is_err());
        assert!(banner(json!({ "text": { "de": "zwei\nZeilen" } })).is_err());
        assert!(check(check_texts, json!({ "notice": { "de": "a\n\nb" } })).is_ok());
        assert!(check(check_texts, json!({ "organization": { "de": "a\nb" } })).is_err());
        assert!(check(check_texts, json!({ "notice": { "fr": "a" } })).is_err());
    }

    #[test]
    fn a_banner_is_public_only_in_its_window_and_a_link_only_with_a_target() {
        let banner = Banner { text: both("Wartung", ""), kind: "warning".into(), from: Some(10), until: Some(20) };
        assert_eq!(public_banner(&banner, 9, "de", "de"), None);
        assert_eq!(public_banner(&banner, 10, "en", "de").unwrap().text, "Wartung");
        assert_eq!(public_banner(&banner, 20, "de", "de"), None);
        assert_eq!(public_banner(&Banner::default(), 1, "de", "de"), None);

        let link = |target: &str, shown| Link { target: target.into(), shown };
        let links = Links {
            imprint: link("/seite/impressum", true),
            privacy: link("/seite/weg", true),
            support: link("mailto:a@b.example", false),
            own: vec![
                OwnLink { label: both("Regeln", ""), target: "/x".into(), shown: true },
                OwnLink { label: Localized::default(), target: "/y".into(), shown: true },
            ],
            hint_hidden: false,
        };
        let shown = public_links(&links, &["impressum".into()], "en", "de");
        let kinds: Vec<_> = shown.iter().map(|l| (l.kind, l.label.as_str(), l.target.as_str())).collect();
        assert_eq!(kinds, [("imprint", "", "/seite/impressum"), ("own", "Regeln", "/x")]);
    }
}
