import type { SettingKey } from "../../api/generated/shapes";
import type { HandbookTarget } from "../../help/handbook";
import type { MessageKey } from "../../i18n/i18n";
import type { OrgPermissions } from "../../org/useOrg";

/**
 * The sections of the settings page, in navigation order, and the rows each holds. A registry
 * setting the server adds belongs in one section here (a test checks every key is placed).
 */

export type SettingsGroup = "server" | "org" | "personal";

export type SectionKind =
  | "settings"
  /** The network rows, then the ACME certificates (`AcmeSection`). */
  | "network"
  | "appearance"
  | "signInPage"
  /**
   * Verwaltung > Ausgehende Verbindungen: the network profiles and the routing of the services
   * (`OutboundSection`, board Network086).
   */
  | "outbound"
  /** Verwaltung > CORS, Registrierung and Sicherungen (board Settings075.dc.html). */
  | "cors"
  | "registration"
  /** Verwaltung > Regeln für Konten (board Access084, "Mehr Einstellungen"). */
  | "accountRules"
  | "backups"
  /** Verwaltung > Karte: the source of the map images (`MapSection`, board Graph081, frame 17). */
  | "map"
  /** Verwaltung > Apps: the organization's block and least role per app. */
  | "appsOrg"
  /** The mail server (`MailSection`, docs/design/blueprint/Identity.dc.html frame 6). */
  | "mail"
  | "ai"
  | "aiOrg"
  | "plugins"
  | "pluginsOrg"
  | "updates"
  | "profile"
  /** The account's sign-in and second factor (features/security). */
  | "accountSecurity"
  /** The server's second factor policy, and later the sign-in providers. */
  | "signin"
  | "shortcuts"
  /** The signed-in person's public links and snapshots (features/sharing). */
  | "myShares"
  | "transfer"
  | "about";

export interface SettingsAccess {
  permissions: OrgPermissions;
  /** The organization the user works in, if any. */
  orgId: string | undefined;
}

export interface SectionDef {
  id: string;
  group: SettingsGroup | "footer";
  kind: SectionKind;
  label: MessageKey;
  /** At most one sentence, on one line beside the list at 1280 px. */
  lead: MessageKey;
  /** What else there is to know, at the start of the settings' card. */
  hint?: MessageKey;
  /** The way into the handbook, at the end of the lead. */
  help?: { label: MessageKey; target: HandbookTarget };
  /** Words people may search for, in the catalog of each language. */
  keywords: MessageKey;
  /** Registry rows, in display order. */
  keys?: readonly SettingKey[];
  /**
   * Those of `keys` that only kalzit.toml or the environment sets: they leave the rows for one
   * card at the end of the section (board SettingsRedesign2, D5).
   */
  fileKeys?: readonly SettingKey[];
  /** Several cards in place of one, each with some of `keys`; they apply as one list of rows. */
  cards?: readonly SettingsCardDef[];
  /**
   * Rows that belong here once the pages they are for are there: placed, but neither shown nor
   * found by the search. They move to `keys` with those pages.
   */
  laterKeys?: readonly SettingKey[];
  visible: (access: SettingsAccess) => boolean;
  /**
   * Not in the product yet: no list, address or search knows it, like a section that does not
   * exist. Without this line it is there for everyone `visible` names, and the UI sweep opens it.
   */
  hidden?: true;
}

export interface SettingsCardDef {
  title: MessageKey;
  lead?: MessageKey;
  keys: readonly SettingKey[];
}

/** The rows of a section's cards, in their order: its `keys`. */
const keysOf = (cards: readonly SettingsCardDef[]) => cards.flatMap((card) => card.keys);

