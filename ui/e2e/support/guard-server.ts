import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { World } from "./test";

/**
 * The guard server: a second Kalzit server of the run (global-setup.ts, `startGuardServer`) that
 * only the guard specs measure on (glitch-rules, focus-rings, frames, layout-rules, stale-chunk:
 * the specs with a known list) and only the setup project's guard seed (guard.setup.ts) writes
 * to. On the run's server every other spec adds plugins, rules, users and rows as it goes, so a
 * page there holds what happened to run before; on the guard server it holds the seed alone, the
 * same in the fast gate, in a full run and in a run of the guard specs by themselves.
 *
 * A spec moves to it with `test.use({ guardServer: true })`. That is a worker option, so its
 * tests run in workers of their own, and the fixture `guardEnv` (support/test.ts) points the
 * variables every helper reads (`KALZIT_E2E_URL`, `KALZIT_E2E_RUN`, the fixture folders) at the
 * guard server for each test and puts them back when it ends: Playwright hands the environment a
 * setup project's worker leaves to the workers started after it.
 */
const SWAPPED = ["URL", "SETUP_TOKEN", "FIXTURES", "FILES", "DATA_DIR", "RUN"] as const;

/** Whether this process measures on the guard server, where the guard specs only read. */
export function onGuardServer(): boolean {
  const guard = process.env.KALZIT_E2E_GUARD_URL;
  return guard !== undefined && guard !== "" && process.env.KALZIT_E2E_URL === guard;
}

/** Points the e2e variables of this process at the guard server; answers how to undo it. */
export function pointAtGuardServer(): () => void {
  const names = [...SWAPPED.map((name) => `KALZIT_E2E_${name}`), "KALZIT_E2E_STABLE_NAMES"];
  const before = new Map(names.map((name) => [name, process.env[name]]));
  for (const name of SWAPPED) {
    const value = process.env[`KALZIT_E2E_GUARD_${name}`];
    if (value === undefined || value === "") {
      throw new Error(
        `KALZIT_E2E_GUARD_${name} is not set; run the suite through playwright.config.ts (global-setup-guarded.ts starts the guard server)`,
      );
    }
    process.env[`KALZIT_E2E_${name}`] = value;
  }
  // Seeded once, the guard server's names need no suffix to stay apart, and without one they
  // are the same in every run (support/api.ts, `unique`).
  process.env.KALZIT_E2E_STABLE_NAMES = "1";
  return () => {
    for (const [name, value] of before) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  };
}

/** The guard seed's file in the guard server's run folder (guard.setup.ts writes it). */
function guardSeedFile(): string {
  const run = process.env.KALZIT_E2E_GUARD_RUN;
  if (run === undefined || run === "") {
    throw new Error("KALZIT_E2E_GUARD_RUN is not set; the guard server did not start");
  }
  return join(run, "guard-seed.json");
}

/** What the guard seed made beside the route seed's world and extras. */
export interface GuardSeed {
  /** The dashboard with the test plugin's graph; null when the test plugin was not built. */
  graphDashboardId: string | null;
  /** A team with a long name, for the team page of the layout rules. */
  layoutTeamId: string;
  /** The guard owner's organization. */
  orgId: string;
}

export function writeGuardSeed(seed: GuardSeed): void {
  writeFileSync(guardSeedFile(), JSON.stringify(seed));
}

export function readGuardSeed(): GuardSeed {
  return JSON.parse(readFileSync(guardSeedFile(), "utf8")) as GuardSeed;
}

/**
 * The world of the route seed on the guard server (support/routeSeed.ts writes it into the run
 * folder the worker points at). Read here rather than through routeSeed.ts, which needs this
 * module's importer (support/test.ts) for `createWorld`.
 */
export function guardSeedWorld(): World {
  const run = process.env.KALZIT_E2E_GUARD_RUN ?? "";
  return (JSON.parse(readFileSync(join(run, "route-seed.json"), "utf8")) as { world: World }).world;
}
