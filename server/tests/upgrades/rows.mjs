/**
 * Rows of the tables the API cannot fill without a second system (an identity provider, a mail
 * server, a plugin) or without waiting, for the states of the upgrade tests (make.mjs). Every
 * column of the newest schema is named where it says something; a release that does not have a
 * column or table yet leaves it out. A new table without a record fails a unit test (`FILLED_BY_API`).
 *
 * All values are made up.
 */

import { createCipheriv, createHash, randomBytes } from "node:crypto";

/** The secrets key of every state: 32 bytes of the value 7. It protects nothing. */
export const KEY = Buffer.alloc(32, 7);

/** The key's id, as the server names it (server/src/secrets.rs). */
export function keyId() {
  return createHash("sha256").update("kalzit secrets key id\0").update(KEY).digest("hex").slice(0, 16);
}

export const aad = (owner, field) => Buffer.from(`kalzit:datasource-secret:v1\0${owner}\0${field}`);

/** `plain` sealed for its owner and field, as the server stores it. */
function seal(owner, field, plain) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, nonce);
  cipher.setAAD(aad(owner, field));
  const text = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { key_id: keyId(), nonce: nonce.toString("base64"), ciphertext: text.toString("base64") };
}

/** Where secrets are stored (`db_copy::ENCRYPTED`); `field` is a column or the same text. */
const usual = ["key_id", "nonce", "ciphertext"];
export const ENCRYPTED = [
  { table: "datasource_secrets", id: "datasource_id", field: "field", columns: usual },
  { table: "ai_provider_secrets", id: "provider_id", field: "field", prefix: "ai-provider:", columns: usual },
  { table: "sso_provider_secrets", id: "provider_id", field: "field", prefix: "sso-provider:", columns: usual },
  {
    table: "alert_contact_point_secrets",
    id: "contact_point_id",
    field: "field",
    prefix: "alert-contact-point:",
    columns: usual,
  },
  { table: "server_secrets", id: "owner", field: "field", columns: usual },
  { table: "user_totp", id: "user_id", field: "totp", prefix: "user:", columns: usual },
  {
    table: "invitations",
    id: "id",
    field: "token",
    prefix: "invitation:",
    columns: ["token_key_id", "token_nonce", "token_ciphertext"],
  },
];

/** Tables that may hold nothing when a server stops, with the reason. */
export const MAY_BE_EMPTY = new Map([
  ["cluster_events", "messages between servers, deleted after minutes"],
  ["presence", "who has a dashboard open right now, written only while several servers run"],
  ["acme_challenges", "answers to a certificate order, deleted after minutes"],
]);

/**
 * Tables newer than the last stored state that `seed` in make.mjs fills through the API, each with
 * the request that does. The unit test `every_table_has_a_record_for_the_next_upgrade_state`
 * (server/src/db.rs) asks for a new table here, in `rows` or in `MAY_BE_EMPTY`; make.mjs still fails
 * when the table stays empty. An entry can go once a stored state has rows of its table.
 */
export const FILLED_BY_API = new Map([
  ["report_csv_options", "POST /reports"],
  ["analysis_stars", "PUT /analyses/{analysisId}/star"],
  ["start_views", "POST /start/views"],
  ["sign_in_pictures", "PUT /admin/branding/sign-in-picture"],
  ["sign_in_pages", "PUT /admin/pages/{slug}"],
]);

/** Every hash is of a made-up text, never of something that was a token. */
const hash = (text) => createHash("sha256").update(`upgrade state ${text}`).digest("hex");

/** The selection settings of a dashboard and of its panel, as `selection/settings.rs` stores them. */
const selectionRows = (dashboard) => [
  {
    dashboard_id: dashboard,
    panel_id: "",
    doc: JSON.stringify({ enabled: true, matchBy: "settings", atSource: true, inLinks: true }),
  },
  {
    dashboard_id: dashboard,
    panel_id: "p1",
    doc: JSON.stringify({
      role: "follows",
      follows: [{ field: "amount" }],
      mappings: [{ field: "Region", here: "region" }],
      releasedFor: hash("queries"),
    }),
  },
];

