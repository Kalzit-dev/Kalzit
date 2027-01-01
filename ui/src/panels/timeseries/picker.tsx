import { BOX, Colored, placeIn } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { chartData } from "../timeseries/align";
import type { TimeSeriesOptions } from ".";
import { areaPath } from "./SvgTimeSeriesChart";
import { buildSeries, linePath, valueExtent } from "./series";
import { resolveStyles } from "./styles";

/** The widest a line or a point of the picture gets: the panel's own width, on a tenth of its size. */
const MAX_LINE = 2;
const MAX_BARS = 24;

function mini({ sample, options, config }: MiniInput<TimeSeriesOptions>) {
  const series = buildSeries(sample.points, options.seriesName, config);
  const styles = resolveStyles(series);
  const { x: times, stacked } = chartData(series, styles);
  const first = times[0];
  const last = times.at(-1);
  const extent = valueExtent(stacked.ys.map((values) => ({ values })));
  if (first === undefined || last === undefined || extent === null) return null;
  const onZero = styles.some(
    (style) => style.fill !== "none" || style.drawStyle === "bars" || style.stack !== "none",
  );
  const min = onZero ? Math.min(0, extent.min) : extent.min;
  const max = onZero ? Math.max(0, extent.max) : extent.max;
  const scale = {
    x: placeIn(first, last, BOX.left, BOX.right),
    y: placeIn(min, max, BOX.bottom, BOX.top),
  };
  const zero = scale.y(Math.max(min, Math.min(max, 0)));
  return stacked.ys.map((ys, index) => {
    const style = styles[index];
    if (style === undefined) return null;
    const marks = () => {
      if (style.drawStyle === "bars") {
        const step = Math.max(1, Math.ceil(times.length / MAX_BARS));
        const width = Math.max(1, (BOX.width / Math.max(times.length / step, 1)) * 0.7);
        return times.map((time, i) => {
          const y = ys[i];
          if (i % step !== 0 || y === null || y === undefined) return null;
          const base = stacked.baselines[index]?.[i];
          const from = base === undefined ? zero : scale.y(base);
          return (
            <rect
              key={time}
              className="mini__fill"
              x={Math.max(BOX.left, Math.min(scale.x(time) - width / 2, BOX.right - width))}
              y={Math.min(scale.y(y), from)}
              width={width}
              height={Math.abs(from - scale.y(y))}
            />
          );
        });
      }
      if (style.drawStyle === "points") {
        return times.map((time, i) => {
          const y = ys[i];
          return y === null || y === undefined ? null : (
            <circle key={time} className="mini__fill" cx={scale.x(time)} cy={scale.y(y)} r={1.2} />
          );
        });
      }
      const line = linePath(times, ys, scale, BOX.right, style.interpolation);
      return (
        <>
          {style.fill === "none" ? null : (
            <path
              className="mini__area"
              d={areaPath(
                times,
                ys,
                stacked.baselines[index] ?? null,
                scale,
                BOX.right,
                style.interpolation,
                zero,
              )}
            />
          )}
          {style.lineWidth === 0 ? null : (
            <path
              className="mini__line"
              d={line}
              strokeWidth={Math.min(style.lineWidth, MAX_LINE)}
              strokeDasharray={style.dash.length === 0 ? undefined : style.dash.join(" ")}
            />
          )}
        </>
      );
    };
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: series keep their order
      <Colored key={index} look={style}>
        {marks()}
      </Colored>
    );
  });
}

export const timeseriesEntry: PickerEntry = {
  type: "timeseries",
  group: "time",
  needs: { frame: { time: true, numbers: 1 } },
  words: "zeitreihe time series linie line fläche area kurve curve verlauf chart liniendiagramm",
  mini,
};
