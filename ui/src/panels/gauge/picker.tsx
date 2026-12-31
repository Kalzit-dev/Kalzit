import type { MiniInput, PickerEntry } from "../picker/entry";
import { Colored } from "../picker/draw";
import { fraction } from "../reduce";
import type { Reducer } from "../stat/reduce";
import { arcPath, itemColor } from ".";

/** The panel's dial (`arcPath` draws it around 100, 100) in the picture's box. */
const PLACE = "translate(21 3.5) scale(0.39)";
const RADIUS = 76;
const START = -120;
const SWEEP = 240;

function mini({ sample, options }: MiniInput<{ reducer: Reducer }>) {
  const [item] = sample.reduced(options.reducer);
  if (item === undefined || item.display.numeric === null) return null;
  const share = fraction(item.display.numeric, item.range);
  return (
    <g transform={PLACE}>
      <path className="mini__dial mini__dial--track" d={arcPath(RADIUS, START, START + SWEEP)} />
      {share > 0 ? (
        <Colored look={itemColor(item)}>
          <path className="mini__dial" d={arcPath(RADIUS, START, START + SWEEP * share)} />
        </Colored>
      ) : null}
    </g>
  );
}

export const gaugeEntry: PickerEntry = {
  type: "gauge",
  group: "single",
  needs: { frame: { numbers: 1 } },
  words: "messuhr gauge tacho dial meter anzeige skala speedometer",
  mini,
};
