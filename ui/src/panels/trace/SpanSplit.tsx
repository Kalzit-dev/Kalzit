import { type RefObject, useId, useLayoutEffect, useState } from "react";
import type { Span } from "../../api/generated/shapes";
import { Drawer } from "../../components/Drawer";
import { Splitter } from "../../components/Splitter";
import { useI18n } from "../../i18n/i18n";
import type { ElementSize } from "../useElementSize";
import { type DetailPlace, detailBounds, readShare, revealAbove, writeShare } from "./detailPlace";
import type { TraceView } from "./model";
import { type SpanActions, SpanDetail, SpanFacts } from "./SpanDetail";

/**
 * A span's detail as a part of the trace, with a line to drag between them: beside the waterfall
 * or below it; on a phone as a sheet from the bottom (detailPlace.ts). It never lies over the
 * bars, so the span stays in sight.
 */
export function SpanSplit({
  place,
  bodyRef,
  size,
  userId,
  span,
  trace,
  actions,
  onClose,
}: {
  place: DetailPlace;
  /** The box that holds the waterfall and this detail, and its size. */
  bodyRef: RefObject<HTMLDivElement | null>;
  size: ElementSize;
  /** The person whose sizes are remembered. */
  userId: string;
  span: Span;
  trace: TraceView;
  actions: SpanActions;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [shares, setShares] = useState(() => ({
    beside: readShare("beside", userId),
    below: readShare("below", userId),
  }));
  const inside = place === "sheet" ? null : place;
  const share = inside === null ? 0 : shares[inside];
  // The box draws the sizes itself (trace.css), also while the line is dragged.
  const show = (part: number) => {
    bodyRef.current?.style.setProperty("--detail", `${part}fr`);
    bodyRef.current?.style.setProperty("--waterfall", `${100 - part}fr`);
  };
  useLayoutEffect(() => {
    if (inside !== null) {
      show(share);
    }
  });
  // The sheet takes the lower part of the window: the chosen row scrolls into what is left.
  useLayoutEffect(() => {
    if (place !== "sheet") {
      return;
    }
    const row = bodyRef.current?.querySelector<HTMLElement>('[role="row"][aria-selected="true"]');
    const sheet = document.querySelector(".span-sheet");
    if (row != null && sheet !== null) {
      revealAbove(row, sheet.getBoundingClientRect().top);
    }
  }, [place, bodyRef]);

  if (inside === null) {
    return (
      <Drawer
        edge="bottom"
        className="span-sheet"
        title={`${span.service}: ${span.operation}`}
        onClose={onClose}
      >
        {span.status === "error" ? <span className="trace-error">{t("traces.error")}</span> : null}
        <SpanFacts span={span} trace={trace} actions={actions} />
      </Drawer>
    );
  }
  const whole = inside === "beside" ? size.width : size.height;
  const { min, max, value } = detailBounds(inside, share, whole, size.rem);
  return (
    <>
      <Splitter
        orientation={inside === "beside" ? "vertical" : "horizontal"}
        label={t(inside === "beside" ? "traces.resizeWidth" : "traces.resizeHeight")}
        controls={id}
        value={value}
        min={min}
        max={max}
        direction={-1}
        onPreview={(px) => show((px / whole) * 100)}
        onChange={(px) => {
          const next = (px / whole) * 100;
          setShares((all) => ({ ...all, [inside]: next }));
          writeShare(inside, userId, next);
        }}
      />
      <SpanDetail id={id} span={span} trace={trace} split actions={actions} onClose={onClose} />
    </>
  );
}