/** "Zusammenarbeit" (board Together092, frame 4), on the server and in an organization. */
const COLLABORATION_CARDS: readonly SettingsCardDef[] = [
  {
    title: "settings.collaboration.pictures",
    lead: "settings.collaboration.picturesLead",
    keys: [
      "collaboration.pictures_enabled",
      "collaboration.pictures_from_sign_in",
      "collaboration.picture_max_bytes",
    ],
  },
  {
    title: "settings.collaboration.presence",
    lead: "settings.collaboration.presenceLead",
    keys: [
      "collaboration.presence_enabled",
      "collaboration.presence_idle_minutes",
      "collaboration.live_connections",
    ],
  },
  {
    title: "settings.collaboration.comments",
    lead: "settings.collaboration.commentsLead",
    keys: [
      "collaboration.comments_enabled",
      "collaboration.comments_from_default",
      "collaboration.comments_keep_resolved_days",
    ],
  },
];
const ORG_COLLABORATION_CARDS: readonly SettingsCardDef[] = [
  {
    title: "settings.collaboration.pictures",
    keys: ["collaboration.org_pictures_enabled"],
  },
  {
    title: "settings.collaboration.presence",
    keys: ["collaboration.org_presence_enabled"],
  },
  {
    title: "settings.collaboration.comments",
    keys: ["collaboration.org_comments_enabled", "collaboration.comments_from"],
  },
];

const serverAdmin = (access: SettingsAccess) => access.permissions.isServerAdmin;

/**
 * The sign-in settings, changed only through `PUT /admin/sign-in/local` and
 * `PUT /admin/sign-in/unmapped` (docs/api/sso.md), so the page that changes them checks that
 * nobody is locked out. Listed as plain strings: the generated registry keys follow the server.
 */
const SIGN_IN_KEYS: readonly string[] = [
  "signin.local_password",
  "signin.break_glass_user",
  "signin.unmapped",
  "signin.default_org",
  "signin.default_role",
];

/** What the pages before sign-in show; the order is that of the page's groups. */
const SIGN_IN_PAGE_KEYS = [
  "signin.backdrop",
  "signin.picture_focus",
  "signin.picture_dim",
  "signin.scheme",
  "signin.accent",
  "signin.form_side",
  "signin.layout",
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
  "signin.methods",
  "signin.password_form",
] as readonly SettingKey[];

/** Extra rows of the appearance section that are not one registry setting. */
export const LOGO_ROW = "appearance.logo";
export const SIGN_IN_ROW = "signin.page";

/** Rows of the appearance section, in the order of the design: theme, accent, logo and name, ... */
export const APPEARANCE_ROWS = [
  "appearance.default_theme",
  "appearance.default_theme_light",
  "appearance.default_theme_dark",
  "appearance.accent",
  LOGO_ROW,
  "appearance.product_name",
  "appearance.density",
  "appearance.font_size",
  "appearance.default_language",
  "appearance.handbook",
  SIGN_IN_ROW,
] as const;

/** Addresses, HTTPS and the proxies in front: the server reads all of them before its database. */
const NETWORK_KEYS: readonly SettingKey[] = [
  "server.public_url",
  "server.http_addr",
  "server.https_addr",
  "server.redirect_http_to_https",
  "server.base_path",
  "tls.cert_file",
  "tls.min_version",
  "tls.reload_interval_secs",
  "security.trusted_proxies",
  "security.forwarded_headers",
];

/** Sessions, HSTS and the limits of sign-in attempts, all from the configuration. */
const SECURITY_KEYS: readonly SettingKey[] = [
  "sessions.lifetime_hours",
  "sessions.idle_timeout_hours",
  "security.hsts",
  "security.hsts_max_age_secs",
  "security.login_max_failures",
  "security.login_window_secs",
  "security.setup_max_failures",
  "security.setup_window_secs",
];

