import { BOX, Colored, placeIn } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { linePath, valueExtent } from "../timeseries/series";
import { resolveStyles } from "../timeseries/styles";
import type { TrendOptions } from ".";
import { buildTrend } from "./trendData";

function mini({ sample, options, config }: MiniInput<TrendOptions>) {
  const { data } = buildTrend(sample.points, options.xField, config);
  const extent = data === null ? null : valueExtent(data.series);
  if (data === null || extent === null) return null;
  const scale = {
    x: placeIn(data.extent.min, data.extent.max, BOX.left, BOX.right),
    y: placeIn(extent.min, extent.max, BOX.bottom, BOX.top),
  };
  const styles = resolveStyles(data.series);
  return data.series.map((series, index) => {
    const style = styles[index];
    return style === undefined ? null : (
      // biome-ignore lint/suspicious/noArrayIndexKey: series keep their order
      <Colored key={index} look={style}>
        <path
          className="mini__line"
          d={linePath(series.times, series.values, scale, BOX.right, style.interpolation)}
        />
      </Colored>
    );
  });
}

export const trendEntry: PickerEntry = {
  type: "trend",
  group: "time",
  needs: { frame: { ascending: true } },
  words: "trend linie line zahl statt zeit number axis aufsteigend ascending kurve",
  mini,
};
