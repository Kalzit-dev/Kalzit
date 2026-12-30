import { CutText } from "../../../../ui/src/components/CutText";
import { CUT_TEXT } from "./CutText.spec";
import type { ExampleProps } from "./types";

/**
 * The page CutText: a panel title in a column. Narrow, it is cut and whole in its title; wide,
 * it fits and has none.
 */
export default function CutTextExample({ locale, values }: ExampleProps) {
  return (
    <div className={values.width === "wide" ? "s-column s-column--wide" : "s-column"}>
      <CutText className="truncate" text={CUT_TEXT[locale]} />
    </div>
  );
}
