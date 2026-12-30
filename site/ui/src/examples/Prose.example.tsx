import { Prose } from "../../../../ui/src/components/Prose";
import { PROSE_TEXT, proseMarkdown } from "./Prose.spec";
import type { ExampleProps } from "./types";

/** The page Prose: an answer as Markdown, also while it still arrives. */
export default function ProseExample({ locale, values }: ExampleProps) {
  return (
    <Prose
      text={proseMarkdown(PROSE_TEXT[locale])}
      streaming={values.streaming === "on"}
      muted={values.muted === "on"}
    />
  );
}
