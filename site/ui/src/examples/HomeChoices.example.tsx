import { type ChangeEvent, useState } from "react";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { Switch } from "../../../../ui/src/components/Switch";
import { Tag } from "../../../../ui/src/components/Tag";
import type { ExampleProps } from "./types";

const TEXT = {
  en: {
    tips: "Show tips",
    view: "View",
    table: "Table",
    documents: "Documents",
    graph: "Graph",
    tag: "region = eu",
  },
  de: {
    tips: "Tipps anzeigen",
    view: "Ansicht",
    table: "Tabelle",
    documents: "Dokumente",
    graph: "Graph",
    tag: "region = eu",
  },
};

type Shape = "table" | "documents" | "graph";

/** The start page's card "Choices": Switch, SegmentedControl and Tag, chosen with a quiet fill. */
export default function HomeChoices({ locale }: ExampleProps) {
  const text = TEXT[locale];
  const [on, setOn] = useState(true);
  const [shape, setShape] = useState<Shape>("table");
  const [chosen, setChosen] = useState(true);
  return (
    <>
      <Switch
        checked={on}
        onChange={(event: ChangeEvent<HTMLInputElement>) => setOn(event.target.checked)}
        aria-label={text.tips}
      />
      <SegmentedControl
        label={text.view}
        value={shape}
        onChange={setShape}
        options={[
          { value: "table", label: text.table },
          { value: "documents", label: text.documents },
          { value: "graph", label: text.graph },
        ]}
      />
      <Tag mono selected={chosen} onToggle={setChosen}>
        {text.tag}
      </Tag>
    </>
  );
}
