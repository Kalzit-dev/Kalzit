import type { HistoryEntry, Instance } from "./api";
import { type Segment, timelineRows } from "./ruleModel";

/**
 * The parts of a rule's overview (board Redesign089, frame 11) that are worked out from the
 * history the page loads: each instance's states over the last 24 hours, and what happened
 * last with the deliveries that went out for it.
 */

/** How far back the overview looks: the strip of each instance and "Zuletzt passiert". */
export const OVERVIEW_HOURS = 24;

/** How many changes "Zuletzt passiert" lists; the rest is on the tab "Verlauf". */
export const RECENT_CHANGES = 5;

/**
 * Each instance's states between `from` and `to` from its changes in the history. An instance
 * without a change in that time has been in its state since `stateSince`: one stretch from then
 * (or from `from`, if earlier). Before an instance's first known state the strip stays empty.
 * Changes with hidden data name their instance by an id of the history's own answer, which is
 * another one here: they are not used, the instance's own state is.
 */
export function instanceSegments(
  entries: readonly HistoryEntry[],
  instances: readonly Pick<Instance, "fingerprint" | "state" | "stateSince">[],
  from: number,
  to: number,
): Map<string, Segment[]> {
  const rows = new Map(
    timelineRows(
      entries.filter((entry) => entry.dataHidden !== true),
      from,
      to,
    ).map((row) => [row.key.slice(row.key.indexOf(":") + 1), row]),
  );
  const out = new Map<string, Segment[]>();
  for (const instance of instances) {
    const row = rows.get(instance.fingerprint);
    if (row !== undefined) {
      out.set(instance.fingerprint, row.segments);
      continue;
    }
    const start = Math.max(from, Math.min(instance.stateSince, to));
    out.set(instance.fingerprint, start < to ? [{ state: instance.state, from: start, to }] : []);
  }
  return out;
}

export interface Activity {
  /** When it happened: the change, or the first delivery of one whose change lies further back. */
  at: number;
  /** The change of state; null for deliveries of a change before the range. */
  change: HistoryEntry | null;
  /** What was sent for it, oldest first. */
  deliveries: HistoryEntry[];
}

/**
 * The last changes of a rule, newest first, each with the deliveries that followed it for the
 * same instance until its next change. A group's delivery names no instance: it goes with the
 * latest change before it.
 */
export function recentActivity(
  entries: readonly HistoryEntry[],
  max: number = RECENT_CHANGES,
): Activity[] {
  const sorted = [...entries].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const activities: Activity[] = [];
  const lastOf = new Map<string, Activity>();
  let latest: Activity | undefined;
  for (const entry of sorted) {
    if (entry.kind === "transition") {
      const activity: Activity = { at: entry.at, change: entry, deliveries: [] };
      activities.push(activity);
      lastOf.set(entry.fingerprint ?? "", activity);
      latest = activity;
      continue;
    }
    const owner = entry.fingerprint === null ? latest : lastOf.get(entry.fingerprint);
    if (owner !== undefined) {
      owner.deliveries.push(entry);
      continue;
    }
    const alone: Activity = { at: entry.at, change: null, deliveries: [entry] };
    activities.push(alone);
    lastOf.set(entry.fingerprint ?? "", alone);
    latest = alone;
  }
  return activities.reverse().slice(0, max);
}
