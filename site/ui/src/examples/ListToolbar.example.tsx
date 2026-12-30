import { useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import {
  LabelledSelect,
  ListSearch,
  ListToolbar,
  ListToolbarEnd,
} from "../../../../ui/src/components/ListToolbar";
import { TOOLBAR_TEXT } from "./ListToolbar.spec";
import type { ExampleProps } from "./types";

const SORTS = ["name", "name-desc", "used"] as const;

/** The page ListToolbar: search, sort and an action for the whole list, as above data sources. */
export default function ListToolbarExample({ locale }: ExampleProps) {
  const text = TOOLBAR_TEXT[locale];
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<string>("name");
  return (
    <ListToolbar label={text.label}>
      <ListSearch label={text.search} value={query} onChange={setQuery} />
      <LabelledSelect label={text.sort} value={sort} onChange={setSort}>
        {SORTS.map((key, index) => (
          <option key={key} value={key}>
            {text.sorts[index]}
          </option>
        ))}
      </LabelledSelect>
      <ListToolbarEnd>
        <Button>{text.test}</Button>
      </ListToolbarEnd>
    </ListToolbar>
  );
}
