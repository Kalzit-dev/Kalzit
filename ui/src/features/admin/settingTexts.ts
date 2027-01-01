/**
 * The name and description of every setting. Their texts are an area of their own
 * (i18n/<lang>/admin.settings.json) that loads with the pages that show settings.
 */
import type { SettingKey } from "../../api/generated/shapes";
import { hasMessage, type MessageKey, type Translate } from "../../i18n/i18n";
import type { SignInPageSetting } from "./adminTexts";
import type { Setting } from "./api";
import type { ErrorTexts } from "./errors";

/** Changing a setting the environment or file sets, or a value the server rejects. */
export const SETTING_ERRORS: ErrorTexts = {
  conflict: "admin.settings.notEditable",
  "validation:value": "admin.settings.rejected",
};

/** The settings whose texts are here; those of the sign-in page load with it (adminTexts.ts). */
type SharedSetting = Exclude<SettingKey, SignInPageSetting>;

/**
 * The catalog key of a setting's label or description (`admin.settings.<key>.label`). Typed
 * against the generated registry keys, so a setting the server adds fails the typecheck until
 * both texts exist.
 */
export function settingMessage(key: SharedSetting, part: "label" | "description"): MessageKey {
  return `admin.settings.${key}.${part}`;
}

/** Whether the UI has texts for a setting; a newer server may send keys this UI does not know. */
export function isKnownSetting(key: string): key is SharedSetting {
  return hasMessage(`admin.settings.${key}.label`);
}

export interface SettingText {
  /** Undefined for a setting this UI does not know; the key is then the heading. */
  label: string | undefined;
  description: string;
  /** True when the description is the server's English text, for a setting this UI does not know. */
  fromServer: boolean;
}

/** A setting's label and description in the user's language, the server's text as fallback. */
export function settingText(
  t: Translate,
  setting: Pick<Setting, "key" | "description">,
): SettingText {
  if (isKnownSetting(setting.key)) {
    return {
      label: t(settingMessage(setting.key, "label")),
      description: t(settingMessage(setting.key, "description")),
      fromServer: false,
    };
  }
  return { label: undefined, description: setting.description, fromServer: true };
}

/** A setting's name in notices and dialogs: its label, or the key for a setting not known here. */
export function settingName(t: Translate, key: string): string {
  return isKnownSetting(key) ? t(settingMessage(key, "label")) : key;
}
