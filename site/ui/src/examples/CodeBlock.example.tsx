import { CodeBlock } from "../../../../ui/src/components/CodeBlock";
import { CODE, CODE_TEXT } from "./CodeBlock.spec";
import type { ExampleProps } from "./types";

/** The page CodeBlock: a query to read and copy. */
export default function CodeBlockExample({ locale, values }: ExampleProps) {
  const text = CODE_TEXT[locale];
  return (
    <CodeBlock
      code={CODE}
      language="SQL"
      caption={text.caption}
      copyLabel={text.copy}
      maxLines={values.rest === "whole" ? undefined : 3}
      rest={values.rest === "scroll" ? "scroll" : "button"}
      wrap={values.wrap !== "off"}
    />
  );
}
