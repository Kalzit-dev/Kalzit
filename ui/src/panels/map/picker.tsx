import { isRecord } from "../../api/client";
import { rowCount, toNumber } from "../frame";
import { BOX, MINI_HEIGHT, MINI_PAD, MINI_WIDTH } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import type { Sample } from "../picker/sample";
import { fitView, isCoordinate, project, toScreen, type World } from "./projection";
import { findLatLonKeys } from "./suggest";

const SIZE = { width: MINI_WIDTH, height: MINI_HEIGHT };
const MAX_POINTS = 200;

/**
 * Places found by the usual field names. Codes and geohashes need the panel's country list,
 * which loads with the panel: a result with only those shows the fixed drawing.
 */
function placesOf(sample: Sample): World[] {
  const places: World[] = [];
  const add = (lat: unknown, lon: unknown) => {
    const [a, b] = [toNumber(lat), toNumber(lon)];
    if (a !== null && b !== null && isCoordinate(a, b)) places.push(project(a, b));
  };
  for (const frame of sample.even) {
    const keys = findLatLonKeys(frame.fields.map((field) => field.name));
    const field = (name: string) => frame.fields.find((one) => one.name === name);
    if (keys === null) continue;
    const [lat, lon] = [field(keys.lat), field(keys.lon)];
    for (let row = 0; row < rowCount(frame); row++) add(lat?.values[row], lon?.values[row]);
  }
  const read = (value: unknown, depth = 0) => {
    if (!isRecord(value)) return;
    const { coordinates } = value;
    if (value.type === "Point" && Array.isArray(coordinates))
      return add(coordinates[1], coordinates[0]);
    if (value.$type === "point") return add(value.y, value.x);
    const keys = findLatLonKeys(Object.keys(value));
    if (keys !== null) return add(value[keys.lat], value[keys.lon]);
    if (depth < 1) for (const own of Object.values(value)) read(own, depth + 1);
  };
  for (const document of sample.documents) read(document);
  for (const node of sample.graph?.nodes ?? []) read(node.properties);
  return places;
}

function mini({ sample }: MiniInput) {
  const places = placesOf(sample).slice(0, MAX_POINTS);
  if (places.length === 0) return null;
  const view = fitView(places, SIZE, MINI_PAD + 4);
  return (
    <>
      <rect
        className="mini__track"
        x={BOX.left}
        y={BOX.top}
        width={BOX.width}
        height={BOX.height}
        rx={2}
      />
      <g className="series-1">
        {places.map((place, index) => {
          const { x, y } = toScreen(place, view, SIZE);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: places keep their order
            <circle key={index} className="mini__fill mini__point" cx={x} cy={y} r={2} />
          );
        })}
      </g>
    </>
  );
}

export const mapEntry: PickerEntry = {
  type: "map",
  group: "map",
  needs: { frame: { place: true }, documents: "places", graph: "places" },
  words: "karte map geo orte places länder countries koordinaten coordinates lat lon",
  mini,
};
