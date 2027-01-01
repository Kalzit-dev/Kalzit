import { displayColor } from "../fieldConfig/seriesColor";
import { BOX, Colored, MINI_HEIGHT, MINI_WIDTH } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { orderSlices, type PieOptions, pieSlices, type Slice, sliceLook, slicePath } from ".";

const RADIUS = BOX.height / 2;
const HOLE = 0.6;

function mini({ sample, options, config }: MiniInput<PieOptions>) {
  const byRow = sample.bars.some((frame) => frame.fields.some((field) => field.type === "string"));
  // Without categories a slice is a field's reduced value: the sample has it from every row.
  const slices: Slice[] = byRow
    ? orderSlices(
        pieSlices(sample.bars, config, options.reducer, sample.dateLocale),
        options.sliceOrder,
        options.sliceNames,
        sample.dateLocale,
      )
    : sample.reduced(options.reducer).flatMap((item) => {
        const value = item.display.numeric;
        return value === null || value <= 0
          ? []
          : [{ name: item.name, value, options: item.options, look: displayColor(item.display) }];
      });
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return null;
  let from = 0;
  return slices.map((slice: Slice, index) => {
    const to = from + (slice.value / total) * 2 * Math.PI;
    const d = slicePath(
      from,
      to,
      options.pieType === "donut" ? RADIUS * HOLE : 0,
      RADIUS,
      MINI_WIDTH / 2,
      MINI_HEIGHT / 2,
    );
    from = to;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: slices keep their order
      <Colored key={index} look={sliceLook(slice, slice.place ?? index, slices.length)}>
        <path className="mini__fill mini__part" d={d} />
      </Colored>
    );
  });
}

export const piechartEntry: PickerEntry = {
  type: "piechart",
  group: "part",
  needs: { frame: { numbers: 1 } },
  words: "kreisdiagramm pie chart torte tortendiagramm donut ring anteile shares prozent percent",
  mini,
};
