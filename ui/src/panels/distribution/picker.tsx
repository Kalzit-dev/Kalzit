import { distribution } from "../../documents/distribution";
import { NUMERIC_TYPES } from "../../documents/values";
import { BOX, Bar } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import type { DistributionOptions } from ".";

const BINS = 12;
const TOP = 5;

function mini({ sample, options }: MiniInput<DistributionOptions>) {
  const path =
    options.path !== ""
      ? options.path
      : (sample.schema.find((field) => field.types.some((type) => NUMERIC_TYPES.has(type.name)))
          ?.path ?? sample.schema.find((field) => field.types[0]?.name === "string")?.path);
  if (path === undefined) return null;
  const { bins, top } = distribution(sample.documents, path, { bins: BINS, top: TOP });
  if (bins.length > 0) {
    const highest = Math.max(1, ...bins.map((bin) => bin.count));
    const width = BOX.width / bins.length;
    return (
      <g className="series-1">
        {bins.map((bin, index) => (
          <Bar
            // biome-ignore lint/suspicious/noArrayIndexKey: buckets keep their order
            key={index}
            x={BOX.left + index * width}
            y={BOX.bottom - (bin.count / highest) * BOX.height}
            width={width * 0.88}
            height={(bin.count / highest) * BOX.height}
          />
        ))}
      </g>
    );
  }
  const highest = Math.max(1, ...top.map((one) => one.count));
  const step = BOX.height / Math.max(top.length, 1);
  return top.length === 0 ? null : (
    <g className="series-1">
      {top.map((one, index) => (
        <Bar
          // biome-ignore lint/suspicious/noArrayIndexKey: values keep their order
          key={index}
          x={BOX.left}
          y={BOX.top + index * step}
          width={(one.count / highest) * BOX.width}
          height={step * 0.7}
        />
      ))}
    </g>
  );
}

export const distributionEntry: PickerEntry = {
  type: "distribution",
  group: "spread",
  needs: { documents: true },
  words: "feldverteilung field distribution häufigkeit top werte values histogramm",
  mini,
};
