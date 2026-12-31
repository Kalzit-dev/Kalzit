import { useEffect, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { Dialog, type DialogSize } from "../../../../ui/src/components/Dialog";
import { Field, Input } from "../../../../ui/src/components/Field";
import { DIALOG_TEXT } from "./Dialog.spec";
import type { ExampleProps } from "./types";

/** The page Dialog: a button opens a dialog with a field, Cancel and the action. */
export default function DialogExample({ locale, values }: ExampleProps) {
  const text = DIALOG_TEXT[locale];
  const [open, setOpen] = useState(values.open === "on");
  useEffect(() => setOpen(values.open === "on"), [values.open]);
  const close = () => setOpen(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{text.open}</Button>
      <Dialog
        open={open}
        title={text.title}
        size={(values.size ?? "small") as DialogSize}
        onClose={close}
        footer={
          <>
            <Button onClick={close}>{text.cancel}</Button>
            <Button variant="primary" onClick={close}>
              {text.rename}
            </Button>
          </>
        }
      >
        <Field label={text.name}>
          <Input defaultValue={text.value} />
        </Field>
      </Dialog>
    </>
  );
}
