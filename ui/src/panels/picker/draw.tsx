import type { ReactNode } from "react";
import { FreeColorGroup } from "../fieldConfig/FreeColor";
import { valueExtent } from "../timeseries/series";
import "./chartPicker.css";

/**
 * What the live pictures of the chart picker are drawn with: one box of 120 x 72 with one margin,
 * a scale, and the colour of a series. They have no axes, no texts and no legend (board
 * ChartPicker09, frame 10); every colour is the panel's own.
 */

export const MINI_WIDTH = 120;
export const MINI_HEIGHT = 72;
/** The margin around a drawing, on every side. */
export const MINI_PAD = 6;

/** The box a drawing fills. */
export const BOX = {
  left: MINI_PAD,
  right: MINI_WIDTH - MINI_PAD,
  top: MINI_PAD,
  bottom: MINI_HEIGHT - MINI_PAD,
  width: MINI_WIDTH - 2 * MINI_PAD,
  height: MINI_HEIGHT - 2 * MINI_PAD,
} as const;

/** A value between `min` and `max` as a place between `from` and `to`; the middle without a span. */
export function placeIn(min: number, max: number, from: number, to: number) {
  const span = max - min;
  return (value: number) =>
    span > 0 ? from + ((value - min) / span) * (to - from) : (from + to) / 2;
}

/** A number as a coordinate: a tenth of a pixel is finer than anyone sees. */
export const at = (value: number) => Math.round(value * 10) / 10;

/** The smallest and largest value, with zero among them for shapes that stand on it. */
export function extentWithZero(values: readonly (readonly (number | null)[])[]) {
  const extent = valueExtent(values.map((list) => ({ values: list })));
  return extent === null ? null : { min: Math.min(0, extent.min), max: Math.max(0, extent.max) };
}

/** How a series is coloured, as `ColorLook` and the panels' own series say it. */
export interface Look {
  colorClass: string;
  freeColor: string | null;
}

/** Everything of one series: its colour class, and a free colour as a custom property. */
export function Colored({ look, children }: { look: Look; children: ReactNode }) {
  return (
    <FreeColorGroup className={look.colorClass} freeColor={look.freeColor}>
      {children}
    </FreeColorGroup>
  );
}

/** A filled box; rows and cells of the pictures. `quiet` is the neutral fill of what has no colour. */
export function Bar({
  x,
  y,
  width,
  height,
  quiet = false,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  quiet?: boolean | "track";
}) {
  const look = quiet === "track" ? "mini__track" : quiet ? "mini__quiet" : "mini__fill";
  return (
    <rect
      className={look}
      x={at(x)}
      y={at(y)}
      width={at(Math.max(width, 0.5))}
      height={at(Math.max(height, 0.5))}
    />
  );
}

/** Lines of text as boxes: how long each value is, never what it says. */
export function TextRows({
  rows,
}: {
  rows: readonly { depth: number; name: number; value: number }[];
}) {
  const step = BOX.height / Math.max(rows.length, 1);
  return rows.map(({ depth, name, value }, index) => {
    const x = BOX.left + depth * 8;
    const width = Math.min(6 + name * 2, 34);
    const y = BOX.top + index * step + step / 2 - 2;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
      <g key={index}>
        <Bar x={x} y={y} width={width} height={4} quiet />
        {value > 0 ? (
          <Bar
            x={x + width + 4}
            y={y}
            width={Math.min(4 + value * 2, BOX.right - x - width - 4)}
            height={4}
            quiet="track"
          />
        ) : null}
      </g>
    );
  });
}
