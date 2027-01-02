import { type RefObject, useId, useLayoutEffect } from "react";
import type { Span } from "../../api/generated/shapes";
import { Drawer } from "../../components/Drawer";
import { Splitter } from "../../components/Splitter";
import { useI18n } from "../../i18n/i18n";
import type { ElementSize } from "../useElementSize";
import { type DetailPlace, type DetailShares, detailBounds } from "./detailPlace";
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
  sheetRef,
  size,
  shares,
  onShare,
  span,
  trace,
  actions,
  takesFocus,
  onClose,
}: {
  place: DetailPlace;
  /** The box that holds the waterfall and this detail, and its size. */
  bodyRef: RefObject<HTMLDivElement | null>;
  /** What the sheet holds, for its place in the window. */
  sheetRef: RefObject<HTMLDivElement | null>;
  size: ElementSize;
  /** The detail's part, in percent, for each place. */
  shares: DetailShares;
  onShare: (place: "beside" | "below", share: number) => void;
  span: Span;
  trace: TraceView;
  actions: SpanActions;
  /** Asked for with the keyboard, how many times: the focus goes to its heading (0: a click). */
  takesFocus: number;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const inside = place === "sheet" ? null : place;
  const { min, max, value, room } = detailBounds(
    inside ?? "beside",
    inside === null ? 0 : shares[inside],
    inside === "below" ? size.height : size.width,
    size.rem,
  );
  // The box draws the sizes itself (trace.css), also while the line is dragged: what the line
  // says (`aria-valuenow`), not a part beyond its bounds.
  const show = (px: number) => {
    bodyRef.current?.style.setProperty("--detail", `${(px / room) * 100}fr`);
    bodyRef.current?.style.setProperty("--waterfall", `${100 - (px / room) * 100}fr`);
  };
  useLayoutEffect(() => {
    if (inside !== null) {
      show(value);
    }
  });

  if (inside === null) {
    return (
      <Drawer edge="bottom" low title={`${span.service}: ${span.operation}`} onClose={onClose}>
        <div className="span-sheet" ref={sheetRef}>
          {span.status === "error" ? (
            <span className="trace-error">{t("traces.error")}</span>
          ) : null}
          <SpanFacts span={span} trace={trace} actions={actions} tabs="select" />
        </div>
      </Drawer>
    );
  }
  return (
    <>
      <Splitter
        line
        orientation={inside === "beside" ? "vertical" : "horizontal"}
        label={t(inside === "beside" ? "traces.resizeWidth" : "traces.resizeHeight")}
        controls={id}
        value={value}
        min={min}
        max={max}
        direction={-1}
        onPreview={show}
        onChange={(px) => onShare(inside, (px / room) * 100)}
      />
      <SpanDetail
        id={id}
        span={span}
        trace={trace}
        split
        takesFocus={takesFocus}
        actions={actions}
        onClose={onClose}
      />
    </>
  );
}
