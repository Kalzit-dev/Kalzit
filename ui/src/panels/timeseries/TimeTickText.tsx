import type { TimeLabel } from "./timeLabels";
import "../panels.css";

/** From one line of a label to the next, in em: as the canvas chart sets its lines. */
const LINE = 1.5;

/** One label of a time axis drawn as SVG, centred on `x`: the time, and the day under it. */
export function TimeTickText({
  x,
  y,
  label,
  shift = 0,
}: {
  x: number | string;
  y: number | string;
  label: TimeLabel;
  /** Moves the first line, in em. */
  shift?: number;
}) {
  return (
    <>
      <text
        className="ts__label"
        x={x}
        y={y}
        dy={shift === 0 ? undefined : `${shift}em`}
        textAnchor="middle"
      >
        {label.text}
      </text>
      {label.date === undefined ? null : (
        <text className="ts__label" x={x} y={y} dy={`${shift + LINE}em`} textAnchor="middle">
          {label.date}
        </text>
      )}
    </>
  );
}
