import { Hint } from "../../../../ui/src/components/Hint";
import { HINT_TEXT } from "./Hint.spec";
import type { ExampleProps } from "./types";

/** The page Hint: one quiet line. */
export default function HintExample({ locale }: ExampleProps) {
  return <Hint>{HINT_TEXT[locale]}</Hint>;
}
