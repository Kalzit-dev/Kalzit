import type { UpdateStatus } from "../../admin/server/updatesApi";

/** An update status with what the line reads; 0.8.7 installed, checked once, nothing new. */
export function updateStatus(change: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    installed: { version: "0.8.7", platform: "linux", arch: "x64", since: null },
    channel: "stable",
    checkDaily: true,
    window: "02:00-04:00",
    lastCheck: { at: Date.UTC(2026, 11, 13, 9, 12), latest: "0.8.7", error: null },
    available: null,
    skipped: null,
    staged: null,
    job: { phase: "idle" },
    mode: { automatic: true, reason: null },
    database: "sqlite",
    schedule: null,
    trustedKeys: ["17e204d64429eae4"],
    preflight: { backupBytes: null, freeBytes: null, activeUsers: 1, healthTimeoutSecs: 60 },
    maxPackageBytes: 512 * 1024 * 1024,
    backups: [],
    history: [],
    people: [],
    rollbackTargets: [],
    ...change,
  };
}
