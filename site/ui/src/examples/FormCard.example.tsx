import { Button } from "../../../../ui/src/components/Button";
import { Field, Input } from "../../../../ui/src/components/Field";
import { FieldRow, FormCard } from "../../../../ui/src/components/FormCard";
import { Notice } from "../../../../ui/src/components/Notice";
import { FORM_CARD_TEXT } from "./FormCard.spec";
import type { ExampleProps } from "./types";

/** The page FormCard: a mail server, tested and then kept with one Save. */
export default function FormCardExample({ locale, values }: ExampleProps) {
  const text = FORM_CARD_TEXT[locale];
  return (
    <FormCard
      title={text.title}
      result={values.result === "on" ? <Notice tone="success">{text.passed}</Notice> : undefined}
      actions={
        <>
          <Button>{text.test}</Button>
          <Button type="submit" variant="primary">
            {text.save}
          </Button>
        </>
      }
      onSubmit={(event) => event.preventDefault()}
    >
      <FieldRow layout="lead">
        <Field label={text.host}>
          <Input mono defaultValue="smtp.example.com" />
        </Field>
        <Field label={text.port}>
          <Input mono inputMode="numeric" defaultValue="587" />
        </Field>
      </FieldRow>
      <Field label={text.user}>
        <Input defaultValue="kalzit" />
      </Field>
    </FormCard>
  );
}
