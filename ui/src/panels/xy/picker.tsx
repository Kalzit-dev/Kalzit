import { BOX, Colored, placeIn } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { valueExtent } from "../timeseries/series";
import type { XYOptions } from ".";
import { buildXY, MAX_XY_SERIES, sampleEvenly } from "./xyData";

const MAX_POINTS = 120;

function mini({ sample, options, config }: MiniInput<XYOptions>) {
  const data = buildXY(sample.even, options, config, "");
  if ("kind" in data || data.total === 0) return null;
  const series = data.series.slice(0, MAX_XY_SERIES);
  const xs = valueExtent(series.map((one) => ({ values: one.xs })));
  const ys = valueExtent(series.map((one) => ({ values: one.ys })));
  if (xs === null || ys === null) return null;
  const x = placeIn(xs.min, xs.max, BOX.left + 2, BOX.right - 2);
  const y = placeIn(ys.min, ys.max, BOX.bottom - 2, BOX.top + 2);
  return series.map((one, index) => {
    const rows =
      sampleEvenly(one.xs.length, Math.ceil(MAX_POINTS / series.length)) ?? one.xs.keys();
    const places = [...rows].map((row): [number, number] => [
      x(one.xs[row] ?? 0),
      y(one.ys[row] ?? 0),
    ]);
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: series keep their order
      <Colored key={index} look={one}>
        {options.show === "points" ? null : (
          <polyline className="mini__line" points={places.map((p) => p.join(",")).join(" ")} />
        )}
        {options.show === "lines"
          ? null
          : places.map(([cx, cy], point) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: points keep their order
              <circle key={point} className="mini__fill mini__point" cx={cx} cy={cy} r={1.8} />
            ))}
      </Colored>
    );
  });
}

export const xyEntry: PickerEntry = {
  type: "xy",
  group: "spread",
  needs: { frame: { numbers: 2 } },
  words:
    "xy streudiagramm scatter punkte points zusammenhang korrelation correlation blasen bubble",
  mini,
};
