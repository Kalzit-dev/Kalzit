import { useState } from "react";
import { Tag } from "../../../../ui/src/components/Tag";
import { TAG_TEXT } from "./Tag.spec";
import type { ExampleProps } from "./types";

/** The page Tag: a filter value as a chip, plain, removable or a toggle. */
export default function TagExample({ locale, values }: ExampleProps) {
  const text = TAG_TEXT[locale];
  const [chosen, setChosen] = useState(true);
  const [removed, setRemoved] = useState(false);
  switch (values.kind) {
    case "mono":
      return <Tag mono>{text.value}</Tag>;
    case "remove":
      return removed ? null : (
        <Tag mono onRemove={() => setRemoved(true)} removeLabel={text.remove}>
          {text.value}
        </Tag>
      );
    case "toggle":
      return (
        <Tag mono selected={chosen} onToggle={setChosen}>
          {text.value}
        </Tag>
      );
    default:
      return <Tag>{text.value}</Tag>;
  }
}
