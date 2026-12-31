import { EMPTY_FIELD_CONFIG } from "../fieldConfig/fieldConfig";
import { itemColor } from "../gauge";
import { Bar, BOX, Colored } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { fraction } from "../reduce";
import type { Reducer } from "../stat/reduce";
import { gaugeItems } from ".";

const MAX_ROWS = 5;

function mini({ sample, options, config }: MiniInput<{ reducer: Reducer; orientation?: string }>) {
  const [frame] = sample.bars;
  // One bar per row of a table of categories, else one per field: as the panel decides it.
  const byRow =
    frame !== undefined &&
    frame.fields.some((field) => field.type === "string") &&
    !frame.fields.some((field) => field.type === "time" || field.type === "date");
  const items = (
    byRow
      ? gaugeItems(
          sample.bars,
          config ?? EMPTY_FIELD_CONFIG,
          options.reducer,
          sample.dateLocale,
          sample.timeZone,
        ).items
      : sample.reduced(options.reducer)
  ).slice(0, MAX_ROWS);
  if (items.length === 0) return null;
  const upright = options.orientation === "vertical";
  const step = (upright ? BOX.width : BOX.height) / items.length;
  const thick = Math.min(step * 0.7, 12);
  return items.map((item, index) => {
    const share = item.display.numeric === null ? 0 : fraction(item.display.numeric, item.range);
    const place = index * step + (step - thick) / 2;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: bars keep their order
      <Colored key={index} look={itemColor(item)}>
        {upright ? (
          <>
            <Bar x={BOX.left + place} y={BOX.top} width={thick} height={BOX.height} quiet="track" />
            <Bar
              x={BOX.left + place}
              y={BOX.bottom - share * BOX.height}
              width={thick}
              height={share * BOX.height}
            />
          </>
        ) : (
          <>
            <Bar x={BOX.left} y={BOX.top + place} width={BOX.width} height={thick} quiet="track" />
            <Bar x={BOX.left} y={BOX.top + place} width={share * BOX.width} height={thick} />
          </>
        )}
      </Colored>
    );
  });
}

export const bargaugeEntry: PickerEntry = {
  type: "bargauge",
  group: "compare",
  needs: { frame: { numbers: 1 } },
  words: "balkenanzeige bar gauge fortschritt progress füllstand level lcd zellen cells",
  mini,
};
