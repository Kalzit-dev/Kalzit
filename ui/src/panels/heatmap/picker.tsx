import { BOX, Bar } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { type HeatmapOptions, heatLevel, heatmapData } from ".";

/** Cells of the picture: the panel's own numbers would be finer than its pixels. */
const COLUMNS = 14;
const ROWS = 8;

function mini({ sample, options, config }: MiniInput<HeatmapOptions>) {
  const data = heatmapData(
    sample.even,
    {
      ...options,
      xBuckets: Math.min(options.xBuckets, COLUMNS),
      yBuckets: Math.min(options.yBuckets, ROWS),
    },
    sample.range,
    config,
    sample.dateLocale,
  );
  if (data === null || data.max <= 0) return null;
  const rows = data.rows.length;
  const columns = data.xEdges.length - 1;
  const width = BOX.width / columns;
  const height = BOX.height / rows;
  return [...data.cells].map((value, index) => {
    const level = heatLevel(value, data.max, options.scale);
    if (level === 0) return null;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: cells keep their place
      <g key={index} className={`heat-${level}`}>
        <Bar
          x={BOX.left + Math.floor(index / rows) * width}
          y={BOX.bottom - ((index % rows) + 1) * height}
          width={width - 0.5}
          height={height - 0.5}
        />
      </g>
    );
  });
}

export const heatmapEntry: PickerEntry = {
  type: "heatmap",
  group: "time",
  needs: { frame: { time: true, numbers: 1 } },
  words: "heatmap wärmebild dichte density buckets klassen raster",
  mini,
};
