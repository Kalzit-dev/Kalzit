import { displayText } from "../fieldConfig/fieldConfig";
import { colorLook, displayColor } from "../fieldConfig/seriesColor";
import { BOX, Colored, MINI_WIDTH, placeIn } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { buildSeries, linePath, valueExtent } from "../timeseries/series";
import type { StatOptions } from ".";

/** Longer than this does not fit the picture's width; the number is cut, as the tile says less. */
const MAX_CHARS = 10;

function mini({ sample, options, config }: MiniInput<StatOptions>) {
  const [item] = sample.reduced(options.reducer);
  if (item === undefined) return null;
  const text = displayText(item.display);
  const look = displayColor(item.display) ?? colorLook(item.options.color, item.index);
  const series =
    options.graphMode === "none" ? undefined : buildSeries(sample.points, "", config)[0];
  const extent = series === undefined ? null : valueExtent([series]);
  const first = series?.times[0];
  const last = series?.times.at(-1);
  const spark =
    series === undefined || extent === null || first === undefined || last === undefined
      ? null
      : linePath(
          series.times,
          series.values,
          {
            x: placeIn(first, last, BOX.left, BOX.right),
            y: placeIn(extent.min, extent.max, BOX.bottom, 46),
          },
          BOX.right,
        );
  return (
    <Colored look={look}>
      {spark === null ? null : <path className="mini__line" d={spark} />}
      <text
        className={
          options.colorMode === "none" ? "mini__number" : "mini__number mini__number--color"
        }
        x={MINI_WIDTH / 2}
        y={spark === null ? 42 : 30}
        textAnchor="middle"
      >
        {text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS - 1)}…` : text}
      </text>
    </Colored>
  );
}

export const statEntry: PickerEntry = {
  type: "stat",
  group: "single",
  needs: { frame: { numbers: 1 } },
  words: "kennzahl stat zahl number big value großer wert kpi sparkline trendlinie",
  mini,
};
