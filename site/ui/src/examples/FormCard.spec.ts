import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const FORM_CARD_TEXT = {
  en: {
    title: "Mail server",
    host: "Host",
    port: "Port",
    user: "User name",
    test: "Test",
    save: "Save",
    passed: "The test mail was sent.",
  },
  de: {
    title: "Mailserver",
    host: "Host",
    port: "Port",
    user: "Benutzername",
    test: "Testen",
    save: "Speichern",
    passed: "Die Testmail wurde gesendet.",
  },
};

export const spec: ExampleSpec = {
  height: 320,
  align: "stretch",
  options: [onOff("result", { en: "With a result", de: "Mit einem Ergebnis" })],
  imports: { FormCard: ["FormCard", "FieldRow"] },
  code: (values, locale) => {
    const text = FORM_CARD_TEXT[locale];
    return [
      "<FormCard",
      `  title="${text.title}"`,
      ...(values.result === "on"
        ? [`  result={<Notice tone="success">${text.passed}</Notice>}`]
        : []),
      `  actions={<><Button>${text.test}</Button><Button type="submit" variant="primary">${text.save}</Button></>}`,
      "  onSubmit={save}",
      ">",
      '  <FieldRow layout="lead">',
      `    <Field label="${text.host}"><Input … /></Field>`,
      `    <Field label="${text.port}"><Input … /></Field>`,
      "  </FieldRow>",
      `  <Field label="${text.user}"><Input … /></Field>`,
      "</FormCard>",
    ].join("\n");
  },
};
