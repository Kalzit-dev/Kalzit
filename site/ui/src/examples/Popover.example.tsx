import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { Checkbox } from "../../../../ui/src/components/Checkbox";
import { Hint } from "../../../../ui/src/components/Hint";
import { Popover } from "../../../../ui/src/components/Popover";
import { POPOVER_TEXT } from "./Popover.spec";
import type { ExampleProps } from "./types";

/** The page Popover: a button opens a small box with a note and a choice next to it. */
export default function PopoverExample({ locale, values }: ExampleProps) {
  const text = POPOVER_TEXT[locale];
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(values.open === "on");
  const [every, setEvery] = useState(true);
  useEffect(() => setOpen(values.open === "on"), [values.open]);
  return (
    <>
      <Button
        ref={button}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((shown) => !shown)}
      >
        {text.open}
      </Button>
      <Popover
        id={id}
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={button}
        title={text.title}
        align={values.align === "end" ? "end" : "start"}
      >
        <Hint>{text.hint}</Hint>
        <Checkbox
          label={text.every}
          checked={every}
          onChange={(event) => setEvery(event.target.checked)}
        />
      </Popover>
    </>
  );
}
