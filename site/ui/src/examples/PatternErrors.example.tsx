import { Button } from "../../../../ui/src/components/Button";
import { Field, Input } from "../../../../ui/src/components/Field";
import { FormAlert } from "../../../../ui/src/components/FormAlert";
import { Notice } from "../../../../ui/src/components/Notice";
import { showToast } from "../../../../ui/src/lib/toasts";
import { PATTERN_ERRORS_TEXT } from "./PatternErrors.spec";
import type { ExampleProps } from "./types";

/** Pattern Errors: each error where it belongs, in plain words, with the next step. */
export default function PatternErrors({ locale }: ExampleProps) {
  const text = PATTERN_ERRORS_TEXT[locale];
  return (
    <div className="s-stack">
      <Notice tone="danger" actions={<Button>{text.retry}</Button>}>
        {text.notice}
      </Notice>
      <Field label={text.field} error={text.fieldError}>
        <Input inputMode="numeric" defaultValue="80800" />
      </Field>
      <FormAlert>{text.alert}</FormAlert>
      <div className="s-buttons">
        <Button onClick={() => showToast({ message: text.failed, error: true })}>
          {text.background}
        </Button>
        <Button variant="primary">{text.save}</Button>
      </div>
    </div>
  );
}
