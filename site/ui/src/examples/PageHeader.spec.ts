import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const PAGE_HEADER_TEXT = {
  en: {
    back: "Back to administration",
    title: "Members",
    lead: "Who belongs to this organization, and what each may do.",
    help: "In the handbook",
    invite: "Invite",
    export: "Export",
    copy: "Copy link",
  },
  de: {
    back: "Zurück zur Verwaltung",
    title: "Mitglieder",
    lead: "Wer zu dieser Organisation gehört und was jeder darf.",
    help: "Im Handbuch",
    invite: "Einladen",
    export: "Exportieren",
    copy: "Link kopieren",
  },
};

export const spec: ExampleSpec = {
  height: 230,
  align: "stretch",
  options: [
    onOff("back", { en: "Way back", de: "Weg zurück" }),
    onOff("menu", { en: "Menu", de: "Menü" }, true),
  ],
  imports: { PageHeader: ["PageHeader"] },
  code: (values, locale) => {
    const text = PAGE_HEADER_TEXT[locale];
    return [
      "<PageHeader",
      ...(values.back === "on"
        ? [`  back={<BackLink link={{ to: "/admin" }}>${text.back}</BackLink>}`]
        : []),
      `  title="${text.title}"`,
      `  lead="${text.lead}"`,
      `  help={<HandbookLink target={{ page: "administration" }}>${text.help}</HandbookLink>}`,
      ...(values.menu === "on" ? ["  menu={entries}"] : []),
      `  action={<Button variant="primary">${text.invite}</Button>}`,
      "/>",
    ].join("\n");
  },
};
