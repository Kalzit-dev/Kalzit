import type { ExampleSpec } from "./types";

export const NAV_TOGGLE_TEXT = {
  en: { label: "Pages under Dashboards", pages: ["All dashboards", "Playlists"] },
  de: { label: "Seiten unter Dashboards", pages: ["Alle Dashboards", "Wiedergabelisten"] },
};

export const spec: ExampleSpec = {
  height: 160,
  align: "start",
  imports: { NavToggle: ["NavToggle"] },
  code: (_values, locale) =>
    [
      `<NavToggle label="${NAV_TOGGLE_TEXT[locale].label}" expanded={open} controls={open ? id : undefined} className="nav__toggle" onClick={toggle}>`,
      '  <Icon name={open ? "chevronUp" : "chevronDown"} />',
      "</NavToggle>",
    ].join("\n"),
};
