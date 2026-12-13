import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { Select } from "../../../../ui/src/components/Select";
import { SELECT_TEXT } from "./Select.spec";
import type { ExampleProps } from "./types";

/** The page Select: Kalzit's own select inside a field, with a list of time zones. */
export default function SelectExample({ locale, values }: ExampleProps) {
  const text = SELECT_TEXT[locale];
  const [zone, setZone] = useState("browser");
  return (
    <Field label={text.label}>
      <Select
        value={zone}
        onChange={setZone}
        searchable={values.searchable === "on"}
        disabled={values.disabled === "on"}
      >
        {text.zones.map((name, index) => (
          <option key={name} value={index === 0 ? "browser" : name}>
            {name}
          </option>
        ))}
      </Select>
    </Field>
  );
}
