import type { ExampleSpec } from "./types";

export const FILE_VALUES_TEXT = {
  en: {
    address: "Address",
    addressHelp: "Where the server listens.",
    folder: "Data folder",
    tls: "Lowest TLS version",
  },
  de: {
    address: "Adresse",
    addressHelp: "Wo der Server lauscht.",
    folder: "Datenordner",
    tls: "Mindestversion von TLS",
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
      `    { id: "folder", label: "${text.folder}", value: "/srv/kalzit", mono: true, source: "paths.data_dir" },`,
      `    { id: "tls", label: "${text.tls}", value: "1.3", source: "KALZIT_TLS_MIN_VERSION" },`,
      "  ]}",
      "/>",
    ].join("\n");
  },
};
