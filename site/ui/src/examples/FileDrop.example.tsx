import { useState } from "react";
import { FileDrop } from "../../../../ui/src/components/FileDrop";
import { FILE_DROP_TEXT } from "./FileDrop.spec";
import type { ExampleProps } from "./types";

/** The page FileDrop: a dashboard file, dropped or chosen; it stays in the browser. */
export default function FileDropExample({ locale, values }: ExampleProps) {
  const text = FILE_DROP_TEXT[locale];
  const [name, setName] = useState<string | null>(null);
  const shown = values.state === "file" ? (name ?? "dashboard.json") : name;
  return (
    <FileDrop
      accept=".json"
      label={text.label}
      hint={shown === null ? text.hint : text.another}
      file={shown === null ? undefined : { name: shown, detail: name === null ? text.size : null }}
      error={values.state === "error" ? text.error : undefined}
      size={values.size === "large" ? "large" : "medium"}
      tile={values.tile === "on"}
      busy={values.state === "busy"}
      disabled={values.state === "disabled"}
      onFile={(file) => setName(file.name)}
    />
  );
}
