//! Who gets which answer from every API route, written down once. Adding a route means adding its
//! row here; the guard in `routes::access_guard` fails for a route without one.
//!
//! `server/tests/access_matrix.rs` asks every route as each `Caller` and compares the answers with
//! these rows. A row is read on its own: it repeats what the route needs, whether the access layer
//! checks that (`Access`) or the handler does, so a check that gets lost in either place shows.
//!
//! The file is also compiled into the integration tests (`#[path]`), so it names nothing of the
//! crate: permissions are written in their string form.

#![allow(dead_code)]

/// Who asks. Every one of them asks every route.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Caller {
    /// No session.
    Anonymous,
    /// No session, but the working token of a public link, sent as if it were a session or an API
    /// token.
    Visitor,
    /// A member whose account is locked, with the session from before.
    Suspended,
    /// A member (an owner) of another organization only.
    Stranger,
    Viewer,
    Editor,
    Admin,
    Owner,
    /// A server admin with a confirmed second factor who is no member of the organization.
    ServerAdmin,
    /// An API token of a service account with the role admin.
    Token,
    /// A member with a custom role that holds exactly what the row names and nothing else.
    Only,
    /// Members with a custom role that holds everything a role can hold but one permission the row
    /// names; one caller per permission.
    Without(usize),
}

/// One thing a route needs: any of `any`, and the answer when the caller holds none of them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Need {
    pub any: Vec<&'static str>,
    pub refused: u16,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Who {
    /// Anyone, without a session too.
    Everyone,
    /// Any signed-in person; never an API token.
    SignedIn,
    /// Server admins only.
    ServerAdmin,
    /// Every member of the organization.
    Member,
    /// Members who hold all of it, checked in this order.
    Needs(Vec<Need>),
    /// Only the person it belongs to (the owner in the tests); for every other member it does not
    /// exist, however strong their role. The needs come first.
    Holder(Vec<Need>),
}

#[derive(Clone, Debug)]
pub struct Row {
    /// "METHOD /path", as the route declares it.
    pub route: &'static str,
    pub who: Who,
    /// The answer for everyone let in.
    pub ok: u16,
    pub query: &'static str,
    /// JSON with `<name>` for what the tests made under that name.
    pub body: &'static str,
    /// Path parameters that stand for something else than their own name.
    pub at: Vec<(&'static str, &'static str)>,
    /// Answers that differ for one caller, with the reason next to the row.
    pub but: Vec<(Caller, u16)>,
    /// Asked on a server that can send mail.
    pub mail: bool,
}

impl Row {
    fn body(mut self, body: &'static str) -> Self {
        self.body = body;
        self
    }

    fn query(mut self, query: &'static str) -> Self {
        self.query = query;
        self
    }

    fn at(mut self, param: &'static str, name: &'static str) -> Self {
        self.at.push((param, name));
        self
    }

    fn but(mut self, caller: Caller, status: u16) -> Self {
        self.but.push((caller, status));
        self
    }

    /// Asked on a server that can send mail; without, the route answers so before anything else.
    fn with_mail(mut self) -> Self {
        self.mail = true;
        self
    }

    /// Only people do this, or a token only with `rights:automate`, which no admin holds.
    fn people_only(self) -> Self {
        self.but(Caller::Token, 403)
    }

    /// The needs of the row, empty for the kinds without any.
    pub fn needs(&self) -> &[Need] {
        match &self.who {
            Who::Needs(needs) | Who::Holder(needs) => needs,
            _ => &[],
        }
    }

    /// Every caller who asks this route.
    pub fn callers(&self) -> Vec<Caller> {
        use Caller::*;
        let mut all = vec![Anonymous, Visitor, Suspended, Stranger, Viewer, Editor, Admin, Owner, ServerAdmin, Token];
        all.push(Only);
        all.extend((0..self.needs().len()).map(Without));
        all
    }

    /// The status `caller` gets; `holds` says whether the caller's role gives a permission. `Only`
    /// and `Without` hold what their names say.
    pub fn expected(&self, caller: Caller, holds: impl Fn(&str) -> bool) -> u16 {
        use Caller::*;
        if let Some((_, status)) = self.but.iter().find(|(c, _)| *c == caller) {
            return *status;
        }
        let no_session = matches!(caller, Anonymous | Visitor | Suspended);
        match &self.who {
            Who::Everyone => self.ok,
            _ if no_session => 401,
            Who::SignedIn => {
                if caller == Token {
                    403
                } else {
                    self.ok
                }
            }
            Who::ServerAdmin => {
                if caller == ServerAdmin {
                    self.ok
                } else {
                    403
                }
            }
            Who::Member | Who::Needs(_) | Who::Holder(_) if caller == Stranger => 404,
            Who::Member => self.ok,
            Who::Needs(needs) | Who::Holder(needs) => {
                for need in needs {
                    if !need.any.iter().any(|p| holds(p)) {
                        return need.refused;
                    }
                }
                if matches!(self.who, Who::Holder(_)) && caller != Owner { 404 } else { self.ok }
            }
        }
    }
}

/// Reads `who`: "everyone", "signed in", "server admin", "member", or what a member must hold, in
/// the order it is checked: permissions separated by spaces, `a|b` for either of them, `=404`
/// behind one whose lack hides the thing (403 otherwise). "holder", before permissions or alone,
/// is for things that belong to one person.
fn who(text: &'static str) -> Who {
    let needs = |text: &'static str| -> Vec<Need> {
        text.split_whitespace()
            .map(|word| {
                let (names, refused) = match word.split_once('=') {
                    Some((names, status)) => (names, status.parse().expect("a status behind =")),
                    None => (word, 403),
                };
                Need { any: names.split('|').collect(), refused }
            })
            .collect()
    };
    match text {
        "everyone" => Who::Everyone,
        "signed in" => Who::SignedIn,
        "server admin" => Who::ServerAdmin,
        "member" => Who::Member,
        text => match text.strip_prefix("holder") {
            Some(rest) => Who::Holder(needs(rest)),
            None => Who::Needs(needs(text)),
        },
    }
}

fn r(route: &'static str, needs: &'static str, ok: u16) -> Row {
    Row { route, who: who(needs), ok, query: "", body: "", at: Vec::new(), but: Vec::new(), mail: false }
}

/// What reading or running a stored analysis, dashboard and so on needs, in short.
const DASHBOARD: &str = "dashboards:read=404";
const DASHBOARD_WRITE: &str = "dashboards:read=404 dashboards:write";
const DASHBOARD_DELETE: &str = "dashboards:read=404 dashboards:delete";
const DASHBOARD_SHARE: &str = "dashboards:read=404 dashboards:share";
const ANALYSIS: &str = "analyses:read=404";
const ANALYSIS_WRITE: &str = "analyses:read=404 analyses:write";
const SOURCE_READ: &str = "datasources:read|datasources:query=404 datasources:read";
const SOURCE_QUERY: &str = "datasources:read|datasources:query=404 datasources:query";
const SOURCE_WRITE: &str = "datasources:read|datasources:query=404 datasources:write";
const RANGE: &str = r#"{"timeRange":{"from":1799990000000,"to":1800000000000}}"#;

