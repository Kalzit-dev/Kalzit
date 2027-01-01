import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { MultiSelect } from "../../../../ui/src/components/MultiSelect";
import { SourceMark } from "../../../../ui/src/components/SourceMark";
import { MULTI_TEXT } from "./MultiSelect.spec";
import type { ExampleProps } from "./types";

const TYPES = ["postgres", "prometheus", "neo4j"] as const;

/** The page MultiSelect: the sources of a question, each with its mark and its type. */
export default function MultiSelectExample({ locale, values }: ExampleProps) {
  const text = MULTI_TEXT[locale];
  const [chosen, setChosen] = useState<readonly string[]>(["postgres"]);
  const inline = values.appearance === "inline";
  const select = (
    <MultiSelect
      label={text.label}
      appearance={inline ? "inline" : "field"}
      value={chosen}
      onChange={setChosen}
      options={TYPES.map((type, index) => ({
        value: type,
        label: text.names[index] ?? type,
        detail: text.kinds[index],
        leading: <SourceMark type={type} size="small" />,
        disabledReason: values.reason === "on" && type === "neo4j" ? text.reason : undefined,
      }))}
      max={values.max === "on" ? 2 : undefined}
      maxHint={values.max === "on" ? text.max : undefined}
      disabled={values.disabled === "on"}
    />
  );
  return inline ? select : <Field label={text.label}>{select}</Field>;
}
