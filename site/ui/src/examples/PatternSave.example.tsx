import { Button } from "../../../../ui/src/components/Button";
import { Field, Input } from "../../../../ui/src/components/Field";
import { PATTERN_SAVE_TEXT } from "./PatternSave.spec";
import type { ExampleProps } from "./types";

/** Pattern Forms, “One Save”: the error stands at the field it belongs to. */
export default function PatternSave({ locale }: ExampleProps) {
  const text = PATTERN_SAVE_TEXT[locale];
  return (
    <div className="s-stack">
      <Field label={text.server} error={text.error}>
        <Input defaultValue="smtp.example.org" />
      </Field>
      <Field label={text.user}>
        <Input defaultValue="kalzit" />
      </Field>
      <div className="s-buttons">
        <Button>{text.test}</Button>
        <Button variant="primary">{text.save}</Button>
      </div>
    </div>
  );
}
