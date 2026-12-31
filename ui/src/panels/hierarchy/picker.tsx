import type { GraphPanelOptions } from "../graph/options";
import { graphMini, layerPlaces } from "../picker/drawGraph";
import type { MiniInput, PickerEntry } from "../picker/entry";

function mini({ sample: { graph }, options }: MiniInput<GraphPanelOptions>) {
  return graph === null ? null : graphMini(graph, layerPlaces(graph), options);
}

export const hierarchyEntry: PickerEntry = {
  type: "hierarchy",
  group: "graph",
  needs: { graph: "any" },
  words: "hierarchie hierarchy baum tree ebenen layers organigramm abhängigkeiten dependencies",
  mini,
};
