import { type KeyboardEvent, useId, useRef, useState } from "react";
import {
  DialogSearchField,
  DialogSearchHead,
} from "../../../../ui/src/components/DialogSearchHead";
import { RowButton } from "../../../../ui/src/components/RowButton";
import { SEARCH_HEAD_TEXT } from "./DialogSearchHead.spec";
import type { ExampleProps } from "./types";

/** The page DialogSearchHead: the head over its hits, which the arrow keys walk through. */
export default function DialogSearchHeadExample({ locale }: ExampleProps) {
  const text = SEARCH_HEAD_TEXT[locale];
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const hits = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const found = text.names.filter((name) => name.toLowerCase().includes(query.toLowerCase()));
  const count = query === "" ? undefined : text.found(found.length);

  // The field and the hits are one row of stops: down from the field to the first hit, and back.
  const moveThroughHits = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    const stops: (HTMLElement | null)[] = [
      field.current,
      ...(hits.current?.querySelectorAll("button") ?? []),
    ];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    stops[at + step]?.focus();
  };

  return (
    <>
      <DialogSearchHead
        title={text.title}
        titleId={id}
        closeLabel={text.close}
        onClose={() => setQuery("")}
      >
        <DialogSearchField
          ref={field}
          label={text.find}
          value={query}
          onValueChange={setQuery}
          onKeyDown={moveThroughHits}
          count={count}
        />
        <p role="status" className="visually-hidden">
          {count}
        </p>
      </DialogSearchHead>
      <ul ref={hits} className="s-hits">
        {found.map((name) => (
          <li key={name}>
            <RowButton onKeyDown={moveThroughHits}>{name}</RowButton>
          </li>
        ))}
      </ul>
    </>
  );
}
