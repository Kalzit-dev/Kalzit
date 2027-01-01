import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import { MINI_HEIGHT, MINI_WIDTH } from "./draw";
import { inOwnFrame, type LiveSlots, livePicture } from "./drawQueue";
import type { Mini, PickerEntry } from "./entry";
import type { Sample } from "./sample";

/** Whether the element is in view; true where the browser cannot tell. */
function useInView(ref: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      setSeen(entries.at(-1)?.isIntersecting === true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return seen;
}

/**
 * A type drawn with the panel's own result, once it is in view and its turn has come; until then,
 * and where it cannot be drawn, the fixed drawing. The last picture stays while a new result is
 * drawn. It never moves and holds no text for screen readers: the tile names the type.
 */
export function LivePicture({
  entry,
  sample,
  options,
  config,
  slots,
  children,
}: {
  entry: PickerEntry;
  sample: Sample | null;
  options: unknown;
  config: FieldConfig;
  slots: LiveSlots;
  /** The fixed drawing. */
  children: ReactNode;
}) {
  // As in ChartPicker: what the effect reads is kept by hand.
  "use no memo";
  const box = useRef<HTMLSpanElement>(null);
  const inView = useInView(box);
  const [picture, setPicture] = useState<ReactNode>(null);
  useEffect(() => {
    const { mini, loadMini } = entry;
    if (!inView || sample === null || (mini ?? loadMini) === undefined) return;
    let gone = false;
    let takeBack = () => {};
    const draw = (own: Mini) => {
      if (gone) return;
      takeBack = inOwnFrame(() => setPicture(livePicture(own, sample, options, config)));
    };
    const leave = slots.claim(() => {
      if (mini !== undefined) draw(mini);
      // Code that does not arrive leaves the fixed drawing in its place.
      else loadMini?.().then(draw, () => undefined);
    });
    return () => {
      gone = true;
      takeBack();
      leave();
    };
  }, [inView, entry, sample, options, config, slots]);
  const live = sample !== null && picture !== null;
  return (
    <span className="mini-box" ref={box} data-live={live ? "" : undefined}>
      {live ? (
        <svg className="mini" viewBox={`0 0 ${MINI_WIDTH} ${MINI_HEIGHT}`} aria-hidden="true">
          {picture}
        </svg>
      ) : (
        children
      )}
    </span>
  );
}
