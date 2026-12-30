import { useState } from "react";
import { Field } from "../../../../ui/src/components/Field";
import { TagInput } from "../../../../ui/src/components/TagInput";
import { TAG_INPUT_TEXT } from "./TagInput.spec";
import type { ExampleProps } from "./types";

/** The page TagInput: the fields of a source that are left out, each a tag. */
export default function TagInputExample({ locale, values }: ExampleProps) {
  const text = TAG_INPUT_TEXT[locale];
  const [names, setNames] = useState<readonly string[]>(["iban", "customer.email"]);
  const [typed, setTyped] = useState<string | readonly string[]>("");
  const readOnly = values.state === "readOnly";
  return (
    <Field label={text.label} hint={readOnly ? undefined : text.hint}>
      <TagInput
        label={text.label}
        tags={names.map((name) => ({ key: name, text: name, removeLabel: text.remove(name) }))}
        value={typed}
        onValueChange={setTyped}
        onAdd={(texts) => {
          setNames([...new Set([...names, ...texts])]);
          setTyped("");
        }}
        onRemove={(key) => setNames(names.filter((name) => name !== key))}
        placeholder={text.placeholder}
        mono={values.mono === "on"}
        busy={values.state === "busy" ? text.busy : undefined}
        readOnly={readOnly}
        empty={text.empty}
      />
    </Field>
  );
}
