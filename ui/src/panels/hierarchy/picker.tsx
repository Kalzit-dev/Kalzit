import type { PickerEntry } from "../picker/entry";

export const hierarchyEntry: PickerEntry = {
  type: "hierarchy",
  group: "graph",
  needs: { graph: "any" },
  words: "hierarchie hierarchy baum tree ebenen layers organigramm abhängigkeiten dependencies",
  loadMini: () => import("../picker/drawGraph").then((module) => module.hierarchyMini),
};
