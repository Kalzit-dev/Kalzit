import { StateStrip, type StripTone } from "../../../../ui/src/components/StateStrip";
import { STRIP_TEXT } from "./StateStrip.spec";
import type { ExampleProps } from "./types";

/** Minutes after 14:00 at which each stretch starts, with its tone; the strip ends at 17:00. */
const PARTS: readonly (readonly [number, StripTone])[] = [
  [0, "success"],
  [50, "warning"],
  [65, "danger"],
  [100, "muted"],
  [110, "success"],
];
const END = 180;

/** The page StateStrip: an alert rule over three hours. */
export default function StateStripExample({ locale }: ExampleProps) {
  const text = STRIP_TEXT[locale];
  return (
    <div className="s-stack">
      <span>{text.rule}</span>
      <StateStrip
        from={0}
        to={END}
        segments={PARTS.map(([from, tone], index) => ({
          from,
          to: PARTS[index + 1]?.[0] ?? END,
          tone,
          text: text.parts[index] ?? "",
        }))}
      />
    </div>
  );
}