/** The rows by table, each table after the ones it refers to. */
export function rows(made) {
  const { now, owner, org, otherOrg, viewer, editor, custom, team, role, source, dashboard } = made;
  const { analysis, contactPoint, directRule, rule, rootPolicy, report, aiProvider } = made;
  const day = 24 * 3_600_000;
  const before = now - 10 * day;
  const later = now + 300 * day;
  const buckets = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`d${i}`, i]));
  const hour = Math.floor(now / 3_600_000) * 3_600_000;
  const labels = JSON.stringify({ region: "Süd", team: "lager" });
  const sso = "sso-1";
  const chat = "chat-1";
  const policyRow = rootPolicy ?? org;
  return [
    ["acme_shared", [{ name: "upgrade-state", envelope: "{}", updated_at: before }]],
    ["acme_challenges", [{ kind: "http-01", name: "a", value: "b", order_id: "c", created_at: now }]],
    [
      "profile_pictures",
      [
        {
          user_id: editor,
          origin: "own",
          provider_id: null,
          sha256: hash("picture"),
          source_sha256: hash("picture file"),
          small: Buffer.from("small").toString("base64"),
          medium: Buffer.from("medium").toString("base64"),
          large: Buffer.from("large").toString("base64"),
          updated_at: before,
        },
      ],
    ],
    [
      "profile_details",
      [
        {
          user_id: editor,
          job: "Leitung Instandhaltung",
          picture_removed_at: null,
          refused_source: hash("removed picture"),
          presence_hidden: 1,
          updated_at: before,
        },
      ],
    ],
    [
      "comments",
      [
        {
          id: "comment-1",
          org_id: org,
          dashboard_id: dashboard,
          thread_id: null,
          panel_id: "p1",
          panel_title: "Umsatz",
          from_ms: before - 3_600_000,
          to_ms: before,
          author_id: editor,
          body: "Woran lag das?",
          created_at: before,
          edited_at: before + 1000,
          resolved_at: null,
          resolved_by: null,
          deleted_at: null,
          deleted_by: null,
        },
        {
          id: "comment-2",
          org_id: org,
          dashboard_id: dashboard,
          thread_id: "comment-1",
          panel_id: null,
          panel_title: null,
          from_ms: null,
          to_ms: null,
          author_id: viewer,
          body: `Inventur, sagt @[user:${editor}]`,
          created_at: before + 2000,
          edited_at: null,
          resolved_at: null,
          resolved_by: null,
          deleted_at: null,
          deleted_by: null,
        },
      ],
    ],
    [
      "comment_mentions",
      [{ id: "mention-1", comment_id: "comment-2", user_id: editor, team_id: null }],
    ],
    ["cluster_jobs", [{ name: "upgrade-state", holder: null, lease_until: 0, last_done_at: before }]],
    ...(made.selection === undefined ? [] : [["dashboard_selection", selectionRows(made.selection)]]),
    ["plugin_catalog", [{ id: "catalog", accepted: "{}", source_url: null, checked_at: before }]],
    [
      "plugin_handovers",
      [
        {
          plugin_id: "dev.example.kpi",
          from_key: "a".repeat(16),
          to_key: "b".repeat(16),
          from_version: "1.2.0",
          signature: "00",
          added_at: before,
        },
      ],
    ],
    [
      "plugin_host",
      [{ id: "host", allow_unsigned: 0, allow_without_landlock: 1, updated_at: before, updated_by: owner }],
    ],
    [
      "plugin_keys",
      [{ key_id: "c".repeat(16), public_key: "d".repeat(64), name: "Beispiel", added_at: before, added_by: owner }],
    ],
    ["plugin_packages", [{ dir: "dev.example.alt-0.9.0", archive: "", sha256: hash("package"), created_at: before }]],
    [
      "plugin_tombstones",
      [{ plugin_id: "dev.example.alt", version: "0.9.0", signer: "unsigned", removed_at: before, removed_by: owner }],
    ],
    [
      "plugins",
      [
        {
          id: "dev.example.kpi",
          name: "Kennzahl",
          version: "1.2.0",
          kind: "panel",
          manifest: 'id = "dev.example.kpi"\nname = "Kennzahl"\nversion = "1.2.0"\nkind = "panel"\n',
          signer: "unsigned",
          dir: "dev.example.kpi-1.2.0",
          approved: 0,
          enabled: 0,
          installed_at: before,
          updated_at: before,
          updated_by: owner,
        },
      ],
    ],
    ["plugin_org_blocks", [{ org_id: org, plugin_id: "dev.example.kpi", blocked_at: before, blocked_by: owner }]],
    ["saml_assertions", [{ issuer: "https://idp.example.test", assertion_id: "_1", expires_at: later }]],
    [
      "server_secrets",
      [
        { owner: "backups", field: "s3_secret_access_key", ...seal("backups", "s3_secret_access_key", "s3-geheim ß") },
        { owner: "mail", field: "password", ...seal("mail", "password", "mail-geheim") },
      ],
    ],
    [
      "sso_providers",
      [
        {
          id: sso,
          slug: "keycloak",
          kind: "oidc",
          name: "Firmenanmeldung",
          position: 0,
          enabled: 0,
          config: JSON.stringify({
            issuer: "https://idp.example.test",
            clientId: "kalzit",
            scopes: "openid profile email groups",
            groupsClaim: "groups",
          }),
          checked_at: before,
          created_at: before,
          updated_at: before,
        },
      ],
    ],
    [
      "sso_provider_secrets",
      [{ provider_id: sso, field: "client_secret", ...seal(`sso-provider:${sso}`, "client_secret", "oidc-geheim") }],
    ],
    [
      "sso_sign_ins",
      [
        {
          id: "sign-in-1",
          state_hash: hash("state"),
          binding_hash: hash("binding"),
          provider_id: sso,
          purpose: "login",
          nonce: "n",
          redirect_uri: "https://kalzit.example.test/sso/callback",
          return_to: "/",
          status: "started",
          created_at: now,
          expires_at: later,
        },
      ],
    ],
    [
      "sso_identities",
      [
        {
          provider_id: sso,
          subject: "subject-1",
          issuer: "https://idp.example.test",
          user_id: viewer,
          username: "vera",
          created_at: before,
          last_sign_in_at: before,
        },
      ],
    ],
    ["sso_identity_groups", [{ provider_id: sso, subject: "subject-1", group_name: "/Vertrieb/Süd" }]],
    [
      "sso_group_mappings",
      [
        {
          id: "mapping-1",
          provider_id: sso,
          group_name: "/Vertrieb/Süd",
          org_id: org,
          team_id: team,
          role: "viewer",
          created_at: before,
          updated_at: before,
        },
      ],
    ],
    ["sso_managed", [{ user_id: viewer, provider_id: sso, org_id: org, team_id: team }]],
    ["sso_pending_mappings", [{ user_id: custom, provider_id: sso, created_at: now }]],
    [
      "membership_groups",
      [{ user_id: viewer, org_id: org, team_id: team, provider_id: sso, group_name: "/Vertrieb/Süd", since: before }],
    ],
    [
      "membership_holds",
      [
        {
          user_id: custom,
          org_id: org,
          team_id: team,
          kind: "removed",
          group_key: "/Vertrieb/Süd",
          group_role: "member",
          by_user_id: owner,
          created_at: before,
        },
      ],
    ],
    ["membership_hand_roles", [{ user_id: viewer, org_id: org, role: "viewer" }]],
    ["org_team_group_providers", [{ org_id: org, provider_id: sso }]],
    [
      "ldap_sync_runs",
      [
        {
          id: "sync-1",
          provider_id: sso,
          trigger_kind: "schedule",
          status: "ok",
          started_at: before,
          finished_at: before + 1200,
          checked: 7,
          threshold: 10,
        },
      ],
    ],
    [
      "ldap_deactivations",
      [{ user_id: made.disabled, provider_id: sso, run_id: "sync-1", reason: "missing", login: "dirk", at: before }],
    ],
    ["scim_orgs", [{ org_id: org, enabled: 1, updated_at: before }]],
    [
      "scim_users",
      [
        {
          org_id: org,
          user_id: editor,
          user_name: "Emil",
          user_name_key: "emil",
          external_id: "ext-1",
          attributes: JSON.stringify({ title: "Einkäufer" }),
          created_at: before,
          updated_at: before,
        },
      ],
    ],
    [
      "scim_groups",
      [
        {
          id: "scim-group-1",
          org_id: org,
          display_name: "Einkauf",
          display_name_key: "einkauf",
          created_at: before,
          updated_at: before,
        },
      ],
    ],
    ["scim_group_members", [{ group_id: "scim-group-1", user_id: editor }]],
    ["scim_managed", [{ user_id: editor, org_id: org, team_id: team }]],
    [
      "user_passkeys",
      [
        {
          id: "passkey-1",
          user_id: viewer,
          credential_id: "credential-1",
          name: "Notebook",
          credential: "{}",
          created_at: before,
        },
      ],
    ],
    ["user_recovery_codes", [{ user_id: made.factor, code_hash: hash("code"), created_at: before }]],
    ["second_factor_lockouts", [{ user_id: custom, attempts: 2, window_start: before, locked_until: 0 }]],
    [
      "sign_in_challenges",
      [
        {
          token_hash: hash("challenge"),
          user_id: custom,
          setup: 0,
          forget_browser: 0,
          first_step: "password",
          created_at: now,
          expires_at: later,
        },
      ],
    ],
    ["passkey_sign_ins", [{ token_hash: hash("passkey"), ceremony: "{}", created_at: now, expires_at: later }]],
    [
      "password_resets",
      [
        {
          token_hash: hash("reset"),
          user_id: viewer,
          email: "viewer@example.test",
          password_fingerprint: hash("fingerprint"),
          created_at: now,
          expires_at: later,
        },
      ],
    ],
    [
      "email_confirmations",
      [
        {
          token_hash: hash("confirmation"),
          user_id: editor,
          email: "editor@example.test",
          created_at: now,
          expires_at: later,
        },
      ],
    ],
    [
      "email_changes",
      [
        {
          token_hash: hash("change"),
          user_id: editor,
          new_email: "emil@example.test",
          old_email: "editor@example.test",
          requested_by: owner,
          created_at: now,
          expires_at: later,
        },
      ],
    ],
    [
      "registrations",
      [
        {
          id: "registration-1",
          email: "jonas@example.test",
          email_key: "jonas@example.test",
          name: "Jonas Keller",
          password_hash: "",
          language: "de",
          token_hash: hash("registration"),
          status: "pending",
          org_id: org,
          role: "viewer",
          client_address: "192.0.2.10",
          created_at: now,
          expires_at: later,
          confirmed_at: now,
        },
      ],
    ],
    [
      "backup_runs",
      [
        {
          id: "backup-1",
          kind: "scheduled",
          target_kind: "local",
          status: "succeeded",
          file_name: "kalzit-backup-20261101T010000.000Z.zip.enc",
          size_bytes: 9_007_199_254_740_991,
          started_at: before,
          finished_at: before + 41_000,
        },
      ],
    ],
    ["server_admin_visits", [{ user_id: owner, org_id: otherOrg, session_hash: hash("visit"), opened_at: before, read_at: before }]],
    ["org_quotas", [{ org_id: otherOrg, kind: "dashboards", server_max: 500, org_max: null }]],
    ["restricted_tombstones", [{ org_id: org, resource_type: "dashboard", resource_id: "gone-1" }]],
    ["annotations", [
      { id: "note-1", org_id: org, dashboard_id: dashboard, time_ms: before, text: "alt", tags: "[]", version: 1, created_at: before, updated_at: before },
    ]],
    [
      "datasource_health",
      [{ datasource_id: source, ok: 1, warnings: "[]", tested_at: before, latency_ms: 12, failing_since: null }],
    ],
    [
      "tigergraph_installed_queries",
      [
        {
          datasource_id: source,
          name: "kalzit_pagerank",
          version: 1,
          checksum: hash("query"),
          installed_at: before,
          installed_by: owner,
        },
      ],
    ],
    [
      "explore_history",
      [
        {
          id: "history-1",
          user_id: editor,
          org_id: org,
          datasource_id: source,
          query: JSON.stringify({ sql: "SELECT 1" }),
          search_text: "select 1",
          shape: "frame",
          row_count: 1,
          created_at: now - day,
        },
      ],
    ],
    ["ai_usage", [{ day: "2026-11-01", org_id: org, user_id: editor, requests: 3, input_tokens: 1200, output_tokens: 340, reserved_tokens: 0 }]],
    ["ai_notice_acks", [{ user_id: editor, provider_id: aiProvider, acknowledged_at: before }]],
    [
      "ai_chats",
      [
        {
          id: chat,
          org_id: org,
          user_id: editor,
          title: "Umsatz im Süden",
          search_title: "umsatz im süden",
          datasource_ids: JSON.stringify([source]),
          created_at: now - day,
          updated_at: now - day,
        },
      ],
    ],
    [
      "ai_chat_messages",
      [
        { chat_id: chat, seq: 1, role: "user", content: JSON.stringify({ text: "Wie viel?" }), created_at: now - day },
        { chat_id: chat, seq: 2, role: "assistant", content: JSON.stringify({ text: "100 €" }), created_at: now - day },
      ],
    ],
    ["ai_chat_feedback", [{ chat_id: chat, seq: 2, user_id: editor, helpful: 1, created_at: now - day }]],
    ["usage_dashboard_views", [{ bucket: hour - day, org_id: org, dashboard_id: dashboard, views: 5 }]],
    [
      "usage_panel_runs",
      [
        {
          bucket: hour - day,
          org_id: org,
          dashboard_id: dashboard,
          panel_id: "p1",
          runs: 9,
          errors: 1,
          cache_hits: 2,
          cache_misses: 7,
          result_rows: 450,
          duration_sum_ms: 800,
          duration_max_ms: 210,
          ...buckets,
        },
      ],
    ],
    [
      "usage_source_queries",
      [
        {
          bucket: hour - day,
          org_id: org,
          datasource_id: source,
          queries: 9,
          errors: 1,
          errors_timeout: 0,
          errors_rejected: 1,
          errors_source: 0,
          errors_other: 0,
          cache_hits: 2,
          cache_misses: 7,
          result_rows: 450,
          duration_sum_ms: 800,
          duration_max_ms: 210,
          ...buckets,
        },
      ],
    ],
    ["analysis_uses", [{ org_id: org, analysis_id: analysis, dashboard_id: dashboard }]],
    [
      "exploration_notes",
      [
        {
          id: "exploration-note-1",
          org_id: org,
          analysis_id: analysis,
          node_label: "Kunde",
          node_key: "kundennr",
          node_value: '"K-1003"',
          node_caption: "Anna Weber",
          body: "Rückruf vereinbart",
          author_id: editor,
          created_at: before,
          version: 1,
        },
      ],
    ],
    [
      "exploration_snapshots",
      [
        {
          id: "exploration-snapshot-1",
          org_id: org,
          analysis_id: analysis,
          title: "Stand vor dem Umzug",
          created_by: editor,
          created_at: before,
          expires_at: later,
          graph: '{"nodes":[],"edges":[]}',
          view: "{}",
          size_bytes: 25,
        },
      ],
    ],
    [
      "exploration_links",
      [
        {
          id: "exploration-link-1",
          org_id: org,
          analysis_id: analysis,
          token_hash: hash("exploration link"),
          created_by: editor,
          created_at: before,
          expires_at: later,
        },
      ],
    ],
    [
      "alert_instances",
      [
        {
          rule_id: rule,
          fingerprint: "f1",
          org_id: org,
          labels,
          state: "firing",
          state_since: before,
          last_evaluated_at: now,
          last_value: 99.125,
          last_notified_at: before,
          last_notified_state: "firing",
        },
      ],
    ],
    [
      "alert_history",
      [
        {
          id: "alert-history-1",
          org_id: org,
          rule_id: rule,
          rule_name: "Umsatz je Region",
          fingerprint: "f1",
          labels,
          kind: "transition",
          from_state: "ok",
          to_state: "firing",
          value: 99.125,
          at: now - day,
        },
        {
          id: "alert-history-2",
          org_id: org,
          rule_id: "gone",
          rule_name: "Gelöschte Regel",
          fingerprint: "f2",
          labels,
          kind: "transition",
          from_state: "firing",
          to_state: "ok",
          at: now - day,
        },
      ],
    ],
    [
      "alert_deliveries",
      [
        {
          id: "delivery-1",
          org_id: org,
          rule_id: directRule,
          contact_point_id: contactPoint,
          event: "firing",
          message: "{}",
          attempts: 1,
          next_attempt_at: now,
          done_at: now - day,
          result: "ok",
          created_at: now - day,
        },
      ],
    ],
    [
      "alert_delivery_keys",
      [{ dedup_key: "key-1", org_id: org, delivery_id: "delivery-1", created_at: now - day }],
    ],
    [
      "alert_owed_resolves",
      [
        {
          rule_id: directRule,
          fingerprint: "f9",
          org_id: org,
          labels,
          state_since: before,
          reason: "deleted",
          created_at: now,
        },
      ],
    ],
    [
      "alert_groups",
      [
        {
          id: "group-1",
          org_id: org,
          policy_id: policyRow,
          group_key: "group key 1",
          labels: JSON.stringify({ alertname: "Umsatz je Region" }),
          created_at: before,
          next_send_at: later,
          due_at: later,
          first_sent_at: before,
          last_sent_at: before,
          repeats: 2,
          firing_since: before,
          datasource_id: source,
        },
      ],
    ],
    [
      "alert_group_pending",
      [
        {
          group_id: "group-1",
          rule_id: rule,
          fingerprint: "f1",
          org_id: org,
          labels,
          match_labels: labels,
          state: "firing",
          state_since: before,
          value: 99.125,
          joined_at: before,
          updated_at: before,
        },
      ],
    ],
    [
      "alert_jira_issues",
      [{ contact_point_id: contactPoint, fingerprint: "f1", issue_id: "10001", issue_key: "LAG-7", created_at: before }],
    ],
    ["app_org_settings", [{ org_id: org, plugin_id: "dev.example.app", min_role: "editor", updated_by: owner, updated_at: before }]],
    [
      "app_storage",
      [
        {
          org_id: org,
          plugin_id: "dev.example.app",
          key: "schwellen",
          value: '{"lager":0.71}',
          size_bytes: 14,
          updated_by: editor,
          updated_at: before,
        },
      ],
    ],
    ["share_tombstones", [{ token_hash: hash("purged link"), purged_at: before }]],
    [
      "report_runs",
      [
        {
          id: "run-1",
          org_id: org,
          report_id: report,
          trigger_kind: "schedule",
          scheduled_for: before,
          status: "ok",
          not_before: before,
          created_at: before,
          started_at: before,
          finished_at: before + 3000,
          recipients: 1,
          sent: 1,
          attachment_bytes: 48_213,
          pages: 2,
        },
      ],
    ],
    ["report_unsubscribes", [{ report_id: report, email_hash: hash("unsubscribed"), created_at: before }]],
    ["network_profile_orgs", [{ profile_id: "standard", org_id: org }]],
    ["network_routes", [{ route: "ai", profile_id: "standard", updated_at: before }]],
    ["role_permissions", [{ role_id: role, permission: "audit:read" }]],
  ];
}
