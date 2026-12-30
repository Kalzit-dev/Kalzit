import { useId, useState } from "react";
import {
  DialogSearchField,
  DialogSearchHead,
} from "../../../../ui/src/components/DialogSearchHead";
import { SEARCH_HEAD_TEXT } from "./DialogSearchHead.spec";
import type { ExampleProps } from "./types";

/** The page DialogSearchHead: the head alone, over the list it searches. */
export default function DialogSearchHeadExample({ locale }: ExampleProps) {
  const text = SEARCH_HEAD_TEXT[locale];
  const id = useId();
  const [query, setQuery] = useState("");
  const found = text.names.filter((name) => name.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <DialogSearchHead
        title={text.title}
        titleId={id}
        closeLabel={text.close}
        onClose={() => setQuery("")}
      >
        <DialogSearchField
          label={text.find}
          value={query}
          onValueChange={setQuery}
          count={query === "" ? undefined : text.found(found.length)}
        />
      </DialogSearchHead>
      <ul>
        {found.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </>
  );
}
