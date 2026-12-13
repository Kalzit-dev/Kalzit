import { onOff } from "./options";
import type { ExampleSpec } from "./types";

export const BREADCRUMBS_TEXT = {
  en: { crumbs: ["Dashboards", "Operations", "Service health"], star: "Add to starred" },
  de: { crumbs: ["Dashboards", "Betrieb", "Zustand der Dienste"], star: "Zu den Favoriten" },
};

export const spec: ExampleSpec = {
  height: 88,
  options: [onOff("extra", { en: "Extra", de: "Extra" })],
  imports: { Breadcrumbs: ["Breadcrumbs"] },
  code: (values, locale) => {
    const [first, second, page] = BREADCRUMBS_TEXT[locale].crumbs;
    return [
      "<Breadcrumbs",
      "  crumbs={[",
      `    { label: "${first}", link: { to: "/dashboards" } },`,
      `    { label: "${second}", link: { to: "/dashboards/f/$uid", params: { uid } } },`,
      `    { label: "${page}" },`,
      "  ]}",
      values.extra === "on" ? "  extra={<StarButton />}" : null,
      "/>",
    ]
      .filter((line) => line !== null)
      .join("\n");
  },
};
