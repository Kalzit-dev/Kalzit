import { readPreference, writePreference } from "./storage";

/**
 * Feature switches of the UI: a screen that is rebuilt in several small pull requests stays behind
 * the switch of its area until the whole area is done; then one pull request turns the area on and
 * removes its switch with the old screen.
 *
 * - The state on main is the constant `DEFAULTS` below, in the code, so a build shows what the
 *   code says and nothing else decides it. An area is off until its last step turns it on.
 * - For development and the e2e flows, the browser may override it: `localStorage` key
 *   `kalzit.switches`, a comma-separated list of areas, `chart_picker` to turn one on,
 *   `-chart_picker` to turn one off (`localStorage.setItem("kalzit.switches", "chart_picker")` in
 *   the console, then reload). The e2e flows set it with `enableSwitches`
 *   (e2e/support/switches.ts).
 *
 * A switch only picks which screens the UI draws. It is no right and guards nothing: the server
 * checks every request the same way whichever screen sends it.
 */

export const SWITCH_AREAS = ["chart_picker", "start_blocks"] as const;
export type SwitchArea = (typeof SWITCH_AREAS)[number];

/** What main ships. The last step of an area turns its area on, then removes the switch. */
const DEFAULTS: Readonly<Record<SwitchArea, boolean>> = {
  chart_picker: false,
  start_blocks: false,
};

export const SWITCH_STORAGE_KEY = "kalzit.switches";

/** The overrides a value of `kalzit.switches` names; unknown areas are left out. */
export function parseSwitches(value: string | null): Partial<Record<SwitchArea, boolean>> {
  const out: Partial<Record<SwitchArea, boolean>> = {};
  for (const raw of (value ?? "").split(",")) {
    const part = raw.trim();
    const off = part.startsWith("-");
    const name = off ? part.slice(1) : part;
    const area = SWITCH_AREAS.find((candidate) => candidate === name);
    if (area !== undefined) out[area] = !off;
  }
  return out;
}

/** Whether the new screens of an area are shown. Read on each call: cheap, and no state to sync. */
export function switchOn(area: SwitchArea): boolean {
  return parseSwitches(readPreference(SWITCH_STORAGE_KEY))[area] ?? DEFAULTS[area];
}

/** Sets the browser's override of one area (the development tools; tests). */
export function overrideSwitch(area: SwitchArea, on: boolean): void {
  const current = parseSwitches(readPreference(SWITCH_STORAGE_KEY));
  current[area] = on;
  const value = SWITCH_AREAS.flatMap((name) => {
    const state = current[name];
    return state === undefined ? [] : [state ? name : `-${name}`];
  }).join(",");
  writePreference(SWITCH_STORAGE_KEY, value);
}
