import { useId, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { EditorFrame } from "../../../../ui/src/components/EditorFrame";
import { Textarea } from "../../../../ui/src/components/Field";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { EDITOR_TEXT } from "./EditorFrame.spec";
import type { ExampleProps } from "./types";

/** The page EditorFrame: a Cypher query with its switch, its actions and its help. */
export default function EditorFrameExample({ locale, values }: ExampleProps) {
  const text = EDITOR_TEXT[locale];
  const id = useId();
  const [language, setLanguage] = useState<"pattern" | "cypher">("cypher");
  const wrong = values.error === "on";
  return (
    <EditorFrame
      head={
        <SegmentedControl
          size="small"
          label={text.label}
          value={language}
          onChange={setLanguage}
          options={[
            { value: "pattern", label: text.pattern },
            { value: "cypher", label: "Cypher" },
          ]}
        />
      }
      headEnd={
        <Button variant="ghost" size="small">
          {text.explain}
        </Button>
      }
      foot={
        <Button variant="ghost" size="small">
          {text.macros}
        </Button>
      }
      status={text.status}
      help={text.help}
      helpLabel={text.helpLabel}
      helpId={`${id}-help`}
      error={wrong ? text.error : undefined}
      errorId={`${id}-error`}
    >
      <Textarea
        bare
        mono
        autoGrow
        minRows={2}
        aria-label={text.query}
        aria-invalid={wrong}
        aria-describedby={wrong ? `${id}-error ${id}-help` : `${id}-help`}
        defaultValue={
          wrong
            ? "MATCH (p:Person-[:KNOWS]->(q)\nRETURN p, q"
            : "MATCH (p:Person)-[:KNOWS]->(q)\nRETURN p, q"
        }
      />
    </EditorFrame>
  );
}
