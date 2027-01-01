import { Button } from "../../../../ui/src/components/Button";
import { Field, Input } from "../../../../ui/src/components/Field";
import { Form, FormActions } from "../../../../ui/src/components/Form";
import { FORM_TEXT } from "./Form.spec";
import type { ExampleProps } from "./types";

/** The page Form: two fields and their buttons; Enter in a field sends it. */
export default function FormExample({ locale }: ExampleProps) {
  const text = FORM_TEXT[locale];
  return (
    <Form onSubmit={(event) => event.preventDefault()}>
      <Field label={text.name}>
        <Input defaultValue={text.value} />
      </Field>
      <Field label={text.note} hint={text.noteHint}>
        <Input />
      </Field>
      <FormActions>
        <Button type="submit" variant="primary">
          {text.save}
        </Button>
        <Button>{text.cancel}</Button>
      </FormActions>
    </Form>
  );
}
