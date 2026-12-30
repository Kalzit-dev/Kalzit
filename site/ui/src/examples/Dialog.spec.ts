import { attrs, onOff, overPage } from "./options";
import type { ExampleSpec } from "./types";

export const DIALOG_TEXT = {
  en: {
    open: "Rename dashboard",
    title: "Rename dashboard",
    name: "Name",
    value: "Service health",
    cancel: "Cancel",
    rename: "Rename",
  },
  de: {
    open: "Dashboard umbenennen",
    title: "Dashboard umbenennen",
    name: "Name",
    value: "Zustand der Dienste",
    cancel: "Abbrechen",
    rename: "Umbenennen",
  },
};

/**
 * Dialog opens from a button and only inside its frame, never over the documentation (board
 * UiSite, frame 12); the option “Open” shows it at once.
 */
export const spec: ExampleSpec = {
  height: 120,
  options: [
    overPage(onOff("open", { en: "Open", de: "Offen" })),
    {
      id: "size",
      cases: false,
      label: { en: "Size", de: "Größe" },
      values: [{ value: "small" }, { value: "medium" }, { value: "large" }],
      default: "small",
    },
  ],
  imports: { Button: ["Button"], Dialog: ["Dialog"], Field: ["Field", "Input"] },
  code: (values, locale) => {
    const text = DIALOG_TEXT[locale];
    return [
      `<Dialog${attrs({ title: text.title, size: values.size === "small" ? null : values.size })}`,
      "  onClose={close}",
      "  footer={",
      "    <>",
      `      <Button onClick={close}>${text.cancel}</Button>`,
      `      <Button variant="primary" onClick={rename}>${text.rename}</Button>`,
      "    </>",
      "  }",
      ">",
      `  <Field${attrs({ label: text.name })}>`,
      `    <Input defaultValue="${text.value}" />`,
      "  </Field>",
      "</Dialog>",
    ].join("\n");
  },
};
