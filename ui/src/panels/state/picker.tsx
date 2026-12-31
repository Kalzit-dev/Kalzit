import { Bar, BOX, Colored } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { thinned } from "../picker/sample";
import type { StateOptions } from ".";
import { columns, type StateValue, segments, stateData } from "./stateData";

const MAX_ROWS = 5;
const MAX_CELLS = 16;
/** Points a picture reads; each costs a formatted text per row. */
const MAX_POINTS = 96;

const lookOf = (value: StateValue) => ({
  colorClass: value.colorClass,
  freeColor: value.freeColor ?? null,
});

function timeline({ sample, options, config }: MiniInput<StateOptions>) {
  const data = stateData(
    thinned(sample.even, MAX_POINTS),
    config,
    sample.dateLocale,
    options.colorStateWords,
  );
  const from = data?.times[0];
  const last = data?.times.at(-1);
  if (data === null || from === undefined || last === undefined) return null;
  // The last state runs on for a while, so it shows even where it began with the last row.
  const end = last + (last - from || 1) / Math.max(data.times.length, 8);
  const rows = data.rows.slice(0, MAX_ROWS);
  const step = BOX.height / rows.length;
  const x = (time: number) => BOX.left + ((time - from) / (end - from)) * BOX.width;
  return rows.map((row, r) =>
    segments(row, data.times, end).map((part) => (
      <Colored key={`${row.name}-${part.from}`} look={lookOf(part.value)}>
        <Bar
          x={x(part.from)}
          y={BOX.top + r * step + step * 0.12}
          width={x(part.to) - x(part.from) - 0.6}
          height={step * 0.76}
        />
      </Colored>
    )),
  );
}

function history({ sample, options, config }: MiniInput<StateOptions>) {
  const data = stateData(
    thinned(sample.even, MAX_POINTS),
    config,
    sample.dateLocale,
    options.colorStateWords,
    false,
  );
  if (data === null || data.times.length === 0) return null;
  const picked = columns(data, MAX_CELLS);
  const rows = data.rows.slice(0, MAX_ROWS);
  const step = BOX.height / rows.length;
  const width = BOX.width / picked.length;
  return rows.map((row, r) =>
    picked.map((column, c) => {
      const value = row.values[column];
      return value === null || value === undefined ? null : (
        <Colored key={`${row.name}-${column}`} look={lookOf(value)}>
          <Bar
            x={BOX.left + c * width}
            y={BOX.top + r * step + 1}
            width={width * 0.84}
            height={step - 2}
          />
        </Colored>
      );
    }),
  );
}

export const stateTimelineEntry: PickerEntry = {
  type: "state-timeline",
  group: "time",
  needs: { frame: { time: true, value: true } },
  words: "zustandsverlauf state timeline status zustand gantt dauer verfügbarkeit uptime",
  mini: timeline,
};

export const statusHistoryEntry: PickerEntry = {
  type: "status-history",
  group: "time",
  needs: { frame: { time: true, value: true } },
  words: "statusraster status history verlauf raster grid verfügbarkeit uptime",
  mini: history,
};
