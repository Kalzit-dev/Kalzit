import { useEffect, useRef, useState } from "react";
import { Input } from "../../../../ui/src/components/Field";
import { FloatingAction } from "../../../../ui/src/components/FloatingAction";
import { FLOATING_TEXT } from "./FloatingAction.spec";
import type { ExampleProps } from "./types";

/** The page FloatingAction: “To the end” over the field of a chat, gone after a press. */
export default function FloatingActionExample({ locale, values }: ExampleProps) {
  const text = FLOATING_TEXT[locale];
  const field = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(values.visible === "on");
  useEffect(() => setVisible(values.visible === "on"), [values.visible]);
  return (
    <div className="s-float">
      <FloatingAction
        icon="arrowDown"
        label={text.end}
        visible={visible}
        focusAfter={field}
        onClick={() => setVisible(false)}
      />
      <Input ref={field} aria-label={text.name} placeholder={text.ask} />
    </div>
  );
}
