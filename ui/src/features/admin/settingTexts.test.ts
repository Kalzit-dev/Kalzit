import { describe, expect, it } from "vitest";
import type { SettingKey } from "../../api/generated/shapes";
import { de, en } from "../../i18n/catalogs";
import { generatedUnion } from "../../test/generated";
import { isKnownSetting, settingMessage } from "./adminTexts";

/** The settings registry of the server (server/src/settings.rs), read from the generated types. */
const KEYS = generatedUnion("SettingKey") as SettingKey[];
const PREFIX = "admin.settings.";
/** The sign-in page's settings have their texts in its own area. */
const PAGE_PREFIX = "signInPage.setting.";
const PARTS = ["label", "description"] as const;
const catalogs: Record<string, Record<string, string>> = { de, en };

describe("setting texts", () => {
  // The UI shows its own label and description per setting, never the server's English text.
  it.each(KEYS)("has a label and a description in German and English for %s", (key) => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      for (const part of PARTS) {
        const message = catalog[settingMessage(key, part)];
        expect(message?.trim() ?? "", `${language}:${key}.${part}`).not.toBe("");
      }
    }
  });

  it("keeps no texts for settings the server does not have", () => {
    const used = new Set<string>(
      KEYS.flatMap((key) => PARTS.map((one) => settingMessage(key, one))),
    );
    const part = new RegExp(`\\.(${PARTS.join("|")})$`);
    for (const [language, catalog] of Object.entries(catalogs)) {
      const leftover = Object.keys(catalog)
        .filter((key) => [PREFIX, PAGE_PREFIX].some((prefix) => key.startsWith(prefix)))
        .filter((key) => part.test(key) && !used.has(key));
      expect(leftover, language).toEqual([]);
    }
  });

  it("knows every setting, the sign-in page's too", () => {
    expect(KEYS.filter((key) => !isKnownSetting(key))).toEqual([]);
    expect(settingMessage("signin.layout", "label")).toBe("signInPage.setting.layout.label");
  });

  it("gives every setting its own label", () => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      const labels = KEYS.map((key) => catalog[settingMessage(key, "label")]);
      expect(new Set(labels).size, language).toBe(KEYS.length);
    }
  });
});
