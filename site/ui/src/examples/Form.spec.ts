import type { ExampleSpec } from "./types";

export const FORM_TEXT = {
  en: {
    name: "Name",
    value: "Production",
    note: "Note",
    noteHint: "Everyone in the organization can read it.",
    save: "Save",
    cancel: "Cancel",
  },
  de: {
    name: "Name",
    value: "Produktion",
    note: "Notiz",
    noteHint: "Alle in der Organisation können sie lesen.",
    save: "Speichern",
    cancel: "Abbrechen",
  },
};

export const spec: ExampleSpec = {
  height: 260,
  align: "stretch",
  imports: { Form: ["Form", "FormActions"] },
  code: (_values, locale) => {
    const text = FORM_TEXT[locale];
    return [
      "<Form onSubmit={save}>",
      `  <Field label="${text.name}"><Input … /></Field>`,
      `  <Field label="${text.note}" hint="${text.noteHint}"><Input … /></Field>`,
      "  <FormActions>",
      `    <Button type="submit" variant="primary">${text.save}</Button>`,
      `    <Button onClick={cancel}>${text.cancel}</Button>`,
      "  </FormActions>",
      "</Form>",
    ].join("\n");
  },
};
