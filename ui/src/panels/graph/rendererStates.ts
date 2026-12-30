import type Sigma from "sigma";

/**
 * Sigma keeps states of its own (a node is hovered, the picture is being moved or zoomed) and,
 * since a reducer may read them, evaluates every node and edge again whenever one of them turns:
 * with 20,000 nodes and 60,000 edges each time the pointer comes to rest on a node or leaves it,
 * and at the start and the end of every movement. The panel's reducers read the panel's state
 * only (drawing.ts) and its styles name no renderer state, so nothing drawn can differ: the
 * renderer is told that both are independent of its states. What the panel changes itself still
 * goes through `refresh`.
 */
export function ignoreRendererStates(renderer: Sigma): boolean {
  const own = renderer as unknown as {
    internals?: { nodeStyleAnalysis?: { dependency?: string } };
    edgeStyleAnalysis?: { dependency?: string };
  };
  const nodes = own.internals?.nodeStyleAnalysis;
  const edges = own.edgeStyleAnalysis;
  // Another Sigma: it evaluates everything, as before ("moving the picture" in
  // sigmaCanvas.test.tsx fails then).
  if (nodes?.dependency === undefined || edges?.dependency === undefined) return false;
  nodes.dependency = "static";
  edges.dependency = "static";
  return true;
}
