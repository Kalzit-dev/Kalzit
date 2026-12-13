import { EmptyState } from "../../../../ui/src/components/EmptyState";
import { EMPTY_TEXT } from "./EmptyState.spec";
import type { ExampleProps } from "./types";

/** The page EmptyState: a list with nothing in it yet says why and offers the way on. */
export default function EmptyStateExample({ locale, values }: ExampleProps) {
  const text = EMPTY_TEXT[locale];
  return (
    <EmptyState
      icon="dashboards"
      title={text.title}
      action={
        values.action === "on"
          ? { label: text.action, icon: "plus", onClick: () => undefined }
          : undefined
      }
    >
      {text.text}
    </EmptyState>
  );
}
