import type { BrowserContext, Page } from "@playwright/test";
import { SWITCH_STORAGE_KEY, type SwitchArea } from "../../src/lib/switches";

/**
 * Turns on the feature switches of areas for every page of a context or page (ui/src/lib/switches.ts,
 * board Redesign089 D19): the flows of a rebuilt screen run against it while main still shows the
 * old one. Set before the first page script, so the app reads it at its first render.
 */
export async function enableSwitches(
  target: Page | BrowserContext,
  ...areas: SwitchArea[]
): Promise<void> {
  await target.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    SWITCH_STORAGE_KEY,
    areas.join(","),
  ] as const);
}
