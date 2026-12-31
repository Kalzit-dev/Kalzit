import { BOX, Bar } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";

const ROWS = 6;

/** The first field paths with how many documents have them, as the panel's meter shows it. */
function mini({ sample }: MiniInput) {
  const rows = sample.schema.slice(0, ROWS);
  if (rows.length === 0) return null;
  const step = BOX.height / rows.length;
  return rows.map(({ path, coverage }, index) => {
    const y = BOX.top + index * step + step / 2 - 2;
    const steps = path.split(".");
    const depth = Math.min(steps.length - 1, 3);
    return (
      <g key={path}>
        <Bar
          x={BOX.left + depth * 6}
          y={y}
          width={Math.min(6 + (steps.at(-1)?.length ?? 1) * 2, 34)}
          height={4}
          quiet
        />
        <Bar x={70} y={y} width={BOX.right - 70} height={4} quiet="track" />
        <g className="series-1">
          <Bar x={70} y={y} width={(BOX.right - 70) * Math.min(coverage, 1)} height={4} />
        </g>
      </g>
    );
  });
}

export const schemaEntry: PickerEntry = {
  type: "schema",
  group: "documents",
  needs: { documents: true },
  words: "schema felder fields typen types abdeckung coverage ausreißer outliers",
  mini,
};