/** Every section, also those not in the product yet. */
export const ALL_SECTIONS: readonly SectionDef[] = [
  {
    id: "appearance",
    group: "server",
    kind: "appearance",
    label: "settings.section.appearance.label",
    lead: "settings.section.appearance.lead",
    keywords: "settings.section.appearance.keywords",
    keys: [
      "appearance.default_theme",
      "appearance.default_theme_light",
      "appearance.default_theme_dark",
      "appearance.accent",
      "appearance.product_name",
      "appearance.density",
      "appearance.font_size",
      "appearance.default_language",
      "appearance.handbook",
    ],
    visible: serverAdmin,
  },
  {
    // Board SignIn09.dc.html, frame 2 (docs/api/sign-in-page.md): the pages before sign-in, with
    // a preview.
    id: "signin-page",
    group: "server",
    kind: "signInPage",
    label: "settings.section.signInPage.label",
    lead: "settings.section.signInPage.lead",
    keywords: "settings.section.signInPage.keywords",
    keys: SIGN_IN_PAGE_KEYS,
    visible: serverAdmin,
  },
  {
    id: "general",
    group: "server",
    kind: "settings",
    label: "settings.section.general.label",
    lead: "settings.section.general.lead",
    keywords: "settings.section.general.keywords",
    keys: [
      "appearance.start_page",
      "appearance.time_zone",
      "appearance.week_start",
      "appearance.regional_format",
      "log.level",
      "log.format",
      "log.event_log",
      "metrics.enabled",
      "metrics.allowed_networks",
    ],
    fileKeys: [
      "log.level",
      "log.format",
      "log.event_log",
      "metrics.enabled",
      "metrics.allowed_networks",
    ],
    visible: serverAdmin,
  },
  {
    id: "network",
    group: "server",
    kind: "network",
    label: "settings.section.network.label",
    lead: "settings.section.network.lead",
    keywords: "settings.section.network.keywords",
    keys: NETWORK_KEYS,
    fileKeys: NETWORK_KEYS,
    visible: serverAdmin,
  },
  {
    // Board Network086.dc.html, frames 3 to 6 and 10 (docs/api/network.md). The proxy settings of
    // earlier versions are the profile "Standard" here; the catalog's proxy switch is its route.
    id: "outbound",
    group: "server",
    kind: "outbound",
    label: "settings.section.outbound.label",
    lead: "settings.section.outbound.lead",
    keywords: "settings.section.outbound.keywords",
    keys: [
      "network.proxy_url",
      "network.no_proxy",
      "network.proxy_username",
      "plugins.catalog_use_proxy",
    ],
    visible: serverAdmin,
  },
  {
    // Board Settings075.dc.html, frames 1 and 2 (docs/api/settings-dashboards.md, "CORS").
    id: "cors",
    group: "server",
    kind: "cors",
    label: "settings.section.cors.label",
    lead: "settings.section.cors.lead",
    keywords: "settings.section.cors.keywords",
    keys: [
      "cors.enabled",
      "cors.allowed_origins",
      "cors.allowed_methods",
      "cors.allowed_headers",
      "cors.allow_credentials",
      "cors.max_age_secs",
    ],
    visible: serverAdmin,
  },
  {
    id: "security",
    group: "server",
    kind: "settings",
    label: "settings.section.security.label",
    lead: "settings.section.security.lead",
    keywords: "settings.section.security.keywords",
    keys: SECURITY_KEYS,
    fileKeys: SECURITY_KEYS,
    visible: serverAdmin,
  },
  {
    // Verwaltung > Teilen (board docs/design/blueprint/Sharing.dc.html, frame 14).
    id: "sharing",
    group: "server",
    kind: "settings",
    label: "settings.section.sharing.label",
    lead: "settings.section.sharing.lead",
    keywords: "settings.section.sharing.keywords",
    keys: [
      "sharing.public_enabled",
      "sharing.max_expiry_days",
      "sharing.snapshot_max_bytes",
      "sharing.snapshots_per_org",
      "sharing.snapshot_bytes_per_org",
    ],
    visible: serverAdmin,
  },
  {
    id: "collaboration",
    group: "server",
    kind: "settings",
    label: "settings.section.collaboration.label",
    lead: "settings.section.collaboration.lead",
    keywords: "settings.section.collaboration.keywords",
    cards: COLLABORATION_CARDS,
    keys: keysOf(COLLABORATION_CARDS),
    visible: serverAdmin,
  },
  {
    // The board docs/design/blueprint/Identity.dc.html, frames 5A to 5G: providers, group
    // mapping, the local sign-in and the second factor's policy on the server.
    id: "signin",
    group: "server",
    kind: "signin",
    label: "settings.section.signin.label",
    lead: "settings.section.signin.lead",
    keywords: "settings.section.signin.keywords",
    keys: [
      ...SIGN_IN_KEYS,
      "security.two_factor_required",
      "security.two_factor_methods",
    ] as readonly SettingKey[],
    visible: serverAdmin,
  },
  {
    // Board Settings075.dc.html, frame 3 (docs/api/mail.md, "Self-registration").
    id: "registration",
    group: "server",
    kind: "registration",
    label: "settings.section.registration.label",
    lead: "settings.section.registration.lead",
    keywords: "settings.section.registration.keywords",
    keys: [
      "registration.enabled",
      "registration.allowed_domains",
      "registration.default_org",
      "registration.default_role",
      "registration.require_approval",
      "registration.max_per_ip_hour",
      "registration.max_per_email_day",
      "registration.max_per_server_day",
    ],
    visible: serverAdmin,
  },
  {
    id: "email",
    group: "server",
    kind: "mail",
    label: "settings.section.email.label",
    lead: "settings.section.email.lead",
    keywords: "settings.section.email.keywords",
    keys: ["mail.mark_image"],
    visible: serverAdmin,
  },
  {
    id: "datasources",
    group: "server",
    kind: "settings",
    label: "settings.section.datasources.label",
    lead: "settings.section.datasources.lead",
    keywords: "settings.section.datasources.keywords",
    keys: [
      "datasources.allowed_targets",
      "datasources.sqlite_dirs",
      "datasources.file_dirs",
      "datasources.query_timeout_secs",
      "cross_filter.enabled",
      "cross_filter.requests_per_minute",
      "datasources.max_rows",
      "datasources.max_response_bytes",
      "datasources.max_parallel_queries",
      "datasources.max_inflight_bytes",
      "datasources.cache_enabled",
      "datasources.cache_max_bytes",
      "datasources.algorithm_timeout_secs",
      "datasources.algorithm_max_nodes",
      "datasources.algorithm_max_memory_bytes",
      "datasources.algorithm_max_parallel",
      "datasources.algorithm_max_results",
      "datasources.algorithm_max_length",
      "datasources.algorithm_max_top_k",
      "datasources.algorithm_max_suggestions",
      "datasources.pattern_max_values",
      "datasources.pattern_max_hops",
    ],
    visible: serverAdmin,
  },
  {
    // Board Graph081.dc.html, frame 17 (docs/api/map.md): after the data sources, as drawn.
    id: "map",
    group: "server",
    kind: "map",
    label: "settings.section.map.label",
    lead: "settings.section.map.lead",
    keywords: "settings.section.map.keywords",
    visible: serverAdmin,
  },
  {
    // Board Graph084.dc.html, frame 23: the limits of the filter bar of graph panels.
    id: "graph",
    group: "server",
    kind: "settings",
    label: "settings.section.graph.label",
    lead: "settings.section.graph.lead",
    keywords: "settings.section.graph.keywords",
    keys: [
      "graph.max_filters",
      "graph.max_filter_values",
      "graph.max_time_bins",
      "graph.min_play_step_ms",
      "graph.max_explorations",
      "graph.max_exploration_steps",
      "graph.max_exploration_bytes",
      "graph.max_notes",
      "graph.max_note_chars",
      "graph.hold_max_nodes",
      "graph.hold_max_edges",
      "graph.hold_max_result_bytes",
      "graph.hold_max_server_bytes",
      "graph.hold_max_per_person",
      "graph.hold_idle_minutes",
    ],
    visible: serverAdmin,
  },
  {
    // The board docs/design/blueprint/Plugins.dc.html: tabs for the installed plugins, the
    // catalog and the trusted keys; each plugin has its own page (`/admin/server/plugins/<id>`).
    id: "plugins",
    group: "server",
    kind: "plugins",
    label: "settings.section.plugins.label",
    lead: "settings.section.plugins.lead",
    keywords: "settings.section.plugins.keywords",
    // The catalog's settings live in its tab (`#catalog`).
    keys: ["plugins.catalog_enabled", "plugins.catalog_url", "plugins.catalog_refresh_hours"],
    visible: serverAdmin,
  },
  {
    // The page follows the board docs/design/blueprint/AI.dc.html, frames 1 to 4 and 7. The
    // organization's AI keys belong to "AI of the organization" (frame 5).
    id: "ai",
    group: "server",
    kind: "ai",
    label: "settings.section.ai.label",
    lead: "settings.section.ai.lead",
    keywords: "settings.section.ai.keywords",
    keys: [
      "ai.enabled",
      "ai.allow_org_providers",
      "ai.user_requests_per_day",
      "ai.user_tokens_per_day",
      "ai.org_tokens_per_month",
      "ai.max_rows_to_model",
      "ai.max_tool_calls",
      "ai.provider_explain",
      "ai.provider_summarize",
      "ai.provider_chat",
      "ai.max_concurrent",
      "ai.max_concurrent_per_org",
      "ai.max_concurrent_per_user",
      "ai.request_timeout_secs",
      "ai.chat_retention_days",
      "ai.notice_text",
    ],
    visible: serverAdmin,
  },
  {
    id: "alerting",
    group: "server",
    kind: "settings",
    label: "settings.section.alerting.label",
    lead: "settings.section.alerting.lead",
    keywords: "settings.section.alerting.keywords",
    keys: [
      "alerting.enabled",
      "alerting.min_interval_secs",
      "alerting.evaluation_timeout_secs",
      "alerting.max_concurrent",
      "alerting.max_concurrent_per_org",
      "alerting.max_concurrent_per_datasource",
      "alerting.max_rules_per_org",
      "alerting.max_instances_per_rule",
      "alerting.max_contact_points_per_rule",
      "alerting.max_silences_per_org",
      "alerting.max_contact_points_per_org",
      "alerting.max_messages_per_org_hour",
      "alerting.webhook_max_bytes",
      "alerting.history_retention_days",
      "alerting.max_policies_per_org",
      "alerting.max_policy_depth",
      "alerting.max_active_groups_per_org",
    ],
    visible: serverAdmin,
  },
  {
    id: "reports",
    group: "server",
    kind: "settings",
    label: "settings.section.reports.label",
    lead: "settings.section.reports.lead",
    keywords: "settings.section.reports.keywords",
    keys: [
      "reports.enabled",
      "reports.max_reports_per_org",
      "reports.max_runs_per_org_hour",
      "reports.max_recipients",
      "reports.max_attachment_bytes",
      "reports.history_retention_days",
    ],
    visible: serverAdmin,
  },
  {
    id: "storage",
    group: "server",
    kind: "settings",
    label: "settings.section.storage.label",
    lead: "settings.section.storage.lead",
    keywords: "settings.section.storage.keywords",
    keys: [
      "audit.retention_days",
      "dashboards.version_retention",
      "datasources.trash_retention_days",
      "usage.enabled",
      "usage.retention_days",
      "paths.plugins_dir",
    ],
    fileKeys: ["paths.plugins_dir"],
    visible: serverAdmin,
  },
  {
    // Where new accounts join, who creates organizations and how long deleted ones rest (board
    // Access084, "Mehr Einstellungen"; docs/api/access.md, "Rules for new accounts").
    id: "accountRules",
    group: "server",
    kind: "accountRules",
    label: "settings.section.accountRules.label",
    lead: "settings.section.accountRules.lead",
    keywords: "settings.section.accountRules.keywords",
    keys: ["accounts.default_org", "accounts.default_role", "orgs.trash_retention_days"],
    visible: serverAdmin,
  },
  {
    // The quotas every organization has unless a server admin sets its own (board Access084,
    // frame 16; docs/api/access.md, "Quotas").
    id: "quotas",
    group: "server",
    kind: "settings",
    label: "settings.section.quotas.label",
    lead: "settings.section.quotas.lead",
    keywords: "settings.section.quotas.keywords",
    keys: [
      "quotas.members",
      "quotas.dashboards",
      "quotas.datasources",
      "quotas.service_accounts",
      "quotas.tokens",
    ],
    visible: serverAdmin,
  },
  {
    // Board Settings075.dc.html, frames 6 and 7 (docs/api/backups.md).
    id: "backups",
    group: "server",
    kind: "backups",
    label: "admin.updates.backups.title",
    lead: "settings.section.backups.lead",
    help: {
      label: "settings.section.backups.help",
      target: { page: "backup", section: "restore-from-a-kalzit-backup" },
    },
    keywords: "settings.section.backups.keywords",
    keys: [
      "backups.schedule_enabled",
      "backups.interval_hours",
      "backups.keep_count",
      "backups.encrypt",
      "backups.allowed_dirs",
    ],
    visible: serverAdmin,
  },
  {
    id: "updates",
    group: "server",
    kind: "updates",
    label: "settings.section.updates.label",
    lead: "settings.section.updates.lead",
    keywords: "settings.section.updates.keywords",
    keys: [
      "updates.channel",
      "updates.check_daily",
      "updates.window",
      "updates.keep_versions",
      "updates.health_timeout_secs",
    ],
    visible: serverAdmin,
  },
  {
    id: "organization",
    group: "org",
    kind: "settings",
    label: "settings.section.organization.labelPlain",
    lead: "settings.section.organization.lead",
    keywords: "settings.section.organization.keywords",
    keys: [
      "appearance.accent",
      "appearance.density",
      "appearance.font_size",
      "appearance.start_page",
      "appearance.time_zone",
      "appearance.week_start",
      "appearance.regional_format",
      "dashboards.default_time_range",
      "dashboards.new_in_team_space",
      "cross_filter.org_enabled",
      // Organizations may only be stricter than the server: inherit, or off for their members.
      "signin.local_password" as string as SettingKey,
      "security.two_factor_required",
    ],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    // The organization's switch: it can only turn public sharing off (board frame 14).
    id: "org-sharing",
    group: "org",
    kind: "settings",
    label: "settings.section.orgSharing.label",
    lead: "settings.section.orgSharing.lead",
    hint: "settings.section.orgSharing.hint",
    keywords: "settings.section.orgSharing.keywords",
    keys: ["sharing.org_public_enabled"],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    id: "org-collaboration",
    group: "org",
    kind: "settings",
    label: "settings.section.orgCollaboration.label",
    lead: "settings.section.orgCollaboration.lead",
    keywords: "settings.section.orgCollaboration.keywords",
    cards: ORG_COLLABORATION_CARDS,
    keys: keysOf(ORG_COLLABORATION_CARDS),
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    id: "org-ai",
    group: "org",
    kind: "aiOrg",
    label: "settings.section.orgAi.label",
    lead: "settings.section.orgAi.lead",
    keywords: "settings.section.orgAi.keywords",
    keys: [
      "ai.org_enabled",
      "ai.user_requests_per_day",
      "ai.user_tokens_per_day",
      "ai.org_tokens_per_month",
      "ai.chat_retention_days",
    ],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    id: "org-alerting",
    group: "org",
    kind: "settings",
    label: "settings.section.orgAlerting.label",
    lead: "settings.section.orgAlerting.lead",
    keywords: "settings.section.orgAlerting.keywords",
    keys: [
      "alerting.org_enabled",
      "alerting.min_interval_secs",
      "alerting.evaluation_timeout_secs",
      "alerting.max_concurrent_per_org",
      "alerting.max_rules_per_org",
      "alerting.max_instances_per_rule",
      "alerting.max_contact_points_per_rule",
      "alerting.max_silences_per_org",
      "alerting.max_contact_points_per_org",
      "alerting.max_messages_per_org_hour",
      "alerting.history_retention_days",
      "alerting.max_policies_per_org",
      "alerting.max_policy_depth",
      "alerting.max_active_groups_per_org",
    ],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    id: "org-reports",
    group: "org",
    kind: "settings",
    label: "settings.section.orgReports.label",
    lead: "settings.section.orgReports.lead",
    keywords: "settings.section.orgReports.keywords",
    keys: ["reports.org_enabled", "reports.allow_external_recipients", "reports.external_domains"],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    // An organization may only lower the server's limits of the filter bar (Graph084, decision 18).
    id: "org-graph",
    group: "org",
    kind: "settings",
    label: "settings.section.orgGraph.label",
    lead: "settings.section.orgGraph.lead",
    keywords: "settings.section.orgGraph.keywords",
    keys: [
      "graph.max_filters",
      "graph.max_filter_values",
      "graph.max_time_bins",
      "graph.min_play_step_ms",
      "graph.max_explorations",
      "graph.max_exploration_steps",
      "graph.max_exploration_bytes",
      "graph.max_notes",
      "graph.max_note_chars",
      "graph.hold_max_nodes",
      "graph.hold_max_edges",
      "graph.hold_max_result_bytes",
      "graph.hold_max_per_person",
      "graph.hold_idle_minutes",
    ],
    visible: (access) => access.orgId !== undefined && access.permissions.has("settings:read"),
  },
  {
    id: "org-plugins",
    group: "org",
    kind: "pluginsOrg",
    label: "settings.section.orgPlugins.label",
    lead: "settings.section.orgPlugins.lead",
    keywords: "settings.section.orgPlugins.keywords",
    visible: (access) => access.orgId !== undefined && access.permissions.has("plugins:configure"),
  },
  {
    // Board Settings075.dc.html, frame 11 (docs/api/plugins.md, "App plugins").
    id: "org-apps",
    group: "org",
    kind: "appsOrg",
    label: "settings.section.orgApps.label",
    lead: "settings.section.orgApps.lead",
    keywords: "settings.section.orgApps.keywords",
    visible: (access) => access.orgId !== undefined && access.permissions.has("plugins:configure"),
  },
  {
    id: "profile",
    group: "personal",
    kind: "profile",
    label: "settings.section.profile.label",
    lead: "settings.section.profile.lead",
    keywords: "settings.section.profile.keywords",
    visible: () => true,
  },
  {
    // Frame 4A of the board docs/design/blueprint/Identity.dc.html.
    id: "account-security",
    group: "personal",
    kind: "accountSecurity",
    label: "settings.section.accountSecurity.label",
    lead: "settings.section.accountSecurity.lead",
    keywords: "settings.section.accountSecurity.keywords",
    visible: () => true,
  },
  {
    // Konto > Meine Freigaben (board frame 13).
    id: "my-shares",
    group: "personal",
    kind: "myShares",
    label: "settings.section.myShares.label",
    lead: "settings.section.myShares.lead",
    keywords: "settings.section.myShares.keywords",
    visible: (access) => access.orgId !== undefined,
  },
  {
    id: "shortcuts",
    group: "personal",
    kind: "shortcuts",
    label: "settings.section.shortcuts.label",
    lead: "settings.section.shortcuts.lead",
    keywords: "settings.section.shortcuts.keywords",
    visible: () => true,
  },
  {
    id: "transfer",
    group: "footer",
    kind: "transfer",
    label: "settings.section.transfer.label",
    lead: "settings.section.transfer.lead",
    keywords: "settings.section.transfer.keywords",
    visible: (access) =>
      access.permissions.isServerAdmin ||
      (access.orgId !== undefined && access.permissions.has("settings:write")),
  },
  {
    id: "about",
    group: "footer",
    kind: "about",
    label: "settings.section.about.label",
    lead: "settings.section.about.lead",
    keywords: "settings.section.about.keywords",
    visible: () => true,
  },
];

/** The sections of the product. */
export const SECTIONS: readonly SectionDef[] = ALL_SECTIONS.filter(
  (section) => section.hidden !== true,
);

export function findSection(id: string): SectionDef | undefined {
  return SECTIONS.find((section) => section.id === id);
}

/**
 * The update settings that have their one place on the Updates page (board Updates.dc.html, the
 * status strip): the section links there instead of a second set of controls, and a search for
 * one of them opens that page at its cell (`/admin/server/updates#updates.channel`).
 */
export const UPDATES_PAGE_KEYS: readonly string[] = [
  "updates.channel",
  "updates.check_daily",
  "updates.window",
];

/**
 * The element id of a setting's row in a section: an organization's settings carry an `org.`
 * prefix.
 */
export function rowId(section: SectionDef, key: string): string {
  // The texts of the sign-in page are four rows, each with a field per language.
  if (key === "signin.texts") {
    return "signin.welcome";
  }
  return section.group === "org" ? `org.${key}` : key;
}
