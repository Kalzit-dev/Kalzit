import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Writes the props of the kit (src/generated/props.json) once, before any test file runs, as the
 * build does. The test files run side by side and several read that file (the props and the search
 * index), so none of them may be the one that writes it.
 */
export default function setup(): void {
  const run = spawnSync(process.execPath, ["scripts/props.mjs"], {
    cwd: resolve(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(`scripts/props.mjs failed: ${run.stderr}`);
}
