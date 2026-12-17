import globalSetup, { startGuardServer } from "./global-setup";

/**
 * Global setup of the e2e suite (playwright.config.ts): the run's server as for every config, and
 * beside it the guard server the guard specs measure on (support/guard-server.ts).
 */
export default async function guardedSetup(): Promise<() => Promise<void>> {
  const stopRun = await globalSetup();
  let stopGuard: () => Promise<void>;
  try {
    stopGuard = await startGuardServer();
  } catch (error) {
    await stopRun();
    throw error;
  }
  // The guard server's folder lies inside the run folder: it stops first.
  return async () => {
    try {
      await stopGuard();
    } finally {
      await stopRun();
    }
  };
}
