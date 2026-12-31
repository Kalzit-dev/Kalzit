import { BOX, Bar, Colored, extentWithZero, placeIn } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { type BarOptions, barColors, barData, barSegments, barSlots } from ".";

function mini({ sample, options, config }: MiniInput<BarOptions>) {
  const data = barData(sample.bars, sample.dateLocale, config, sample.timeZone);
  if (data === null || data.categories.length === 0) return null;
  const series = data.series;
  const segments = barSegments(
    series.map((one) => one.values),
    data.categories.length,
    options.stacking,
    0,
    false,
  );
  const extent = extentWithZero(
    segments.map((list) => list.flatMap((part) => (part === null ? [] : [part.from, part.to]))),
  );
  if (extent === null) return null;
  const y = placeIn(extent.min, extent.max, BOX.bottom, BOX.top);
  const group = BOX.width / data.categories.length;
  const stacked = options.stacking !== "none";
  const slots = barSlots(group, stacked ? 1 : series.length);
  return series.map((one, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: series keep their order
    <Colored key={index} look={barColors(one.options, index, series.length).look}>
      {segments[index]?.map((part, category) =>
        part === null ? null : (
          <Bar
            // biome-ignore lint/suspicious/noArrayIndexKey: categories keep their order
            key={category}
            x={BOX.left + category * group + slots.offset + (stacked ? 0 : index * slots.step)}
            y={Math.min(y(part.from), y(part.to))}
            width={slots.width}
            height={Math.abs(y(part.from) - y(part.to))}
          />
        ),
      )}
    </Colored>
  ));
}

export const barEntry: PickerEntry = {
  type: "bar",
  group: "compare",
  needs: { frame: { numbers: 1 } },
  words: "balkendiagramm bar chart säulen columns gestapelt stacked gruppiert grouped rangliste",
  mini,
};
