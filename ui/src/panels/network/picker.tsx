import type { PickerEntry } from "../picker/entry";

export const networkEntry: PickerEntry = {
  type: "network",
  group: "graph",
  needs: { graph: "any" },
  words: "netzwerk network graph knoten nodes kanten edges beziehungen relations force",
  loadMini: () => import("../picker/drawGraph").then((module) => module.networkMini),
};
