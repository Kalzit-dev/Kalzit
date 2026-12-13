import { EmptyState } from "../../../../ui/src/components/EmptyState";
import { PATTERN_EMPTY_TEXT } from "./PatternEmptyNoRight.spec";
import type { ExampleProps } from "./types";

/** Pattern Empty states, “Without the right”: the sentence, no button that would only refuse. */
export default function PatternEmptyNoRight({ locale }: ExampleProps) {
  const text = PATTERN_EMPTY_TEXT[locale];
  return (
    <EmptyState icon="dashboards" title={text.title}>
      {text.text}
    </EmptyState>
  );
}
