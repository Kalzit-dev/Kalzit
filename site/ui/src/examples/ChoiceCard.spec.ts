import { attrs, oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const CHOICE_CARD_TEXT = {
  en: {
    label: "Second step at sign-in",
    passkey: "Passkey",
    passkeyText: "Your device confirms with a fingerprint, your face or its PIN.",
    recommended: "recommended",
    app: "Authenticator app",
    appText: "You type a code from an app on your phone.",
    theme: "Theme",
    themes: ["Light", "Dark", "Paper"],
  },
  de: {
    label: "Zweiter Schritt bei der Anmeldung",
    passkey: "Passkey",
    passkeyText: "Dein Gerät bestätigt mit Fingerabdruck, Gesicht oder seiner PIN.",
    recommended: "empfohlen",
    app: "Authenticator-App",
    appText: "Du tippst einen Code aus einer App auf deinem Telefon ein.",
    theme: "Darstellung",
    themes: ["Hell", "Dunkel", "Papier"],
  },
};

export const spec: ExampleSpec = {
  height: 230,
  align: "stretch",
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["radio", "with a radio button", "mit Radiobutton"],
      ["mark", "with an icon", "mit Icon"],
      ["picture", "as pictures", "als Bilder"],
    ),
  ],
  imports: { Radio: ["RadioGroup"], ChoiceCard: ["ChoiceCard", "PictureTile"] },
  code: (values, locale) => {
    const text = CHOICE_CARD_TEXT[locale];
    if (values.kind === "picture") {
      return [
        `<RadioGroup label="${text.theme}" columns={3} value={theme} onChange={setTheme}>`,
        `  <PictureTile value="light" label="${text.themes[0]}" picture={<Preview theme="light" />} />`,
        "  …",
        "</RadioGroup>",
      ].join("\n");
    }
    const mark = values.kind === "mark" ? ' mark={<Icon name="passkey" />}' : "";
    return [
      `<RadioGroup label="${text.label}" value={way} onChange={setWay}>`,
      `  <ChoiceCard${attrs({ value: "passkey", label: text.passkey, note: text.recommended, description: text.passkeyText })}${mark} />`,
      "  …",
      "</RadioGroup>",
    ].join("\n");
  },
};
