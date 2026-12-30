import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { COMPONENTS_DIR } from "./kit";

/**
 * The kit's components that have no case in the gallery and no page here, each with its reason:
 * one list for both guards, ui/src/components/kitInternal.json (board UiSite, frame 11).
 */
export function internalComponents(): ReadonlyMap<string, string> {
  const list = JSON.parse(
    readFileSync(resolve(COMPONENTS_DIR, "kitInternal.json"), "utf8"),
  ) as Record<string, string>;
  return new Map(Object.entries(list));
}
