import { useState } from "react";
import { Dialog } from "../../../../ui/src/components/Dialog";
import { DialogTrigger } from "../../../../ui/src/components/DialogTrigger";
import { Hint } from "../../../../ui/src/components/Hint";
import { Icon } from "../../../../ui/src/components/Icon";
import { DIALOG_TRIGGER_TEXT } from "./DialogTrigger.spec";
import type { ExampleProps } from "./types";

/** The page DialogTrigger: a button with the look of its place that opens a dialog. */
export default function DialogTriggerExample({ locale }: ExampleProps) {
  const text = DIALOG_TRIGGER_TEXT[locale];
  const [open, setOpen] = useState(false);
  return (
    <>
      <DialogTrigger className="s-trigger" onOpen={() => setOpen(true)}>
        <Icon name="search" />
        {text.open}
      </DialogTrigger>
      <Dialog open={open} title={text.title} size="small" onClose={() => setOpen(false)}>
        <Hint>{text.body}</Hint>
      </Dialog>
    </>
  );
}
