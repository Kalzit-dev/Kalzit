import { formatValue, isNumeric, rowCount } from "../frame";
import { Bar, BOX } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";

const ROWS = 5;
const COLUMNS = 4;

/** Rows and columns as bars: how long each value is. No value is written out. */
function mini({ sample }: MiniInput) {
  const [frame] = sample.even;
  if (frame === undefined) return null;
  const fields = frame.fields.slice(0, COLUMNS);
  const rows = Math.min(ROWS, rowCount(frame));
  if (fields.length === 0 || rows === 0) return null;
  const width = BOX.width / fields.length;
  const step = BOX.height / (ROWS + 1);
  return fields.map((field, column) => {
    const lengths = Array.from(
      { length: rows },
      (_, row) =>
        formatValue(field.type, field.values[row], sample.dateLocale, sample.timeZone).length,
    );
    const longest = Math.max(1, field.name.length, ...lengths);
    const room = width - 6;
    const bar = (chars: number) => Math.max(3, (chars / longest) * room);
    const right = isNumeric(field.type);
    const x = (chars: number) => BOX.left + column * width + (right ? room - bar(chars) : 0);
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
      <g key={column}>
        <Bar
          x={x(field.name.length)}
          y={BOX.top + 2}
          width={bar(field.name.length)}
          height={4}
          quiet
        />
        {lengths.map((chars, row) =>
          chars === 0 ? null : (
            <Bar
              // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
              key={row}
              x={x(chars)}
              y={BOX.top + (row + 1) * step + 2}
              width={bar(chars)}
              height={4}
              quiet="track"
            />
          ),
        )}
      </g>
    );
  });
}

export const tableEntry: PickerEntry = {
  type: "table",
  group: "table",
  needs: { frame: {} },
  words: "tabelle table zeilen rows spalten columns liste list grid",
  mini,
};
