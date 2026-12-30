import { attrs, onOff } from "./options";
import type { ExampleSpec } from "./types";

export const TABLE_TEXT = {
  en: {
    caption: "Data sources",
    name: "Name",
    kind: "Kind",
    status: "Status",
    actions: "Actions",
    edit: "Edit",
    rows: [
      { name: "Orders", kind: "PostgreSQL", status: "Connected" },
      { name: "Fraud rings", kind: "Neo4j", status: "Connected" },
      { name: "Catalog", kind: "MongoDB", status: "Not tested" },
    ],
  },
  de: {
    caption: "Datenquellen",
    name: "Name",
    kind: "Art",
    status: "Status",
    actions: "Aktionen",
    edit: "Bearbeiten",
    rows: [
      { name: "Bestellungen", kind: "PostgreSQL", status: "Verbunden" },
      { name: "Betrugsringe", kind: "Neo4j", status: "Verbunden" },
      { name: "Katalog", kind: "MongoDB", status: "Nicht getestet" },
    ],
  },
};

/**
 * Table with its parts, as it is by default: it stacks its rows where the window is narrow, and
 * the example's frame is. “Stack on phones” off shows it as a table there too.
 */
export const spec: ExampleSpec = {
  height: 180,
  align: "stretch",
  options: [
    onOff("compact", { en: "Compact", de: "Kompakt" }),
    onOff("stack", { en: "Stack on phones", de: "Auf Telefonen stapeln" }, true),
  ],
  imports: {
    Button: ["Button"],
    Table: ["Table", "TableHead", "TableBody", "TableRow", "TableHeader", "TableCell"],
  },
  code: (values, locale) => {
    const text = TABLE_TEXT[locale];
    const row = text.rows[0] ?? { name: "", kind: "", status: "" };
    return [
      `<Table${values.stack === "on" ? "" : " stack={false}"}${attrs({ compact: values.compact === "on" })}>`,
      "  <TableHead>",
      "    <TableRow>",
      `      <TableHeader>${text.name}</TableHeader>`,
      `      <TableHeader>${text.kind}</TableHeader>`,
      `      <TableHeader>${text.status}</TableHeader>`,
      "      <TableHeader actions>",
      `        <span className="visually-hidden">${text.actions}</span>`,
      "      </TableHeader>",
      "    </TableRow>",
      "  </TableHead>",
      "  <TableBody>",
      "    <TableRow>",
      `      <TableCell>${row.name}</TableCell>`,
      `      <TableCell label="${text.kind}" muted>${row.kind}</TableCell>`,
      `      <TableCell label="${text.status}">${row.status}</TableCell>`,
      "      <TableCell actions>",
      `        <Button variant="ghost" size="small">${text.edit}</Button>`,
      "      </TableCell>",
      "    </TableRow>",
      "  </TableBody>",
      "</Table>",
    ].join("\n");
  },
};
