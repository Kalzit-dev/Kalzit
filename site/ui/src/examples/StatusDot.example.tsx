import { StatusDot } from "../../../../ui/src/components/StatusDot";
import { DOT_TEXT, toneOf } from "./StatusDot.spec";
import type { ExampleProps } from "./types";

/** The page StatusDot: a state beside its word. */
export default function StatusDotExample({ locale, values }: ExampleProps) {
  const tone = toneOf(values.tone);
  return (
    <span>
      <StatusDot tone={tone} /> {DOT_TEXT[locale][tone]}
    </span>
  );
}
