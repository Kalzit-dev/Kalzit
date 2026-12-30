import { Progress } from "../../../../ui/src/components/Progress";
import { PROGRESS_TEXT } from "./Progress.spec";
import type { ExampleProps } from "./types";

/** The page Progress: how far a download has come, or that it runs while the size is unknown. */
export default function ProgressExample({ locale, values }: ExampleProps) {
  const label = PROGRESS_TEXT[locale].label;
  return values.known === "on" ? <Progress value={40} label={label} /> : <Progress label={label} />;
}
