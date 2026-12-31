/**
 * The settings that live in the server's configuration (`config_backed` in
 * server/src/settings.rs): `KALZIT_<SECTION>_<KEY>` holds them, `KALZIT_SETTING_<KEY>` every other.
 * environment.test.ts compares the list with the server's.
 */
export const CONFIGURATION_KEYS: ReadonlySet<string> = new Set([
  "sessions.lifetime_hours",
  "sessions.idle_timeout_hours",
  "server.http_addr",
  "server.https_addr",
  "server.public_url",
  "server.redirect_http_to_https",
  "server.base_path",
  "tls.cert_file",
  "tls.min_version",
  "tls.reload_interval_secs",
  "security.trusted_proxies",
  "security.forwarded_headers",
  "security.hsts",
  "security.hsts_max_age_secs",
  "security.login_max_failures",
  "security.login_window_secs",
  "security.setup_max_failures",
  "security.setup_window_secs",
  "paths.plugins_dir",
  "log.level",
  "log.format",
  "log.event_log",
  "metrics.enabled",
  "metrics.allowed_networks",
]);

/** The variable that holds a setting in the environment. */
export function environmentName(key: string): string {
  const name = key.toUpperCase().replaceAll(".", "_");
  return CONFIGURATION_KEYS.has(key) ? `KALZIT_${name}` : `KALZIT_SETTING_${name}`;
}
