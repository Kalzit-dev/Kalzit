import { type GraphStyle, type NodeRule, newRuleId, readableStyle, STYLE_VERSION } from "./schema";

/**
 * A rule from a step's result (board Graph082, frames 5 and 6, decisions 1 and 2): "Als Größe
 * zeigen" makes a size by the value of the step's property, "Als Farbe zeigen" a color by it (one
 * tone, light to saturated), "Farbe je Community" one color per value. The rule is added at the end of the list, visible and editable like any other, and it
 * rests when the step is turned off.
 */
export type ResultRule = "size" | "color" | "groups";

export function withResultRule(
  style: GraphStyle,
  use: ResultRule,
  property: string,
): { style: GraphStyle; number: number } {
  const base = readableStyle(style);
  // The same use of the same property again (a second click, a step taken over twice) adds no
  // second rule: the one there is turned on and answered.
  const same = base.nodes.findIndex((r) => r.scope === "" && sameUse(r, use, property));
  if (same >= 0) {
    const found = base.nodes[same] as NodeRule;
    const nodes = found.on
      ? base.nodes
      : base.nodes.map((r, i) => (i === same ? { ...r, on: true } : r));
    return {
      style: found.on ? style : { version: STYLE_VERSION, nodes, edges: base.edges },
      number: same + 1,
    };
  }
  const id = newRuleId(base);
  const always = { id, on: true, scope: "", when: { kind: "always" as const } };
  const rule: NodeRule =
    use === "size"
      ? { ...always, set: { sizeBy: { property, min: 5, max: 17 } } }
      : use === "color"
        ? { ...always, set: { colorBy: { property, color: "chart-1" } } }
        : { id, on: true, scope: "", when: { kind: "values", property, colors: [] }, set: {} };
  return {
    style: { version: STYLE_VERSION, nodes: [...base.nodes, rule], edges: base.edges },
    number: base.nodes.length + base.edges.length + 1,
  };
}

/** Whether a rule already is what `use` would add for `property`. */
function sameUse(rule: NodeRule, use: ResultRule, property: string): boolean {
  if (use === "groups") return rule.when.kind === "values" && rule.when.property === property;
  if (rule.when.kind !== "always") return false;
  const set = Object.entries(rule.set).filter(([, value]) => value !== undefined);
  if (set.length !== 1) return false;
  return use === "size"
    ? rule.set.sizeBy?.property === property
    : rule.set.colorBy?.property === property;
}
