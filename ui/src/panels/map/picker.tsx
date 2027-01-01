import type { PickerEntry } from "../picker/entry";

export const mapEntry: PickerEntry = {
  type: "map",
  group: "map",
  needs: { frame: { place: true }, documents: "places", graph: "places" },
  words: "karte map geo orte places länder countries koordinaten coordinates lat lon",
  loadMini: () => import("./mini").then((module) => module.mapMini),
};
