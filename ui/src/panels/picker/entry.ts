import type { ReactNode } from "react";
import type { Shape } from "../../api/generated/shapes";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import type { Sample } from "./sample";

/**
 * What a panel type tells the chart picker (board ChartPicker09): its group, what it needs of a
 * result, the words the search finds it by, and its live picture. Each panel folder has a
 * `picker.tsx` with these, and `entries.ts` lists them. They are apart from the panel's own
 * contract (`PanelPlugin`), since they load with the picker and never with a dashboard.
 */

/** The groups by question, in the order they are shown; plugins come last. */
export const PICKER_GROUPS = [
  "time",
  "compare",
  "part",
  "spread",
  "single",
  "table",
  "documents",
  "graph",
  "map",
  "trace",
  "plugins",
] as const;
export type PickerGroup = (typeof PICKER_GROUPS)[number];

/** What a type needs of one table; every set part has to be there. */
export interface FrameNeeds {
  /** A time or date field. */
  time?: boolean;
  /** At least this many number fields. */
  numbers?: number;
  /** A field beside the time, of any type (states are often text). */
  value?: boolean;
  /** Something to place on a map, by the names the map finds it by. */
  place?: boolean;
  /** A number field that ascends, with another number field beside it. */
  ascending?: boolean;
  /** A table of traces, as a trace search answers it. */
  traceList?: boolean;
}

/** What a type needs, per shape it draws. A shape left out is one it does not draw. */
export interface Needs {
  frame?: FrameNeeds;
  /** `places`: at least one document says where it is. */
  documents?: true | "places";
  /** `paths`: the graph has to come with paths; `places`: with a node that says where it is. */
  graph?: "any" | "paths" | "places";
  trace?: true;
}

export interface MiniInput<Options = unknown> {
  sample: Sample;
  /** The options the tile draws with, as the panel's own `options()` read them. */
  options: Options;
  config: FieldConfig;
}

// biome-ignore lint/suspicious/noExplicitAny: each entry reads its own panel's options, the list erases them
export type Mini = (input: MiniInput<any>) => ReactNode;

export interface PickerEntry {
  type: string;
  group: PickerGroup;
  needs: Needs;
  /** Words of both languages the search finds it by, beside its name and description. */
  words: string;
  /**
   * The live picture: the content of an SVG of 120 x 72 (`draw.tsx`), from the sample and the
   * panel's options with the panel's own scales and colours. A plain function without hooks, so
   * it is timed and may fail on its own; null where the sample has nothing to draw. Left out for
   * a type whose picture is always the fixed drawing (text).
   */
  mini?: Mini;
  /**
   * The same for a type few results fit (graphs, traces, places): its code loads with the first
   * such result, so the picker opens without it for all others.
   */
  loadMini?: () => Promise<Mini>;
}

/** The shapes an entry's needs name. */
export function neededShapes(needs: Needs): Shape[] {
  return (["frame", "documents", "graph", "trace"] as const).filter(
    (shape) => needs[shape] !== undefined,
  );
}
