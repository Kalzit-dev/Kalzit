import { useId, useLayoutEffect, useRef, useState } from "react";
import { Splitter } from "../../../../ui/src/components/Splitter";
import { SPLIT, SPLITTER_TEXT } from "./Splitter.spec";
import type { ExampleProps } from "./types";

/** Sets the side pane's width straight on the element, so a drag needs no render per move. */
function setPaneWidth(pane: HTMLElement | null, px: number) {
  if (pane !== null) pane.style.inlineSize = `${px}px`;
}

/**
 * The page Splitter: a preview and an options pane on its right, as in the panel editor. The
 * separator moves with the pointer or the arrow keys; the options pane grows to the left.
 */
export default function SplitterExample({ locale }: ExampleProps) {
  const text = SPLITTER_TEXT[locale];
  const id = useId();
  const pane = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(SPLIT.start);
  useLayoutEffect(() => setPaneWidth(pane.current, width), [width]);
  return (
    <div className="s-split">
      <div className="s-split__pane">{text.preview}</div>
      <Splitter
        orientation="vertical"
        label={text.label}
        controls={id}
        value={width}
        min={SPLIT.min}
        max={SPLIT.max}
        direction={-1}
        onPreview={(px) => setPaneWidth(pane.current, px)}
        onChange={setWidth}
      />
      <div ref={pane} id={id} className="s-split__pane s-split__pane--side">
        {text.options}
      </div>
    </div>
  );
}
