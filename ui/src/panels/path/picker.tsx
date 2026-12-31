import { Bar, BOX } from "../picker/draw";
import { nodeClass } from "../picker/drawGraph";
import type { MiniInput, PickerEntry } from "../picker/entry";

const ROWS = 3;
const STEPS = 5;

/** The first paths, each a row of its nodes. */
function mini({ sample: { graph } }: MiniInput) {
  if (graph === null || graph.paths.length === 0) return null;
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const height = BOX.height / ROWS;
  return graph.paths.slice(0, ROWS).map((path, row) => {
    const ids = path.nodes.slice(0, STEPS);
    const step = BOX.width / Math.max(ids.length, 2);
    const y = BOX.top + row * height + height / 2;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: paths keep their order
      <g key={row}>
        <path className="mini__edge" d={`M${BOX.left} ${y}H${BOX.left + step * ids.length - 6}`} />
        {ids.map((id, index) => {
          const node = byId.get(id);
          return (
            <g
              // biome-ignore lint/suspicious/noArrayIndexKey: a path may pass a node twice
              key={index}
              className={
                node === undefined
                  ? "tone--neutral"
                  : nodeClass(node, graph.labels, { labelColors: {} })
              }
            >
              <Bar x={BOX.left + index * step} y={y - 5} width={step - 8} height={10} />
            </g>
          );
        })}
      </g>
    );
  });
}

export const pathEntry: PickerEntry = {
  type: "path",
  group: "graph",
  needs: { graph: "paths" },
  words: "pfad path pfade paths weg route kürzester shortest kette chain",
  mini,
};
