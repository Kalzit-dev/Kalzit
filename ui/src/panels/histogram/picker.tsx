import { seriesColor } from "../fieldConfig/seriesColor";
import { Bar, BOX, Colored } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { type HistogramOptions, histogram } from ".";

/** More buckets than this are thinner than a pixel or two. */
const MAX_BUCKETS = 20;

function mini({ sample, options, config }: MiniInput<HistogramOptions>) {
  const { bucketSize: _size, ...rest } = options;
  const own = histogram(sample.even, options, config);
  const data =
    own !== null && own.edges.length - 1 > MAX_BUCKETS
      ? histogram(sample.even, { ...rest, bucketCount: MAX_BUCKETS }, config)
      : own;
  if (data === null) return null;
  const buckets = data.edges.length - 1;
  const highest = Math.max(1, ...data.series.flatMap((s) => s.counts));
  const group = BOX.width / buckets;
  const width = group / data.series.length;
  return data.series.map((series, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: series keep their order
    <Colored key={index} look={seriesColor(series.options, index, data.series.length, false)}>
      {series.counts.map((count, bucket) =>
        count === 0 ? null : (
          <Bar
            // biome-ignore lint/suspicious/noArrayIndexKey: buckets keep their order
            key={bucket}
            x={BOX.left + bucket * group + index * width}
            y={BOX.bottom - (count / highest) * BOX.height}
            width={width * 0.92}
            height={(count / highest) * BOX.height}
          />
        ),
      )}
    </Colored>
  ));
}

export const histogramEntry: PickerEntry = {
  type: "histogram",
  group: "spread",
  needs: { frame: { numbers: 1 } },
  words: "histogramm histogram verteilung distribution häufigkeit frequency klassen buckets",
  mini,
};
