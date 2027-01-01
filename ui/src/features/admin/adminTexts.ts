import type { SettingKey } from "../../api/generated/shapes";
import { catalogs, hasMessage, type MessageKey, type Translate } from "../../i18n/i18n";
import type { Setting } from "./api";
import * as shared from "./catalog";
import * as settings from "./settingTexts";

/**
 * The names of settings and audit actions for the administration: those of settingTexts.ts and
 * catalog.ts, and those of the sign-in page, which only these pages show and which load with them
 * (area signInPage). Nothing of the first page load may import this module.
 */

/** The settings with their texts in the area signInPage, by their name there. */
const SIGN_IN_PAGE = {
  "signin.layout": "layout",
  "signin.form_side": "form_side",
  "signin.picture_focus": "picture_focus",
  "signin.picture_dim": "picture_dim",
  "signin.scheme": "scheme",
  "signin.accent": "accent",
  "signin.logo_size": "logo_size",
  "signin.logo_position": "logo_position",
  "signin.links": "links",
  "signin.banner": "banner",
  "signin.texts": "texts",
  "signin.methods": "methods",
} as const satisfies Partial<Record<SettingKey, string>>;

export type SignInPageSetting = keyof typeof SIGN_IN_PAGE;

const AUDIT = "signInPage.audit.";
const SERVER_REASON = "sign_in_page.";

function ofSignInPage(key: string): key is SignInPageSetting {
  return Object.hasOwn(SIGN_IN_PAGE, key);
}

/**
 * The text of a refusal that concerns the sign-in page (`sign_in_page.last_method`): its texts are
 * not among the shared reasons. Undefined for every other reason.
 */
export function signInPageReason(
  t: Translate,
  reason: string,
  params?: Record<string, string | number>,
): string | undefined {
  const key = `signInPage.reason.${reason.slice(SERVER_REASON.length)}`;
  return reason.startsWith(SERVER_REASON) && hasMessage(key) ? t(key, params) : undefined;
}

/** The catalog key of a setting's label or description. */
export function settingMessage(key: SettingKey, part: "label" | "description"): MessageKey {
  return ofSignInPage(key)
    ? `signInPage.setting.${SIGN_IN_PAGE[key]}.${part}`
    : settings.settingMessage(key, part);
}

/** Whether the UI has texts for a setting; a newer server may send keys this UI does not know. */
export function isKnownSetting(key: string): key is SettingKey {
  return ofSignInPage(key) || settings.isKnownSetting(key);
}

/** A setting's label and description in the user's language, the server's text as fallback. */
export function settingText(
  t: Translate,
  setting: Pick<Setting, "key" | "description">,
): settings.SettingText {
  return ofSignInPage(setting.key)
    ? {
        label: t(settingMessage(setting.key, "label")),
        description: t(settingMessage(setting.key, "description")),
        fromServer: false,
      }
    : settings.settingText(t, setting);
}

/** A setting's name in notices and dialogs: its label, or the key for a setting not known here. */
export function settingName(t: Translate, key: string): string {
  return isKnownSetting(key) ? t(settingMessage(key, "label")) : key;
}

/** A readable name for an audit action, or the action itself where this UI has none. */
export function auditActionLabel(t: Translate, action: string): string {
  const key = `${AUDIT}${action}`;
  const known = Object.hasOwn(catalogs.en ?? catalogs.de ?? {}, key);
  return known && hasMessage(key) ? t(key) : shared.auditActionLabel(t, action);
}

/** The audit actions with a readable name, for the action filter. */
export function knownAuditActions(): string[] {
  const own = Object.keys(catalogs.en ?? catalogs.de ?? {})
    .filter((key) => key.startsWith(AUDIT))
    .map((key) => key.slice(AUDIT.length));
  return [...shared.knownAuditActions(), ...own];
}
