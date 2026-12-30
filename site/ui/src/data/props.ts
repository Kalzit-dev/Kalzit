import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The props of the kit's components, as scripts/props.mjs reads them from the TypeScript types and
 * their comments (board UiSite, D5). The build writes src/generated/props.json before Astro runs;
 * the pages read it here, so the type check needs no generated file.
 */
export interface PropDoc {
  name: string;
  /** The type as written in the source, or spelled out when it is a short union of literals. */
  type: string;
  required: boolean;
  /** The default from the component's signature, as written there; null without one. */
  default: string | null;
  /** The comment on the prop in the source, in English; empty when it has none. */
  description: string;
  /** Taken on from a DOM element, listed because the component gives it a default. */
  inherited: boolean;
}

export interface ComponentDoc {
  name: string;
  /** The comment on the component's function. */
  description: string;
  props: PropDoc[];
  /** It takes children. */
  children: boolean;
  /** It takes a ref. */
  ref: boolean;
  /** The DOM element it passes the other attributes to, and the attributes it leaves out. */
  inherits: { element: string; omitted: string[] } | null;
}

export type PropsFile = Record<string, ComponentDoc[]>;

const FILE = resolve(process.cwd(), "src/generated/props.json");
let cache: PropsFile | null = null;

export function allProps(): PropsFile {
  if (cache === null) {
    if (!existsSync(FILE)) {
      throw new Error(`${FILE} is missing: run "node scripts/props.mjs" (npm run build does).`);
    }
    cache = JSON.parse(readFileSync(FILE, "utf8")) as PropsFile;
  }
  return cache;
}

/** The components of one file of the kit, in the order of the file. */
export function propsOf(file: string): ComponentDoc[] {
  return allProps()[file] ?? [];
}
