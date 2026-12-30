import { useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { ConfirmDialog } from "../../../../ui/src/components/Dialog";
import { PATTERN_CONFIRM_TEXT } from "./PatternConfirm.spec";
import type { ExampleProps } from "./types";

/** Pattern Dialogs, “Before something final”: the dialog opens inside its frame only. */
export default function PatternConfirm({ locale }: ExampleProps) {
  const text = PATTERN_CONFIRM_TEXT[locale];
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        {text.open}
      </Button>
      <ConfirmDialog
        open={open}
        title={text.title}
        confirmLabel={text.confirm}
        onConfirm={close}
        onCancel={close}
      >
        {text.text}
      </ConfirmDialog>
    </>
  );
}
