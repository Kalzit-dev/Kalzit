import type { ExampleSpec } from "./types";

export const FILE_VALUES_TEXT = {
  en: {
    address: "Address",
    addressHelp: "Where the server listens.",
    folder: "Data directory",
    links: "Public links",
    off: "off",
  },
  de: {
    address: "Adresse",
    addressHelp: "Wo der Server lauscht.",
    folder: "Datenverzeichnis",
    links: "Öffentliche Links",
    off: "aus",
  },
};

export const spec: ExampleSpec = {
  height: 330,
  align: "stretch",
  imports: { FileValuesCard: ["FileValuesCard"] },
  code: (_values, locale) => {
    const text = FILE_VALUES_TEXT[locale];
    return [
      "<FileValuesCard",
      "  values={[",
      `    { id: "address", label: "${text.address}", help: "${text.addressHelp}", value: "0.0.0.0:3000", mono: true, source: "server.http_addr", isDefault: true },`,
      `    { id: "folder", label: "${text.folder}", value: "/srv/kalzit", mono: true, source: "server.data_dir" },`,
      `    { id: "links", label: "${text.links}", value: "${text.off}", source: "KALZIT_SHARING_PUBLIC" },`,
      "  ]}",
      "/>",
    ].join("\n");
  },
};