/// One row per route.
pub fn rows() -> Vec<Row> {
    [
        public(),
        own_account(),
        organization(),
        people(),
        folders_and_dashboards(),
        analyses(),
        sharing(),
        sources_and_queries(),
        ai_and_plugins(),
        alerting(),
        reports_and_provisioning(),
        server(),
        server_sign_in(),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// Without a session: the token or the code in the request decides.
fn public() -> Vec<Row> {
    const E: &str = "everyone";
    vec![
        r("GET /setup", E, 200),
        r("POST /setup", E, 409).body(
            r#"{"token":"test-setup-code-0123456789","orgName":"Neu","name":"Neu","email":"neu@example.de","password":"Lang genug 2026!"}"#,
        ),
        r("POST /setup/check", E, 409).body(r#"{"token":"test-setup-code-0123456789"}"#),
        r("POST /auth/login", E, 401).body(r#"{"email":"<nobody>@example.de","password":"falsch-falsch-1"}"#),
        r("POST /auth/logout", E, 204),
        r("GET /auth/providers", E, 200),
        r("GET /auth/sso/{slug}/start", E, 303).at("slug", "unknown"),
        r("POST /auth/login/local", E, 401).body(r#"{"email":"<nobody>@example.de","password":"falsch-falsch-1"}"#),
        r("GET /auth/second-factor", E, 401),
        r("POST /auth/second-factor", E, 401).body(r#"{"method":"totp","code":"000000"}"#),
        r("POST /auth/second-factor/passkey", E, 401),
        r("POST /auth/second-factor/setup/totp", E, 401),
        r("POST /auth/second-factor/setup/passkey", E, 401),
        r("POST /auth/second-factor/setup", E, 401).body(r#"{"method":"totp","code":"000000"}"#),
        r("POST /auth/second-factor/password", E, 401).body(r#"{"password":"falsch-falsch-1"}"#),
        r("POST /auth/passkey/options", E, 200),
        r("POST /auth/passkey", E, 422).body("{}"),
        r("GET /branding", E, 200),
        r("GET /branding/logo", E, 404),
        r("GET /branding/sign-in-picture", E, 404),
        r("GET /pages/{slug}", E, 404).at("slug", "unknown"),
        r("POST /auth/invitation", E, 404).body(r#"{"token":"unbekannt"}"#),
        r("POST /auth/invitation/accept", E, 404).body(r#"{"token":"unbekannt"}"#),
        r("GET /auth/password-reset", E, 200),
        // Without a mail server and an open registration both say so, to everyone alike.
        r("POST /auth/password-reset", E, 409).body(r#"{"email":"<nobody>@example.de"}"#),
        r("POST /auth/password-reset/inspect", E, 404).body(r#"{"token":"unbekannt"}"#),
        r("POST /auth/password-reset/complete", E, 404).body(r#"{"token":"unbekannt","password":"Lang genug 2026!"}"#),
        r("GET /auth/registration", E, 200),
        r("POST /auth/registration", E, 409).body(r#"{"email":"<nobody>@example.de"}"#),
        r("POST /auth/registration/confirm", E, 404)
            .body(r#"{"token":"unbekannt","name":"Neu","password":"Lang genug 2026!"}"#),
        r("GET /reports/unsubscribe/{token}", E, 404).at("token", "unknown"),
        r("POST /reports/unsubscribe/{token}", E, 404).at("token", "unknown"),
        r("GET /public/dashboards/{token}", E, 200).at("token", "linkToken"),
        r("POST /public/dashboards/{token}/panels/{panelId}/query", E, 200).at("token", "linkToken").body(RANGE),
        r("POST /public/dashboards/{token}/panels/{panelId}/query/stream", E, 200)
            .at("token", "linkToken")
            .at("panelId", "graphPanel")
            .body(RANGE),
        // A member's held result is never a visitor's.
        r("GET /public/dashboards/{token}/graph/results/{resultId}", E, 404).at("token", "linkToken"),
        r("POST /public/dashboards/{token}/graph/results/{resultId}/summary", E, 404)
            .at("token", "linkToken")
            .body("{}"),
        r("POST /public/dashboards/{token}/graph/results/{resultId}/open", E, 404).at("token", "linkToken").body("{}"),
        r("POST /public/dashboards/{token}/graph/results/{resultId}/search", E, 404)
            .at("token", "linkToken")
            .body(r#"{"text":"a"}"#),
        r("POST /public/dashboards/{token}/graph/results/{resultId}/rows", E, 404)
            .at("token", "linkToken")
            .body(r#"{"table":"nodes"}"#),
        r("GET /public/dashboards/{token}/map", E, 404).at("token", "linkToken"),
        r("GET /public/dashboards/{token}/map/tiles/{z}/{x}/{y}", E, 404).at("token", "linkToken"),
        r("GET /public/snapshots/{token}", E, 200).at("token", "snapshotToken"),
        // Its source answers nothing, which a visitor cannot tell from a link that is gone.
        r("GET /public/explorations/{token}", E, 404).at("token", "explorationToken"),
        r("GET /public/exploration-snapshots/{token}", E, 200).at("token", "explorationSnapshotToken"),
    ]
}

/// The signed-in person's own account: everybody, about themselves only.
fn own_account() -> Vec<Row> {
    const S: &str = "signed in";
    vec![
        r("GET /about", S, 200),
        r("GET /map", S, 200),
        r("GET /map/tiles/{z}/{x}/{y}", S, 404),
        r("GET /me", S, 200),
        r("PATCH /me", S, 200).body(r#"{"name":"Neuer Name"}"#),
        r("GET /me/picture", S, 200),
        // Not a picture: refused after every check of the caller.
        r("PUT /me/picture", S, 422).body("kein Bild"),
        r("DELETE /me/picture", S, 200),
        // Whom the caller may not see is left out of the answer (server/tests/profiles.rs).
        r("GET /people", S, 200).query("ids=<userId>"),
        // Members of the same organization and server admins; nobody else learns that there is one.
        r("GET /users/{userId}/picture", S, 200).but(Caller::Stranger, 404),
        r("POST /me/password", S, 422).body(r#"{"current":"falsch-falsch-1","new":"Lang genug 2026!"}"#),
        r("GET /me/sessions", S, 200),
        // Someone else's session does not exist for the caller.
        r("DELETE /me/sessions/{sessionId}", S, 404).at("sessionId", "memberSession"),
        r("POST /me/sessions/revoke-others", S, 200),
        // Leaving: only the stranger is no member here; the only owner stays.
        r("DELETE /me/orgs/{orgId}", S, 204)
            .but(Caller::Stranger, 404)
            .but(Caller::ServerAdmin, 404)
            .but(Caller::Owner, 409),
        r("GET /me/sign-ins", S, 200),
        r("GET /me/preferences", S, 200),
        r("PATCH /me/preferences", S, 200).body(r#"{"language":"de"}"#),
        r("POST /me/email-confirmation", S, 409),
        r("POST /me/email-confirmation/confirm", S, 404).body(r#"{"token":"unbekannt"}"#),
        r("GET /me/security", S, 200),
        r("POST /me/security/confirm", S, 422).body(r#"{"method":"totp","code":"000000"}"#),
        r("POST /me/security/confirm/passkey", S, 422),
        r("POST /me/security/confirm/provider", S, 409).body("{}"),
        // Whoever has a second factor confirms with that.
        r("POST /me/security/confirm/password", S, 422)
            .body(r#"{"password":"falsch-falsch-1"}"#)
            .but(Caller::ServerAdmin, 409),
        r("POST /me/security/totp/setup", S, 200),
        r("POST /me/security/totp", S, 422).body(r#"{"code":"000000"}"#),
        r("DELETE /me/security/totp", S, 404).but(Caller::ServerAdmin, 204),
        r("POST /me/security/passkeys/setup", S, 200),
        r("POST /me/security/passkeys", S, 422).body("{}"),
        r("PATCH /me/security/passkeys/{passkeyId}", S, 404).body(r#"{"name":"Laptop"}"#),
        r("DELETE /me/security/passkeys/{passkeyId}", S, 404),
        r("POST /me/security/recovery-codes", S, 422).but(Caller::ServerAdmin, 200),
    ]
}

fn organization() -> Vec<Row> {
    vec![
        r("GET /orgs/{orgId}", "member", 200),
        r("DELETE /orgs/{orgId}", "org:delete", 204)
            .body(r#"{"name":"<orgName>","password":"<password>"}"#)
            .people_only(),
        r("GET /orgs/{orgId}/deletion", "org:delete", 200).people_only(),
        r("GET /orgs/{orgId}/quotas", "settings:read", 200),
        r("PUT /orgs/{orgId}/quotas", "settings:write", 200).body(r#"{"quotas":[{"kind":"dashboards","max":50}]}"#),
        r("GET /orgs/{orgId}/admin/summary", "member", 200),
        r("GET /orgs/{orgId}/appearance", "member", 200),
        r("GET /orgs/{orgId}/settings", "settings:read", 200),
        r("GET /orgs/{orgId}/settings/export", "settings:write", 200),
        r("POST /orgs/{orgId}/settings/import/preview", "settings:write", 422).body(r#"{"document":{}}"#),
        r("POST /orgs/{orgId}/settings/batch", "settings:write", 200)
            .body(r#"{"changes":[{"key":"<settingKey>","value":"monday","version":0}]}"#),
        r("PATCH /orgs/{orgId}/settings/{key}", "settings:write", 200)
            .at("key", "settingKey")
            .body(r#"{"value":"monday","version":0}"#),
        r("GET /orgs/{orgId}/audit", "audit:read", 200),
        r("POST /orgs/{orgId}/audit/export", "audit:read", 200).body(r#"{"format":"json"}"#),
        r("GET /orgs/{orgId}/usage", "audit:read", 200).query("from=1799900000000&to=1800000000000"),
        r("GET /orgs/{orgId}/usage/unused", "audit:read", 200),
        r("GET /orgs/{orgId}/network/profiles", "member", 200),
        r("GET /orgs/{orgId}/live", "member", 400),
        r("GET /orgs/{orgId}/search", "member", 200).query("q=a"),
        r("GET /orgs/{orgId}/stars", "member", 200),
        r("GET /orgs/{orgId}/pins", "member", 200),
        r("PUT /orgs/{orgId}/pins", "member", 200).body(r#"{"dashboardIds":[]}"#),
        r("GET /orgs/{orgId}/recents", "member", 200),
        r("GET /orgs/{orgId}/start", "member", 200).people_only(),
        // Each kind of row with its own right (tests/shell/start.rs).
        r("GET /orgs/{orgId}/start/attention", "member", 200).people_only(),
        r("POST /orgs/{orgId}/start/views", "member", 201).body(r#"{"name":"Neu","from":"default"}"#).people_only(),
        r("GET /orgs/{orgId}/start/views/{viewId}", "holder", 200).people_only(),
        r("PUT /orgs/{orgId}/start/views/{viewId}", "holder", 200)
            .body(r#"{"version":1,"name":"Neu","doc":{"schema":1,"blocks":[]}}"#)
            .people_only(),
        // The owner has a second view; the last one stays (409).
        r("DELETE /orgs/{orgId}/start/views/{viewId}", "holder", 204).people_only(),
        r("POST /orgs/{orgId}/start/views/{viewId}/reset", "holder", 200).people_only(),
        // Every view of the caller: the owner has some, nobody else.
        r("PUT /orgs/{orgId}/start/order", "member", 200)
            .body(r#"{"viewIds":[]}"#)
            .but(Caller::Owner, 422)
            .people_only(),
        r("GET /orgs/{orgId}/team-context", "member", 200),
        r("PUT /orgs/{orgId}/team-context", "member", 200).body(r#"{"teamId":null}"#),
    ]
}

/// Members, teams, roles, grants, service accounts. Who hands out rights must hold them, so a role
/// with nothing but the managing permission gets no further than the check of what it gives.
fn people() -> Vec<Row> {
    vec![
        r("GET /orgs/{orgId}/members", "users:read", 200),
        r("GET /orgs/{orgId}/sign-in/password-only", "settings:write", 200),
        r("POST /orgs/{orgId}/members", "users:write", 201)
            .body(r#"{"email":"<freeEmail>","role":"viewer"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("PATCH /orgs/{orgId}/members/{userId}", "users:write", 200)
            .body(r#"{"role":"editor"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/members/{userId}", "users:write", 204).but(Caller::Only, 403).people_only(),
        r("DELETE /orgs/{orgId}/members/{userId}/picture", "users:write", 204).people_only(),
        r("GET /orgs/{orgId}/members-removed", "users:write", 200),
        r("POST /orgs/{orgId}/members-removed/{userId}", "users:write", 201)
            .at("userId", "removedMember")
            .but(Caller::Only, 403)
            .people_only(),
        // Only to a member whose rights the caller holds entirely.
        r("POST /orgs/{orgId}/members/{userId}/password-link", "users:write", 200)
            .but(Caller::Only, 403)
            .with_mail(),
        // Another person's second factor: only by someone who has one of their own, here the server
        // admin. A token has no session to confirm it in.
        r("POST /orgs/{orgId}/members/{userId}/second-factor/reset", "users:write", 403)
            .body("{}")
            .but(Caller::ServerAdmin, 200)
            .but(Caller::Token, 401),
        r("GET /orgs/{orgId}/invitations", "users:invite", 200),
        r("POST /orgs/{orgId}/invitations", "users:invite", 201)
            .body(r#"{"emails":["eingeladen@example.de"],"role":"viewer"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("GET /orgs/{orgId}/invitations/{invitationId}/link", "users:invite", 200)
            .but(Caller::Only, 403)
            .people_only(),
        r("POST /orgs/{orgId}/invitations/{invitationId}/resend", "users:invite", 200)
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/invitations/{invitationId}", "users:invite", 204)
            .but(Caller::Only, 403)
            .people_only(),
        r("GET /orgs/{orgId}/teams", "teams:read", 200),
        r("POST /orgs/{orgId}/teams", "teams:write", 201).body(r#"{"name":"Neues Team"}"#),
        r("GET /orgs/{orgId}/teams/{teamId}", "teams:read", 200),
        r("PATCH /orgs/{orgId}/teams/{teamId}", "teams:write", 200).body(r#"{"name":"Umbenannt"}"#),
        r("DELETE /orgs/{orgId}/teams/{teamId}", "teams:write", 204).but(Caller::Only, 403).people_only(),
        r("GET /orgs/{orgId}/teams/{teamId}/members", "teams:read users:read", 200),
        r("GET /orgs/{orgId}/teams/{teamId}/candidates", "teams:members", 200),
        r("PUT /orgs/{orgId}/teams/{teamId}/members/{userId}", "teams:members", 200)
            .body("{}")
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/teams/{teamId}/members/{userId}", "teams:members", 204)
            .at("userId", "teamMember")
            .but(Caller::Only, 403)
            .people_only(),
        r("PUT /orgs/{orgId}/teams/{teamId}/roles", "teams:write", 200)
            .body(r#"{"roles":[]}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("GET /orgs/{orgId}/teams/{teamId}/groups", "teams:read", 200),
        r("POST /orgs/{orgId}/teams/{teamId}/groups", "teams:write", 422)
            .body(r#"{"providerId":"<unknown>","group":"admins"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/teams/{teamId}/groups/{linkId}", "teams:write", 404)
            .at("linkId", "unknown")
            .people_only(),
        r("GET /orgs/{orgId}/roles", "roles:read", 200),
        r("POST /orgs/{orgId}/roles", "roles:write", 201)
            .body(r#"{"name":"Neue Rolle","permissions":["dashboards:read"]}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("PATCH /orgs/{orgId}/roles/{roleId}", "roles:write", 200)
            .body(r#"{"description":"Neu"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/roles/{roleId}", "roles:write", 204).but(Caller::Only, 403).people_only(),
        r("GET /orgs/{orgId}/roles/{roleId}/holders", "roles:read", 200),
        r("GET /orgs/{orgId}/grants", DASHBOARD_SHARE, 200).query("resourceType=dashboard&resourceId=<dashboardId>"),
        r("POST /orgs/{orgId}/grants", DASHBOARD_SHARE, 201)
            .body(
                r#"{"subjectType":"user","subjectId":"<memberId>","resourceType":"dashboard","resourceId":"<dashboardId>","level":"view"}"#,
            )
            .people_only(),
        r("DELETE /orgs/{orgId}/grants/{grantId}", DASHBOARD_SHARE, 204).people_only(),
        r("GET /orgs/{orgId}/explain", "member", 200).query("permission=dashboards:write"),
        r("GET /orgs/{orgId}/service-accounts", "serviceaccounts:write", 200).people_only(),
        r("POST /orgs/{orgId}/service-accounts", "serviceaccounts:write", 201)
            .body(r#"{"name":"neuer-dienst","role":"viewer"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("GET /orgs/{orgId}/service-accounts/{accountId}", "serviceaccounts:write", 200).people_only(),
        r("PATCH /orgs/{orgId}/service-accounts/{accountId}", "serviceaccounts:write", 200)
            .body(r#"{"description":"Neu"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/service-accounts/{accountId}", "serviceaccounts:write", 204)
            .but(Caller::Only, 403)
            .people_only(),
        r("POST /orgs/{orgId}/service-accounts/{accountId}/tokens", "serviceaccounts:write", 201)
            .body(r#"{"name":"Neu"}"#)
            .but(Caller::Only, 403)
            .people_only(),
        r("POST /orgs/{orgId}/service-accounts/{accountId}/tokens/{tokenId}/revoke", "serviceaccounts:write", 200)
            .but(Caller::Only, 403)
            .people_only(),
        // Only who holds all an admin does sees or changes how a directory manages members.
        r("GET /orgs/{orgId}/scim-token", "serviceaccounts:write users:write", 200)
            .but(Caller::Only, 403)
            .people_only(),
        r("POST /orgs/{orgId}/scim-token", "serviceaccounts:write users:write", 201)
            .body("{}")
            .but(Caller::Only, 403)
            .people_only(),
        r("DELETE /orgs/{orgId}/scim-token", "serviceaccounts:write users:write", 404)
            .but(Caller::Only, 403)
            .people_only(),
        r("GET /orgs/{orgId}/scim", "serviceaccounts:write users:write", 200)
            .but(Caller::Only, 403)
            .people_only(),
        r("PUT /orgs/{orgId}/scim", "serviceaccounts:write users:write", 200)
            .body(r#"{"enabled":false}"#)
            .but(Caller::Only, 403)
            .people_only(),
    ]
}

fn folders_and_dashboards() -> Vec<Row> {
    vec![
        r("GET /orgs/{orgId}/folders", "folders:read", 200),
        r("POST /orgs/{orgId}/folders", "folders:write", 201).body(r#"{"name":"Neuer Ordner"}"#),
        r("PATCH /orgs/{orgId}/folders/{folderId}", "folders:read=404 folders:write", 200)
            .body(r#"{"name":"Umbenannt","version":1}"#),
        // With what is inside it.
        r("DELETE /orgs/{orgId}/folders/{folderId}", "folders:read=404 folders:write", 204)
            .at("folderId", "emptyFolder"),
        r("POST /orgs/{orgId}/folders/{folderId}/restore", "folders:read=404 folders:write", 200)
            .at("folderId", "trashedFolder"),
        r("DELETE /orgs/{orgId}/folders/{folderId}/purge", "folders:read=404 folders:write", 204)
            .at("folderId", "trashedFolder"),
        r("PUT /orgs/{orgId}/folders/{folderId}/owner", "folders:read=404 folders:permissions folders:write", 200)
            .body(r#"{"ownerTeamId":null,"visibility":"shared"}"#)
            .people_only(),
        r("GET /orgs/{orgId}/dashboards", "dashboards:read", 200),
        r("GET /orgs/{orgId}/dashboards/counts", "dashboards:read", 200),
        // Whoever stores a query may run it.
        r("POST /orgs/{orgId}/dashboards", "dashboards:write datasources:query", 201)
            .body(r#"{"folderId":null,"model":<dashboardModel>}"#),
        r("POST /orgs/{orgId}/dashboards/validate", "member", 200).body(r#"{"model":<dashboardModel>}"#),
        r("POST /orgs/{orgId}/dashboards/import/grafana", "dashboards:write", 200)
            .body(r#"{"dashboard":{"title":"Aus einer Datei","schemaVersion":39,"panels":[]},"dryRun":true}"#),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/import-report", DASHBOARD, 200)
            .at("dashboardId", "importedDashboard"),
        r("GET /orgs/{orgId}/dashboards/by-uid/{uid}", DASHBOARD, 200).at("uid", "dashboardId"),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}", DASHBOARD, 200),
        // With a public link on it, only who may publish changes a dashboard.
        r("PUT /orgs/{orgId}/dashboards/{dashboardId}", "dashboards:read=404 dashboards:write dashboards:public", 200)
            .body(r#"{"model":<dashboardModel>,"version":1}"#),
        r("PUT /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}", DASHBOARD_WRITE, 200)
            .at("dashboardId", "plainDashboard")
            .body(r#"{"panel":<panelModel>,"version":1}"#),
        r("DELETE /orgs/{orgId}/dashboards/{dashboardId}", DASHBOARD_DELETE, 204),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/restore", DASHBOARD_DELETE, 200)
            .at("dashboardId", "trashedDashboard"),
        r("DELETE /orgs/{orgId}/dashboards/{dashboardId}/purge", DASHBOARD_DELETE, 204)
            .at("dashboardId", "trashedDashboard"),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/versions", DASHBOARD, 200),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/versions/{version}", DASHBOARD, 200),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/versions/{version}/restore", DASHBOARD_WRITE, 200)
            .at("dashboardId", "plainDashboard"),
        r(
            "PUT /orgs/{orgId}/dashboards/{dashboardId}/owner",
            "dashboards:read=404 dashboards:share dashboards:write folders:permissions",
            200,
        )
        .body(r#"{"ownerTeamId":null,"visibility":"shared"}"#)
        .people_only(),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/annotations", DASHBOARD, 200)
            .query("from=1799900000000&to=1800000000000"),
        r(
            "POST /orgs/{orgId}/dashboards/{dashboardId}/annotations",
            "dashboards:read=404 annotations:write|dashboards:write",
            201,
        )
        .body(r#"{"time":1799990000000,"text":"Neu"}"#),
        r(
            "PATCH /orgs/{orgId}/dashboards/{dashboardId}/annotations/{annotationId}",
            "dashboards:read=404 annotations:write|dashboards:write",
            200,
        )
        .body(r#"{"version":1,"text":"Anders"}"#),
        r(
            "DELETE /orgs/{orgId}/dashboards/{dashboardId}/annotations/{annotationId}",
            "dashboards:read=404 annotations:write|dashboards:write",
            204,
        ),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/comments", DASHBOARD, 200).people_only(),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/comments", "dashboards:read=404 comments:write", 201)
            .body(r#"{"text":"Neu"}"#)
            .people_only(),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}", DASHBOARD, 200).people_only(),
        // An empty text, refused after the rights; only who wrote a comment changes it
        // (server/tests/access/comments.rs).
        r(
            "PATCH /orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}",
            "dashboards:read=404 comments:write",
            422,
        )
        .body(r#"{"text":""}"#)
        .people_only(),
        // Someone else's; one's own needs only the read access.
        r(
            "DELETE /orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}",
            "dashboards:read=404 dashboards:write",
            200,
        )
        .people_only(),
        r(
            "POST /orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}/resolve",
            "dashboards:read=404 comments:write",
            200,
        )
        .people_only(),
        r(
            "POST /orgs/{orgId}/dashboards/{dashboardId}/comments/{commentId}/reopen",
            "dashboards:read=404 comments:write",
            200,
        )
        .people_only(),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/mentionable", "dashboards:read=404 comments:write", 200)
            .people_only(),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/annotation-queries/{queryId}/query", DASHBOARD, 200).body(RANGE),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/star", DASHBOARD, 200),
        r("PUT /orgs/{orgId}/dashboards/{dashboardId}/star", DASHBOARD, 204),
        // Taking away one's own star, pin or view needs nothing, and says nothing about the id.
        r("DELETE /orgs/{orgId}/dashboards/{dashboardId}/star", "member", 204),
        r("PUT /orgs/{orgId}/dashboards/{dashboardId}/pin", DASHBOARD, 204),
        r("DELETE /orgs/{orgId}/dashboards/{dashboardId}/pin", "member", 204),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/views", DASHBOARD, 204),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/view-state", DASHBOARD, 200)
            .at("panelId", "graphPanel"),
        r("PUT /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/view-state", DASHBOARD, 200)
            .at("panelId", "graphPanel")
            .body(r#"{"pinned":["Kunde:1"],"positions":[]}"#),
        r("DELETE /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/view-state", "member", 204)
            .at("panelId", "graphPanel"),
        r("GET /orgs/{orgId}/graph/limits", "member", 200),
        r("GET /orgs/{orgId}/library-panels", "dashboards:read", 200),
        r("POST /orgs/{orgId}/library-panels", "dashboards:write datasources:query", 201)
            .body(r#"{"name":"Neu","model":<libraryModel>}"#),
        r("GET /orgs/{orgId}/library-panels/{libraryPanelId}", DASHBOARD, 200),
        r("PUT /orgs/{orgId}/library-panels/{libraryPanelId}", DASHBOARD_WRITE, 200)
            .body(r#"{"version":1,"name":"Umbenannt","model":<libraryModel>}"#),
        r("DELETE /orgs/{orgId}/library-panels/{libraryPanelId}", DASHBOARD_DELETE, 204),
        r("GET /orgs/{orgId}/library-panels/{libraryPanelId}/uses", DASHBOARD, 200),
        r("GET /orgs/{orgId}/playlists", "dashboards:read", 200),
        r("POST /orgs/{orgId}/playlists", "dashboards:write", 201)
            .body(r#"{"name":"Neu","intervalSeconds":60,"items":[]}"#),
        r("GET /orgs/{orgId}/playlists/{playlistId}", "dashboards:read", 200),
        r("PUT /orgs/{orgId}/playlists/{playlistId}", "dashboards:write", 200)
            .body(r#"{"version":1,"name":"Neu","intervalSeconds":60,"items":[]}"#),
        r("DELETE /orgs/{orgId}/playlists/{playlistId}", "dashboards:write", 204),
        r("GET /orgs/{orgId}/playlists/{playlistId}/play", "dashboards:read", 200),
    ]
}

/// Saved analyses and explorations.
fn analyses() -> Vec<Row> {
    vec![
        r("GET /orgs/{orgId}/analyses", "analyses:read", 200),
        r("GET /orgs/{orgId}/analyses/counts", "analyses:read", 200),
        r("POST /orgs/{orgId}/analyses", "analyses:write datasources:query", 201).body(r#"{"model":<analysisModel>}"#),
        r("GET /orgs/{orgId}/analyses/{analysisId}", ANALYSIS, 200),
        r("PUT /orgs/{orgId}/analyses/{analysisId}", ANALYSIS_WRITE, 200)
            .body(r#"{"model":<analysisModel>,"version":1}"#),
        r("DELETE /orgs/{orgId}/analyses/{analysisId}", ANALYSIS_WRITE, 204),
        r("POST /orgs/{orgId}/analyses/{analysisId}/restore", ANALYSIS_WRITE, 200).at("analysisId", "trashedAnalysis"),
        r("DELETE /orgs/{orgId}/analyses/{analysisId}/purge", "analyses:read=404 analyses:write dashboards:share", 204)
            .at("analysisId", "trashedAnalysis"),
        r(
            "PUT /orgs/{orgId}/analyses/{analysisId}/owner",
            "analyses:read=404 dashboards:share analyses:write folders:permissions",
            200,
        )
        .body(r#"{"ownerTeamId":null,"visibility":"shared"}"#)
        .people_only(),
        r("GET /orgs/{orgId}/analyses/{analysisId}/uses", ANALYSIS, 200),
        r("POST /orgs/{orgId}/analyses/{analysisId}/opens", ANALYSIS, 204),
        r("PUT /orgs/{orgId}/analyses/{analysisId}/star", ANALYSIS, 204),
        // As for dashboards: needs nothing, and says nothing about the id.
        r("DELETE /orgs/{orgId}/analyses/{analysisId}/star", "member", 204),
        r("GET /orgs/{orgId}/analyses/{analysisId}/versions", ANALYSIS, 200),
        r("GET /orgs/{orgId}/analyses/{analysisId}/versions/{version}", ANALYSIS, 200),
        r("POST /orgs/{orgId}/analyses/{analysisId}/versions/{version}/restore", ANALYSIS_WRITE, 200),
        // Readers run stored queries without a right on the source.
        r("POST /orgs/{orgId}/analyses/{analysisId}/query", ANALYSIS, 200).body(RANGE),
        // The source of the tests has neither: refused after the check of the rights.
        r("POST /orgs/{orgId}/analyses/{analysisId}/distribution", ANALYSIS, 422)
            .body(r#"{"refId":"A","timeRange":{"from":1799990000000,"to":1800000000000},"path":["region"]}"#),
        r("POST /orgs/{orgId}/analyses/{analysisId}/parameters/{name}/choices", ANALYSIS, 422)
            .at("analysisId", "templateId")
            .at("name", "parameterName")
            .body("{}"),
        r("POST /orgs/{orgId}/analyses/{analysisId}/exploration/steps/{index}", ANALYSIS, 200)
            .at("analysisId", "explorationId")
            .body(RANGE),
        r("GET /orgs/{orgId}/analyses/{analysisId}/notes", ANALYSIS, 200).at("analysisId", "explorationId"),
        r("POST /orgs/{orgId}/analyses/{analysisId}/notes", ANALYSIS_WRITE, 201)
            .at("analysisId", "explorationId")
            .body(r#"{"node":{"label":"Kunde","key":"kundennr","value":"K-1003"},"text":"Neu"}"#),
        r("POST /orgs/{orgId}/analyses/{analysisId}/notes/copy", ANALYSIS_WRITE, 200)
            .at("analysisId", "explorationId")
            .body(r#"{"from":"<otherExploration>"}"#),
        // A note is changed by its author only, here the owner.
        r("PUT /orgs/{orgId}/analyses/{analysisId}/notes/{noteId}", ANALYSIS_WRITE, 403)
            .at("analysisId", "explorationId")
            .body(r#"{"text":"Anders","version":1}"#)
            .but(Caller::Owner, 200),
        r("DELETE /orgs/{orgId}/analyses/{analysisId}/notes/{noteId}", ANALYSIS_WRITE, 204)
            .at("analysisId", "explorationId"),
        r("GET /orgs/{orgId}/analyses/{analysisId}/snapshots", ANALYSIS, 200).at("analysisId", "explorationId"),
        // Its source answers nothing, so there is no graph to keep.
        r("POST /orgs/{orgId}/analyses/{analysisId}/snapshots", "analyses:read=404 dashboards:share", 422)
            .at("analysisId", "explorationId")
            .body(r#"{"title":"Neu","timeRange":{"from":1799990000000,"to":1800000000000}}"#),
        r("GET /orgs/{orgId}/analyses/{analysisId}/snapshots/{snapshotId}", ANALYSIS, 200)
            .at("analysisId", "explorationId")
            .at("snapshotId", "explorationSnapshot"),
        // A public one goes like it is revoked: by its maker or who manages the shares.
        r("DELETE /orgs/{orgId}/analyses/{analysisId}/snapshots/{snapshotId}", "analyses:read=404 org:write", 204)
            .at("analysisId", "explorationId")
            .at("snapshotId", "explorationSnapshot"),
    ]
}

/// Links and snapshots. Their maker, or who holds `org:write`, manages them; here the owner made
/// them all.
fn sharing() -> Vec<Row> {
    const EXPIRY: &str = r#"{"expiresAt":<inTenDays>}"#;
    vec![
        r("GET /orgs/{orgId}/sharing", "member", 200),
        r(
            "POST /orgs/{orgId}/dashboards/{dashboardId}/public-links",
            "dashboards:public dashboards:read=404 datasources:query",
            201,
        )
        .body("{}")
        .people_only(),
        r("GET /orgs/{orgId}/public-links", "member", 200),
        r("PATCH /orgs/{orgId}/public-links/{linkId}", "org:write=404", 200).body(EXPIRY).people_only(),
        r("POST /orgs/{orgId}/public-links/{linkId}/revoke", "org:write=404", 204),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/snapshots", DASHBOARD_SHARE, 201).body(RANGE),
        r("GET /orgs/{orgId}/dashboards/{dashboardId}/snapshots", DASHBOARD, 200),
        r("GET /orgs/{orgId}/snapshots", "member", 200),
        r("GET /orgs/{orgId}/snapshots/{snapshotId}", DASHBOARD, 200),
        r("PATCH /orgs/{orgId}/snapshots/{snapshotId}", "org:write", 200).body(EXPIRY).people_only(),
        r("POST /orgs/{orgId}/snapshots/{snapshotId}/revoke", "org:write", 204),
        r(
            "POST /orgs/{orgId}/analyses/{analysisId}/public-links",
            "analyses:read=404 dashboards:public datasources:query",
            201,
        )
        .at("analysisId", "explorationId")
        .body("{}")
        .people_only(),
        r("GET /orgs/{orgId}/exploration-links", "member", 200),
        r("PATCH /orgs/{orgId}/exploration-links/{linkId}", "org:write=404", 200)
            .at("linkId", "explorationLink")
            .body(EXPIRY)
            .people_only(),
        r("POST /orgs/{orgId}/exploration-links/{linkId}/revoke", "org:write=404", 204).at("linkId", "explorationLink"),
        r("GET /orgs/{orgId}/exploration-snapshots", "member", 200),
        r("PATCH /orgs/{orgId}/exploration-snapshots/{snapshotId}", "org:write=404", 200)
            .at("snapshotId", "explorationSnapshot")
            .body(EXPIRY)
            .people_only(),
        r("POST /orgs/{orgId}/exploration-snapshots/{snapshotId}/revoke", "org:write=404", 204)
            .at("snapshotId", "explorationSnapshot"),
    ]
}

fn sources_and_queries() -> Vec<Row> {
    const FREE: &str = r#"{"queries":[{"refId":"A","datasourceId":"<datasourceId>","query":{"sql":"SELECT 1 AS freieabfrage"}}],"timeRange":{"from":1799990000000,"to":1800000000000}}"#;
    vec![
        r("GET /orgs/{orgId}/datasource-kinds", "member", 200),
        r("GET /orgs/{orgId}/datasources", "member", 200),
        r("GET /orgs/{orgId}/datasources/status", "member", 200),
        r("POST /orgs/{orgId}/datasources", "datasources:write", 201).body(
            r#"{"name":"Neue Quelle","kind":"neo4j","settings":{"host":"127.0.0.1","port":1},"secrets":{"password":"kalzit-test-1"}}"#,
        ),
        r("POST /orgs/{orgId}/datasources/sample", "datasources:write", 201).body(r#"{"name":"Beispiel"}"#),
        r("POST /orgs/{orgId}/datasources/test", "datasources:write", 200).body(
            r#"{"kind":"neo4j","settings":{"host":"127.0.0.1","port":1},"secrets":{"password":"kalzit-test-1"}}"#,
        ),
        r("POST /orgs/{orgId}/datasources/bulk", SOURCE_WRITE, 200)
            .body(r#"{"action":"delete","ids":["<quietSource>"]}"#),
        r("GET /orgs/{orgId}/datasources/{datasourceId}", SOURCE_READ, 200).at("datasourceId", "quietSource"),
        r("PATCH /orgs/{orgId}/datasources/{datasourceId}", SOURCE_WRITE, 200)
            .at("datasourceId", "quietSource")
            .body(r#"{"name":"Umbenannt"}"#),
        r("DELETE /orgs/{orgId}/datasources/{datasourceId}", SOURCE_WRITE, 204).at("datasourceId", "quietSource"),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/restore", SOURCE_WRITE, 200)
            .at("datasourceId", "trashedSource"),
        r("PUT /orgs/{orgId}/datasources/{datasourceId}/default", SOURCE_WRITE, 200).body(r#"{"default":true}"#),
        r("DELETE /orgs/{orgId}/datasources/{datasourceId}/purge", SOURCE_WRITE, 204)
            .at("datasourceId", "trashedSource"),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/health", SOURCE_QUERY, 200),
        r("GET /orgs/{orgId}/datasources/{datasourceId}/schema", SOURCE_QUERY, 200),
        // Nothing listens at this source's address: whoever may ask it hears so.
        r("GET /orgs/{orgId}/datasources/{datasourceId}/graph-schema", SOURCE_QUERY, 502)
            .at("datasourceId", "graphSource"),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/graph-schema/count", SOURCE_QUERY, 502)
            .at("datasourceId", "graphSource")
            .body(r#"{"label":"Kunde"}"#),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/plan", SOURCE_QUERY, 422)
            .at("datasourceId", "graphSource")
            .body(r#"{"query":{"gsql":"INTERPRET QUERY () FOR GRAPH kunden { PRINT 1; }"},"mode":"explain"}"#),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/patterns/compile", SOURCE_QUERY, 200)
            .at("datasourceId", "graphSource")
            .body(r#"{"pattern":{"nodes":[{"id":"a","labels":["Kunde"]}]}}"#),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/patterns/parse", SOURCE_QUERY, 200)
            .at("datasourceId", "graphSource")
            .body(r#"{"text":"MATCH (a:Kunde) RETURN a"}"#),
        r("GET /orgs/{orgId}/datasources/{datasourceId}/tigergraph/algorithms", SOURCE_READ, 502)
            .at("datasourceId", "tigerSource"),
        r("POST /orgs/{orgId}/datasources/{datasourceId}/tigergraph/algorithms", SOURCE_WRITE, 502)
            .at("datasourceId", "tigerSource")
            .body(r#"{"checksum":"0"}"#),
        r("DELETE /orgs/{orgId}/datasources/{datasourceId}/tigergraph/algorithms", SOURCE_WRITE, 502)
            .at("datasourceId", "tigerSource")
            .body(r#"{"checksum":"0"}"#),
        r("GET /orgs/{orgId}/datasources/{datasourceId}/usage", SOURCE_READ, 200),
        r(
            "GET /orgs/{orgId}/datasources/{datasourceId}/history",
            "datasources:read|datasources:query=404 datasources:write|audit:read",
            200,
        ),
        r("GET /orgs/{orgId}/datasources/{datasourceId}/alerting", SOURCE_READ, 200),
        r("PUT /orgs/{orgId}/datasources/{datasourceId}/alerting", SOURCE_WRITE, 200).body(r#"{"enabled":true}"#),
        r("GET /orgs/{orgId}/datasources/{datasourceId}/ai-access", SOURCE_READ, 200),
        r("PUT /orgs/{orgId}/datasources/{datasourceId}/ai-access", SOURCE_WRITE, 200).body(r#"{"readable":true}"#),
        // Each query of a request answers by itself: 200 with a refusal in place of the result for
        // who may not query the source (`word::FREE` stands in the result).
        r("POST /orgs/{orgId}/query", "member", 200).body(FREE),
        r("POST /orgs/{orgId}/query/stream", "member", 200).body(
            r#"{"queries":[{"refId":"A","datasourceId":"<graphSource>","query":{"gsql":"INTERPRET QUERY () FOR GRAPH kunden { PRINT 1; }"}}],"timeRange":{"from":1799990000000,"to":1800000000000}}"#,
        ),
        r("POST /orgs/{orgId}/query/variable-options", SOURCE_QUERY, 200).body(
            r#"{"variable":{"name":"ort","type":"query","datasourceId":"<datasourceId>","query":{"sql":"SELECT region FROM orders"}},"timeRange":{"from":1799990000000,"to":1800000000000}}"#,
        ),
        r("POST /orgs/{orgId}/query/distribution", SOURCE_QUERY, 422).body(
            r#"{"datasourceId":"<datasourceId>","query":{"sql":"SELECT region FROM orders"},"timeRange":{"from":1799990000000,"to":1800000000000},"path":["region"]}"#,
        ),
        // Readers of a dashboard run its stored queries without a right on the source.
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/query", DASHBOARD, 200).body(RANGE),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/query/stream", DASHBOARD, 200)
            .at("panelId", "graphPanel")
            .body(RANGE),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/distribution", DASHBOARD, 422).body(
            r#"{"refId":"A","timeRange":{"from":1799990000000,"to":1800000000000},"path":["region"]}"#,
        ),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/variables/{name}/options", DASHBOARD, 200)
            .at("name", "variableName")
            .body(RANGE),
        r("POST /orgs/{orgId}/export", "data:export datasources:query", 200).body(
            r#"{"queries":[{"refId":"A","datasourceId":"<datasourceId>","query":{"sql":"SELECT 1 AS eins"}}],"timeRange":{"from":1799990000000,"to":1800000000000},"format":"csv","language":"de"}"#,
        ),
        r(
            "POST /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/export",
            "data:export dashboards:read=404",
            200,
        )
        .body(r#"{"timeRange":{"from":1799990000000,"to":1800000000000},"format":"csv","language":"de"}"#),
        // Steps on a graph the caller sent along; no source is asked.
        r("POST /orgs/{orgId}/graph/actions", "member", 200).body(
            r#"{"graph":{"nodes":[],"edges":[],"schema":{"labels":[],"edgeTypes":[],"propertyKeys":{}}},"steps":[{"id":"grad","type":"degree","frame":"A"}]}"#,
        ),
        r("GET /orgs/{orgId}/graph/results/{resultId}", "holder", 200),
        r("DELETE /orgs/{orgId}/graph/results/{resultId}", "holder", 204),
        r("POST /orgs/{orgId}/graph/results/{resultId}/summary", "holder", 200).body("{}"),
        r("POST /orgs/{orgId}/graph/results/{resultId}/open", "holder", 200).body(r#"{"ids":["Kunde:1"]}"#),
        r("POST /orgs/{orgId}/graph/results/{resultId}/search", "holder", 200).body(r#"{"text":"Kunde"}"#),
        r("POST /orgs/{orgId}/graph/results/{resultId}/rows", "holder", 200)
            .body(r#"{"table":"nodes","offset":0,"limit":1}"#),
        r("POST /orgs/{orgId}/graph/results/{resultId}/distribution", "holder", 200).body("{}"),
        r("POST /orgs/{orgId}/graph/results/{resultId}/export", "holder data:export", 200).body(r#"{"format":"json"}"#),
        r("GET /orgs/{orgId}/explore/history", "member", 200),
        r("DELETE /orgs/{orgId}/explore/history", "member", 204),
        r("DELETE /orgs/{orgId}/explore/history/{entryId}", "holder", 204),
    ]
}

/// AI without a provider that works, and apps: one app plugin is installed.
fn ai_and_plugins() -> Vec<Row> {
    const DRAFT: &str = r#"{"kind":"openai","baseUrl":"http://127.0.0.1:9/v1","model":"test"}"#;
    const NEW: &str =
        r#"{"name":"Neu","kind":"openai","baseUrl":"http://127.0.0.1:9/v1","model":"test","verify":false}"#;
    vec![
        r("GET /orgs/{orgId}/ai/status", "member", 200),
        r("GET /orgs/{orgId}/ai/providers", "settings:read", 200),
        r("POST /orgs/{orgId}/ai/providers", "settings:write", 201).body(NEW),
        r("PATCH /orgs/{orgId}/ai/providers/{providerId}", "settings:write", 200)
            .body(r#"{"name":"Umbenannt","expectedUpdatedAt":0,"verify":false}"#),
        r("DELETE /orgs/{orgId}/ai/providers/{providerId}", "settings:write", 204),
        r("POST /orgs/{orgId}/ai/providers/{providerId}/test", "settings:write", 200),
        r("POST /orgs/{orgId}/ai/provider-test", "settings:write", 200).body(DRAFT),
        r("GET /orgs/{orgId}/ai/usage", "settings:read", 200),
        r("GET /orgs/{orgId}/ai/datasources", "member", 200),
        r("POST /orgs/{orgId}/ai/notice", "member", 409).body(r#"{"providerId":"<unknown>"}"#),
        r("POST /orgs/{orgId}/ai/explain", SOURCE_QUERY, 409)
            .body(r#"{"datasourceId":"<datasourceId>","query":{"sql":"SELECT 1"}}"#),
        r("POST /orgs/{orgId}/ai/draft", SOURCE_QUERY, 409)
            .body(r#"{"datasourceId":"<datasourceId>","request":"Umsatz"}"#),
        r("POST /orgs/{orgId}/ai/summarize", SOURCE_QUERY, 409).body(
            r#"{"query":{"refId":"A","datasourceId":"<datasourceId>","query":{"sql":"SELECT 1"}},"timeRange":{"from":1799990000000,"to":1800000000000}}"#,
        ),
        r("POST /orgs/{orgId}/dashboards/{dashboardId}/panels/{panelId}/ai/summarize", DASHBOARD, 409).body(RANGE),
        r("GET /orgs/{orgId}/ai/chats", "member", 200),
        r("POST /orgs/{orgId}/ai/chats", "member", 409).body("{}"),
        r("DELETE /orgs/{orgId}/ai/chats", "member", 204),
        r("GET /orgs/{orgId}/ai/chats/{chatId}", "holder", 200),
        r("DELETE /orgs/{orgId}/ai/chats/{chatId}", "holder", 204),
        r("POST /orgs/{orgId}/ai/chats/{chatId}/messages", "holder", 409).body(r#"{"text":"Hallo"}"#),
        r("PUT /orgs/{orgId}/ai/chats/{chatId}/messages/{seq}/feedback", "holder", 204)
            .body(r#"{"rating":"helpful"}"#),
        r("POST /orgs/{orgId}/ai/chats/{chatId}/messages/{seq}/query", "holder", 409)
            .body(r#"{"callId":"call_1","query":{"sql":"SELECT 1"}}"#),
        r("GET /orgs/{orgId}/panel-plugins", "member", 200),
        r("GET /orgs/{orgId}/panel-plugins/{pluginId}/frame", "dashboards:write", 404).at("pluginId", "unknown"),
        r("GET /orgs/{orgId}/apps", "member", 200),
        r("GET /orgs/{orgId}/apps/{pluginId}/pages/{pageId}/frame", "member", 200),
        r("GET /orgs/{orgId}/apps/{pluginId}/storage", "member", 200),
        r("GET /orgs/{orgId}/apps/{pluginId}/storage/{key}", "member", 200).at("key", "storageKey"),
        r("PUT /orgs/{orgId}/apps/{pluginId}/storage/{key}", "member", 204)
            .at("key", "storageKey")
            .body(r#"{"value":{"neu":true}}"#),
        r("DELETE /orgs/{orgId}/apps/{pluginId}/storage/{key}", "member", 204).at("key", "storageKey"),
        r("GET /orgs/{orgId}/app-settings", "plugins:configure", 200),
        r("PUT /orgs/{orgId}/app-settings/{pluginId}", "plugins:configure", 200).body(r#"{"minRole":"editor"}"#),
        r("GET /orgs/{orgId}/plugins", "plugins:configure", 200),
        r("PUT /orgs/{orgId}/plugins/{pluginId}/block", "plugins:configure", 204),
        r("DELETE /orgs/{orgId}/plugins/{pluginId}/block", "plugins:configure", 204),
    ]
}

fn alerting() -> Vec<Row> {
    const HOOK: &str = r#"{"name":"Neu","kind":"webhook","language":"de","url":"http://127.0.0.1:9/neu"}"#;
    const JIRA: &str = r#"{"jira":{"deployment":"datacenter","url":"http://127.0.0.1:9","project":"OPS","issueType":"10004","summary":"{group}","onResolve":"comment"},"token":"geheim"}"#;
    vec![
        r("GET /orgs/{orgId}/alerting/status", "alerts:read", 200),
        r("GET /orgs/{orgId}/alerting/datasources", "alerts:read", 200),
        r("GET /orgs/{orgId}/alerting/rules", "alerts:read", 200),
        // A rule runs its query on its own, so whoever writes it may query the source.
        r("POST /orgs/{orgId}/alerting/rules", "alerts:write datasources:query", 201).body("<alertRule>"),
        r("POST /orgs/{orgId}/alerting/rules/preview", "alerts:write datasources:query", 200).body("<alertPreview>"),
        r("GET /orgs/{orgId}/alerting/rules/{ruleId}", "alerts:read", 200),
        r("PUT /orgs/{orgId}/alerting/rules/{ruleId}", "alerts:write datasources:query", 200).body("<alertChange>"),
        r("DELETE /orgs/{orgId}/alerting/rules/{ruleId}", "alerts:write datasources:query", 204),
        r("POST /orgs/{orgId}/alerting/rules/{ruleId}/pause", "alerts:write datasources:query", 200),
        r("POST /orgs/{orgId}/alerting/rules/{ruleId}/resume", "alerts:write datasources:query", 200),
        r("POST /orgs/{orgId}/alerting/contact-points/jira/check", "alerts:contacts", 200).body(JIRA),
        r("POST /orgs/{orgId}/alerting/contact-points/jira/lookup", "alerts:contacts", 422)
            .body(r#"{"jira":{"deployment":"datacenter","url":"http://127.0.0.1:9"}}"#),
        r("GET /orgs/{orgId}/alerting/contact-points", "alerts:read", 200),
        r("POST /orgs/{orgId}/alerting/contact-points", "alerts:contacts", 201).body(HOOK),
        r("GET /orgs/{orgId}/alerting/contact-points/{contactPointId}", "alerts:read", 200),
        r("PUT /orgs/{orgId}/alerting/contact-points/{contactPointId}", "alerts:contacts", 200).body(
            r#"{"name":"Neu","kind":"webhook","language":"de","url":"http://127.0.0.1:9/neu","version":1}"#,
        ),
        r("DELETE /orgs/{orgId}/alerting/contact-points/{contactPointId}", "alerts:contacts", 204)
            .at("contactPointId", "freeContact"),
        r("POST /orgs/{orgId}/alerting/contact-points/test", "alerts:contacts", 200).body(
            r#"{"contactPoint":{"name":"Neu","kind":"webhook","language":"de","url":"http://127.0.0.1:9/neu"}}"#,
        ),
        r("POST /orgs/{orgId}/alerting/contact-points/{contactPointId}/secret", "alerts:contacts", 200),
        r("POST /orgs/{orgId}/alerting/contact-points/{contactPointId}/test", "alerts:contacts", 200),
        r("GET /orgs/{orgId}/alerting/policies", "alerts:read", 200),
        r("POST /orgs/{orgId}/alerting/policies", "alerts:contacts", 201).body(
            r#"{"parentId":"<rootPolicy>","name":"Neu","matchers":[{"label":"team","op":"=","value":"neu"}]}"#,
        ),
        r("POST /orgs/{orgId}/alerting/policies/route", "alerts:read", 200).body(r#"{"labels":[{"team":"lager"}]}"#),
        r("GET /orgs/{orgId}/alerting/policies/{policyId}", "alerts:read", 200),
        r("PUT /orgs/{orgId}/alerting/policies/{policyId}", "alerts:contacts", 200).body(
            r#"{"name":"Anders","matchers":[{"label":"team","op":"=","value":"neu"}],"version":1}"#,
        ),
        r("DELETE /orgs/{orgId}/alerting/policies/{policyId}", "alerts:contacts", 204),
        r("POST /orgs/{orgId}/alerting/policies/{policyId}/move", "alerts:contacts", 200)
            .body(r#"{"parentId":"<rootPolicy>","position":0}"#),
        r("GET /orgs/{orgId}/alerting/groups", "alerts:read", 200),
        r("GET /orgs/{orgId}/alerting/panels", "alerts:read dashboards:read=404", 200)
            .query("dashboardId=<dashboardId>"),
        r("GET /orgs/{orgId}/alerting/silences", "alerts:read", 200),
        r("POST /orgs/{orgId}/alerting/silences", "alerts:write", 201).body(
            r#"{"matchers":[{"label":"team","op":"=","value":"lager"}],"startsAt":<now>,"endsAt":<inTenDays>,"comment":"Umbau"}"#,
        ),
        r("POST /orgs/{orgId}/alerting/silences/preview", "alerts:write", 200)
            .body(r#"{"matchers":[{"label":"team","op":"=","value":"lager"}]}"#),
        r("POST /orgs/{orgId}/alerting/silences/{silenceId}/expire", "alerts:write", 200),
        r("GET /orgs/{orgId}/alerting/history", "alerts:read", 200),
    ]
}

/// A report is changed by its maker (here the owner) or whoever holds `org:write`.
fn reports_and_provisioning() -> Vec<Row> {
    const VERSION: &str = r#"{"version":1}"#;
    const READ: &str = "reports:read dashboards:read=404";
    const CHANGE: &str = "reports:write dashboards:read=404 org:write";
    // The report has a CSV file, which only who may export sets up.
    const CHANGE_CSV: &str = "reports:write dashboards:read=404 org:write data:export";
    const SET: &str = r#"{"files":[]}"#;
    vec![
        r("GET /orgs/{orgId}/reports", "reports:read", 200),
        r("GET /orgs/{orgId}/reports/status", "reports:read", 200),
        r("POST /orgs/{orgId}/reports", "reports:write dashboards:read=422 data:export", 201).body("<reportInput>"),
        r("POST /orgs/{orgId}/reports/preview", "reports:write dashboards:read=422 data:export", 200)
            .body("<reportInput>"),
        // Only a preview the caller had drawn a moment ago is there, and only for them.
        r("GET /orgs/{orgId}/reports/preview/{fileId}", "reports:write", 404).at("fileId", "unknown"),
        r("GET /orgs/{orgId}/reports/{reportId}", READ, 200),
        r("PUT /orgs/{orgId}/reports/{reportId}", CHANGE_CSV, 200).body("<reportChange>"),
        r("DELETE /orgs/{orgId}/reports/{reportId}", CHANGE, 204),
        // No mail server is set up.
        r("POST /orgs/{orgId}/reports/{reportId}/send", CHANGE, 409),
        r("POST /orgs/{orgId}/reports/{reportId}/test", CHANGE, 409),
        // Every editor may stop a report.
        r("POST /orgs/{orgId}/reports/{reportId}/pause", "reports:write dashboards:read=404", 200).body(VERSION),
        r("POST /orgs/{orgId}/reports/{reportId}/resume", CHANGE, 200).body(VERSION),
        r("POST /orgs/{orgId}/reports/{reportId}/takeover", "reports:write dashboards:read=404 data:export", 409)
            .body(VERSION),
        r("GET /orgs/{orgId}/reports/{reportId}/runs", READ, 200),
        r("GET /orgs/{orgId}/provisioning/resources", "provisioning:read", 200),
        r("POST /orgs/{orgId}/provisioning/plan", "provisioning:read", 200).body(SET),
        r("POST /orgs/{orgId}/provisioning/apply", "provisioning:write", 200).body(SET),
        r("GET /orgs/{orgId}/provisioning/export", "provisioning:read", 200),
        // A managed role: unknown to who may not read roles.
        r("POST /orgs/{orgId}/provisioning/resources/{kind}/{uid}/unlock", "provisioning:write roles:read=404", 200)
            .at("kind", "provisionedKind")
            .at("uid", "provisionedRole"),
    ]
}

/// The server's administration: server admins only, whatever role someone has anywhere.
fn server() -> Vec<Row> {
    const A: &str = "server admin";
    vec![
        r("GET /admin/acme", A, 200),
        r("PUT /admin/acme", A, 422).body(r#"{"settings":{"enabled":true},"version":0}"#),
        r("POST /admin/acme/test", A, 422).body(r#"{"settings":{"enabled":true}}"#),
        r("POST /admin/acme/renew", A, 409),
        r("GET /admin/users", A, 200),
        r("POST /admin/users", A, 201).body(r#"{"name":"Neu","email":"neu@example.de","password":"Lang genug 2026!"}"#),
        r("GET /admin/users/{userId}", A, 200),
        r("PATCH /admin/users/{userId}", A, 200).body(r#"{"name":"Umbenannt"}"#),
        r("DELETE /admin/users/{userId}/picture", A, 204),
        r("GET /admin/users/{userId}/deletion", A, 200),
        r("DELETE /admin/users/{userId}", A, 204).body(r#"{"email":"<memberEmail>"}"#),
        r("POST /admin/users/{userId}/email", A, 409).body(r#"{"email":"anders@example.de"}"#),
        r("DELETE /admin/users/{userId}/email", A, 200),
        r("GET /admin/users/{userId}/sessions", A, 200),
        r("DELETE /admin/users/{userId}/sessions", A, 200),
        r("DELETE /admin/users/{userId}/sessions/{sessionId}", A, 204).at("sessionId", "memberSession"),
        r("GET /admin/users/{userId}/sign-ins", A, 200),
        r("POST /admin/users/{userId}/second-factor/reset", A, 200).body("{}"),
        r("GET /admin/orgs", A, 200),
        r("POST /admin/orgs", A, 201).body(r#"{"name":"Dritte GmbH","ownerUserId":"<memberId>"}"#),
        r("GET /admin/orgs/{orgId}", A, 200),
        r("PATCH /admin/orgs/{orgId}", A, 200).body(r#"{"name":"Umbenannt"}"#),
        r("DELETE /admin/orgs/{orgId}", A, 204).body(r#"{"name":"<orgName>"}"#),
        r("GET /admin/orgs/{orgId}/deletion", A, 200),
        r("POST /admin/orgs/{orgId}/restore", A, 200).at("orgId", "trashedOrg"),
        r("GET /admin/orgs/{orgId}/quotas", A, 200),
        r("PUT /admin/orgs/{orgId}/quotas", A, 200).body(r#"{"quotas":[{"kind":"dashboards","max":50}]}"#),
        r("PATCH /admin/orgs/{orgId}/sign-in-rules", A, 200).body(r#"{"twoFactorRequired":"inherit"}"#),
        r("GET /admin/orgs/{orgId}/team-groups", A, 200),
        r("PUT /admin/orgs/{orgId}/team-groups", A, 200).body(r#"{"providerIds":[]}"#),
        r("GET /admin/settings", A, 200),
        r("GET /admin/settings/export", A, 200),
        r("POST /admin/settings/import/preview", A, 422).body(r#"{"document":{}}"#),
        r("POST /admin/settings/batch", A, 200)
            .body(r#"{"changes":[{"key":"<settingKey>","value":"sunday","version":0}]}"#),
        r("PATCH /admin/settings/{key}", A, 200).at("key", "settingKey").body(r#"{"value":"monday","version":0}"#),
        r("GET /admin/ai/providers", A, 200),
        r("POST /admin/ai/providers", A, 201)
            .body(r#"{"name":"Neu","kind":"openai","baseUrl":"http://127.0.0.1:9/v1","model":"test","verify":false}"#),
        r("PATCH /admin/ai/providers/{providerId}", A, 200)
            .at("providerId", "serverProvider")
            .body(r#"{"name":"Umbenannt","expectedUpdatedAt":0,"verify":false}"#),
        r("DELETE /admin/ai/providers/{providerId}", A, 204).at("providerId", "serverProvider"),
        r("POST /admin/ai/providers/{providerId}/test", A, 200).at("providerId", "serverProvider"),
        r("POST /admin/ai/provider-test", A, 200)
            .body(r#"{"kind":"openai","baseUrl":"http://127.0.0.1:9/v1","model":"test"}"#),
        r("GET /admin/ai/overview", A, 200),
        r("GET /admin/ai/usage", A, 200),
        r("GET /admin/audit", A, 200),
        r("POST /admin/audit/export", A, 200).body(r#"{"format":"json"}"#),
        r("GET /admin/backups", A, 200),
        r("PUT /admin/backups/target", A, 422).body("{}"),
        r("POST /admin/backups/target/test", A, 409).body("{}"),
        r("POST /admin/backups/run", A, 409),
        r("GET /admin/backups/runs", A, 200),
        r("PUT /admin/branding/logo", A, 422).body(r#"{"contentType":"image/png","data":"AAAA"}"#),
        r("DELETE /admin/branding/logo", A, 404),
        r("POST /admin/branding/logo/restore", A, 404),
        r("GET /admin/branding/sign-in-picture", A, 200),
        r("PUT /admin/branding/sign-in-picture", A, 422).body(r#"{"data":"AAAA"}"#),
        r("DELETE /admin/branding/sign-in-picture", A, 404),
        r("POST /admin/branding/sign-in-picture/restore", A, 404),
        r("GET /admin/pages", A, 200),
        r("PUT /admin/pages/{slug}", A, 422).at("slug", "unknown").body("{}"),
        r("DELETE /admin/pages/{slug}", A, 404).at("slug", "unknown"),
        r("GET /admin/instances", A, 200),
        r("GET /admin/mail", A, 200),
        r("PUT /admin/mail", A, 200).body(r#"{"settings":null,"version":0}"#),
        r("POST /admin/mail/test", A, 409).body(r#"{"to":"neu@example.de"}"#),
        r("GET /admin/map", A, 200),
        r("PUT /admin/map", A, 422).body("{}"),
        r("PUT /admin/map/enabled", A, 409).body(r#"{"enabled":true,"version":0}"#),
        r("POST /admin/map/test", A, 422).body("{}"),
        r("GET /admin/network", A, 200),
        r("POST /admin/network/test", A, 422).body("{}"),
        r("POST /admin/network/profiles", A, 201).body(r#"{"name":"Neu","mode":"direct"}"#),
        r("PUT /admin/network/profiles/{id}", A, 200)
            .at("id", "networkProfile")
            .body(r#"{"name":"Umbenannt","mode":"direct"}"#),
        r("DELETE /admin/network/profiles/{id}", A, 204).at("id", "networkProfile"),
        r("PUT /admin/network/profiles/{id}/release", A, 200).at("id", "networkProfile").body(r#"{"shared":"all"}"#),
        r("PUT /admin/network/routes/{route}", A, 200)
            .at("route", "networkRoute")
            .body(r#"{"profile":"<networkProfile>"}"#),
        r("DELETE /admin/network/routes/{route}", A, 200).at("route", "networkRoute"),
        r("GET /admin/network/proxy-password", A, 200),
        r("PUT /admin/network/proxy-password", A, 200).body("{}"),
        r("GET /admin/plugins", A, 200),
        r("POST /admin/plugins", A, 422).body("{}"),
        r("GET /admin/plugins/{pluginId}", A, 200),
        r("DELETE /admin/plugins/{pluginId}", A, 404).at("pluginId", "unknown"),
        r("POST /admin/plugins/{pluginId}/approve", A, 404).at("pluginId", "unknown").body(r#"{"version":"1.0.0"}"#),
        r("POST /admin/plugins/{pluginId}/enable", A, 404).at("pluginId", "unknown"),
        r("POST /admin/plugins/{pluginId}/disable", A, 404).at("pluginId", "unknown"),
        r("POST /admin/plugins/{pluginId}/restart", A, 404).at("pluginId", "unknown"),
        r("GET /admin/plugins/{pluginId}/logs", A, 200),
        r("POST /admin/plugins/{pluginId}/handovers", A, 422).body("{}"),
        r("GET /admin/plugin-keys", A, 200),
        r("POST /admin/plugin-keys", A, 422).body(r#"{"name":"Neu","publicKey":"AAAA"}"#),
        r("DELETE /admin/plugin-keys/{keyId}", A, 404).at("keyId", "unknown"),
        r("PUT /admin/plugin-keys/{keyId}/catalog", A, 404).at("keyId", "unknown").body(r#"{"maySignCatalog":false}"#),
        r("GET /admin/plugin-host", A, 200),
        r("PATCH /admin/plugin-host", A, 200).body(r#"{"allowUnsigned":false}"#),
        r("GET /admin/plugin-catalog", A, 200),
        r("POST /admin/plugin-catalog/refresh", A, 409),
        r("POST /admin/plugin-catalog/install", A, 409).body(r#"{"id":"dev.example.neu","version":"1.0.0"}"#),
        r("GET /admin/query-cache", A, 200),
        r("DELETE /admin/query-cache", A, 204),
        r("GET /admin/registrations", A, 200),
        r("POST /admin/registrations/{registrationId}/approve", A, 200).body(r#"{"orgId":"<orgId>","role":"viewer"}"#),
        r("POST /admin/registrations/{registrationId}/reject", A, 200),
        r("GET /admin/security/two-factor", A, 200),
        r("GET /admin/updates", A, 200),
        // Asks no one: no version was offered, none is staged and none is kept.
        r("POST /admin/updates/check", A, 200),
        r("POST /admin/updates/download", A, 409).body(r#"{"version":"99.0.0"}"#),
        r("POST /admin/updates/upload", A, 400),
        r("DELETE /admin/updates/staged", A, 200),
        r("POST /admin/updates/apply", A, 409).body(r#"{"version":"99.0.0"}"#),
        r("PUT /admin/updates/schedule", A, 409).body(r#"{"version":"99.0.0","at":<tomorrow>}"#),
        r("DELETE /admin/updates/schedule", A, 200),
        r("POST /admin/updates/rollback", A, 409).body(r#"{"version":"0.0.1"}"#),
        r("POST /admin/updates/skip", A, 409).body(r#"{"version":"99.0.0"}"#),
        r("POST /admin/updates/backups", A, 200),
        r("GET /admin/updates/backups/{file}", A, 404).at("file", "unknown"),
        r("GET /admin/usage", A, 200).query("from=1799900000000&to=1800000000000"),
        r("GET /admin/usage/unused", A, 200),
    ]
}

/// Sign-in through providers and directories, set up by server admins only.
fn server_sign_in() -> Vec<Row> {
    const A: &str = "server admin";
    vec![
        r("GET /admin/sign-in", A, 200),
        r("GET /admin/sign-in/providers/{providerId}", A, 200).at("providerId", "signInProvider"),
        r("POST /admin/sign-in/providers/check", A, 422).body("{}"),
        r("POST /admin/sign-in/providers", A, 422).body("{}"),
        r("PUT /admin/sign-in/providers/{providerId}", A, 422).at("providerId", "signInProvider").body("{}"),
        r("PATCH /admin/sign-in/providers/{providerId}/enabled", A, 200)
            .at("providerId", "signInProvider")
            .body(r#"{"enabled":false}"#),
        r("DELETE /admin/sign-in/providers/{providerId}", A, 204).at("providerId", "signInProvider"),
        r("PUT /admin/sign-in/order", A, 422).body("{}"),
        r("POST /admin/sign-in/test-sign-ins", A, 422).body("{}"),
        r("GET /admin/sign-in/test-sign-ins/{testId}", A, 404),
        r("GET /admin/sign-in/mappings", A, 200),
        r("POST /admin/sign-in/mappings", A, 201)
            .body(r#"{"providerId":"<signInProvider>","group":"technik","orgId":"<orgId>","role":"viewer"}"#),
        r("PATCH /admin/sign-in/mappings/{mappingId}", A, 200).body(r#"{"role":"editor"}"#),
        r("DELETE /admin/sign-in/mappings/{mappingId}", A, 204),
        r("PUT /admin/sign-in/unmapped", A, 422).body("{}"),
        r("POST /admin/sign-in/mappings/preview", A, 422).body("{}"),
        r("GET /admin/sign-in/methods", A, 200),
        r("PUT /admin/sign-in/methods", A, 422).body("{}"),
        r("GET /admin/sign-in/local", A, 200),
        r("PUT /admin/sign-in/local", A, 422).body("{}"),
        r("POST /admin/sign-in/ldap/check", A, 422).body("{}"),
        r("POST /admin/sign-in/ldap", A, 422).body("{}"),
        r("PUT /admin/sign-in/ldap/{providerId}", A, 422).at("providerId", "signInProvider").body("{}"),
        // Only directories sync; this provider is none.
        r("GET /admin/sign-in/providers/{providerId}/sync", A, 422).at("providerId", "signInProvider"),
        r("POST /admin/sign-in/providers/{providerId}/sync", A, 422).at("providerId", "signInProvider"),
        r("GET /admin/sign-in/providers/{providerId}/sync/runs/{runId}", A, 422).at("providerId", "signInProvider"),
        r("POST /admin/sign-in/providers/{providerId}/sync/runs/{runId}/apply", A, 422)
            .at("providerId", "signInProvider"),
        r("POST /admin/sign-in/saml/check", A, 422).body("{}"),
        r("POST /admin/sign-in/saml", A, 422).body("{}"),
        r("PUT /admin/sign-in/saml/{providerId}", A, 422).at("providerId", "signInProvider").body("{}"),
        r("POST /admin/sign-in/saml/test-sign-ins", A, 422).body("{}"),
    ]
}
