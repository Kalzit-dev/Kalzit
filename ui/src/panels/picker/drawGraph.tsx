import type { Edge, Node } from "../../api/generated/shapes";
import { type GraphPanelOptions, LABEL_TONES } from "../graph/options";
import { at, BOX, Bar } from "./draw";
import type { MiniInput } from "./entry";
import type { GraphSample } from "./sample";

/**
 * Small graphs of the chart picker. The panels lay out with ELK or a force simulation in a
 * worker, which takes far longer than a picture may; these place at most 40 nodes in one pass.
 * They load with the first graph (`loadMini`), not with every opened picker.
 */

export type Places = ReadonlyMap<string, { x: number; y: number }>;

/** Rings around the node with the most edges: each ring one step further away. */
export function ringPlaces({ nodes, edges, degree }: GraphSample): Places {
  const next = new Map<string, string[]>();
  const link = (from: string, to: string) => next.set(from, [...(next.get(from) ?? []), to]);
  for (const { from, to } of edges) {
    link(from, to);
    link(to, from);
  }
  const byDegree = [...nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));
  const seen = new Set<string>();
  const rings: string[][] = [];
  let ring = byDegree.slice(0, 1).map((node) => node.id);
  for (const id of ring) seen.add(id);
  while (ring.length > 0) {
    rings.push(ring);
    const reached = ring.flatMap((id) => next.get(id) ?? []).filter((id) => !seen.has(id));
    ring = [...new Set(reached)];
    for (const id of ring) seen.add(id);
  }
  // What no edge reaches stands on the outermost ring.
  const rest = nodes.filter((node) => !seen.has(node.id)).map((node) => node.id);
  if (rest.length > 0) rings.push(rest);
  const places = new Map<string, { x: number; y: number }>();
  const [cx, cy] = [(BOX.left + BOX.right) / 2, (BOX.top + BOX.bottom) / 2];
  rings.forEach((ids, index) => {
    const share = rings.length < 2 ? 0 : index / (rings.length - 1);
    ids.forEach((id, i) => {
      const angle = (i / ids.length) * 2 * Math.PI + index * 0.6;
      places.set(id, {
        x: cx + share * (BOX.width / 2 - 4) * Math.cos(angle),
        y: cy + share * (BOX.height / 2 - 4) * Math.sin(angle),
      });
    });
  });
  return places;
}

/** Layers from the nodes without an incoming edge down; a circle stays where it was reached. */
export function layerPlaces({ nodes, edges }: GraphSample): Places {
  const layer = new Map(nodes.map((node) => [node.id, 0]));
  // Each pass moves targets below their sources; as many passes as layers fit the picture.
  for (let pass = 0; pass < 5; pass++) {
    for (const { from, to } of edges) {
      const below = Math.min((layer.get(from) ?? 0) + 1, 5);
      if (from !== to && (layer.get(to) ?? 0) < below) layer.set(to, below);
    }
  }
  const rows = new Map<number, string[]>();
  for (const [id, at] of layer) rows.set(at, [...(rows.get(at) ?? []), id]);
  const depths = [...rows.keys()].sort((a, b) => a - b);
  const places = new Map<string, { x: number; y: number }>();
  depths.forEach((depth, index) => {
    const ids = rows.get(depth) ?? [];
    ids.forEach((id, i) => {
      places.set(id, {
        x: BOX.left + ((i + 0.5) / ids.length) * BOX.width,
        y: BOX.top + 4 + (depths.length < 2 ? 0.5 : index / (depths.length - 1)) * (BOX.height - 8),
      });
    });
  });
  return places;
}

/** The class of a node's colour: its label's place in the palette, or the colour set for it. */
function nodeClass(
  node: Node,
  labels: readonly string[],
  options: Pick<GraphPanelOptions, "labelColors">,
): string {
  const label = node.labels[0];
  if (label === undefined) return "tone--neutral";
  const own = options.labelColors[label];
  const tone = own === undefined ? -1 : LABEL_TONES.indexOf(own);
  if (tone >= 0) return `series-${tone + 1}`;
  return `series-${(Math.max(labels.indexOf(label), 0) % LABEL_TONES.length) + 1}`;
}

function graphMini(
  sample: GraphSample,
  places: Places,
  options: Pick<GraphPanelOptions, "labelColors">,
) {
  const line = (edge: Edge) => {
    const [from, to] = [places.get(edge.from), places.get(edge.to)];
    return from === undefined || to === undefined
      ? ""
      : `M${at(from.x)} ${at(from.y)}L${at(to.x)} ${at(to.y)}`;
  };
  const radius = sample.nodes.length > 20 ? 2.4 : 3.4;
  return (
    <>
      <path className="mini__edge" d={sample.edges.map(line).join("")} />
      {sample.nodes.map((node) => {
        const place = places.get(node.id);
        return place === undefined ? null : (
          <g key={node.id} className={nodeClass(node, sample.labels, options)}>
            <circle className="mini__fill" cx={at(place.x)} cy={at(place.y)} r={radius} />
          </g>
        );
      })}
    </>
  );
}

export function networkMini({ sample: { graph }, options }: MiniInput<GraphPanelOptions>) {
  return graph === null ? null : graphMini(graph, ringPlaces(graph), options);
}

export function hierarchyMini({ sample: { graph }, options }: MiniInput<GraphPanelOptions>) {
  return graph === null ? null : graphMini(graph, layerPlaces(graph), options);
}

const ROWS = 3;
const STEPS = 5;

/** The first paths, each a row of its nodes. */
export function pathMini({ sample: { graph } }: MiniInput) {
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
