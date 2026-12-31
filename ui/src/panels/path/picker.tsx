import type { PickerEntry } from "../picker/entry";

export const pathEntry: PickerEntry = {
  type: "path",
  group: "graph",
  needs: { graph: "paths" },
  words: "pfad path pfade paths weg route kürzester shortest kette chain",
  loadMini: () => import("../picker/drawGraph").then((module) => module.pathMini),
};
