import type { ExampleSpec } from "./types";

/**
 * The live examples by address name (`HomeActions` → `home-actions`), from their spec files. Each
 * becomes the page /example/<name>/.
 */
const SPECS = import.meta.glob<{ spec: ExampleSpec }>("./*.spec.ts", { eager: true });

export function exampleName(file: string): string {
  return file.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

export const EXAMPLES: ReadonlyMap<string, { file: string; spec: ExampleSpec }> = new Map(
  Object.entries(SPECS).map(([path, module]) => {
    const file = path.replace(/^\.\/(.+)\.spec\.ts$/, "$1");
    return [exampleName(file), { file, spec: module.spec }];
  }),
);
