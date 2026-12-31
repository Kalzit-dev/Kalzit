import type { GraphPanelOptions } from "../graph/options";
import { graphMini, ringPlaces } from "../picker/drawGraph";
import type { MiniInput, PickerEntry } from "../picker/entry";

function mini({ sample: { graph }, options }: MiniInput<GraphPanelOptions>) {
  return graph === null ? null : graphMini(graph, ringPlaces(graph), options);
}

export const networkEntry: PickerEntry = {
  type: "network",
  group: "graph",
  needs: { graph: "any" },
  words: "netzwerk network graph knoten nodes kanten edges beziehungen relations force",
  mini,
};
