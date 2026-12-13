import { Toggletip } from "../../../../ui/src/components/Toggletip";
import { TOGGLETIP_TEXT } from "./Toggletip.spec";
import type { ExampleProps } from "./types";

/** The page Toggletip: a panel title with an info button that explains it. */
export default function ToggletipExample({ locale, values }: ExampleProps) {
  const text = TOGGLETIP_TEXT[locale];
  return (
    <div className="s-row">
      <span>{text.title}</span>
      <Toggletip label={text.label} align={values.align === "end" ? "end" : "start"}>
        {text.text}
      </Toggletip>
    </div>
  );
}
