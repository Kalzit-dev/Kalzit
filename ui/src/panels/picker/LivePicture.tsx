import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import { MINI_HEIGHT, MINI_WIDTH } from "./draw";
import { inOwnFrame, type LiveSlots, livePicture } from "./drawQueue";
import type { PickerEntry } from "./entry";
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
  const box = useRef<HTMLSpanElement>(null);
  const inView = useInView(box);
  const [picture, setPicture] = useState<ReactNode>(null);
  useEffect(() => {
    if (!inView || sample === null || entry.mini === undefined) return;
    let takeBack = () => {};
    const leave = slots.claim(() => {
      takeBack = inOwnFrame(() => setPicture(livePicture(entry, sample, options, config)));
    });
    return () => {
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
