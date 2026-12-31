import type { ReactNode } from "react";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import type { PickerEntry } from "./entry";
import type { Sample } from "./sample";

/**
 * When the live pictures are drawn (board ChartPicker09, frame 10): one per animation frame, so
 * typing and scrolling go first, and only a few at a time. A picture that fails or takes too long
 * is given up for its result; the tile then keeps the fixed drawing and stays choosable.
 */

/** A picture that takes longer than this gives way to the fixed drawing. */
export const MAX_DRAW_MS = 50;

const jobs = new Set<() => void>();
let frame = 0;

function next(): void {
  const [job] = jobs;
  frame = 0;
  if (job === undefined) return;
  jobs.delete(job);
  if (jobs.size > 0) frame = requestAnimationFrame(next);
  job();
}

/** Runs `job` in an animation frame of its own; the returned function takes it back. */
export function inOwnFrame(job: () => void): () => void {
  jobs.add(job);
  if (frame === 0) frame = requestAnimationFrame(next);
  return () => {
    jobs.delete(job);
  };
}

/** The places for live pictures: who asks while all are taken waits for one to be given back. */
export class LiveSlots {
  private readonly taken = new Set<() => void>();
  private readonly waiting = new Set<() => void>();

  constructor(readonly limit: number) {}

  /** Calls `onPlace` once there is a place, at once or later; the returned function leaves it. */
  claim(onPlace: () => void): () => void {
    if (this.taken.size < this.limit) {
      this.taken.add(onPlace);
      onPlace();
    } else {
      this.waiting.add(onPlace);
    }
    return () => {
      this.waiting.delete(onPlace);
      if (!this.taken.delete(onPlace)) return;
      const [first] = this.waiting;
      if (first === undefined) return;
      this.waiting.delete(first);
      this.taken.add(first);
      first();
    };
  }
}

/** The picture of a type for a sample; null where the fixed drawing stands in. */
export function livePicture(
  entry: PickerEntry,
  sample: Sample,
  options: unknown,
  config: FieldConfig,
  now: () => number = () => performance.now(),
): ReactNode {
  const start = now();
  try {
    const picture = entry.mini?.({ sample, options, config }) ?? null;
    return now() - start > MAX_DRAW_MS ? null : picture;
  } catch {
    // A type that cannot draw this result shows its fixed drawing; choosing it says why.
    return null;
  }
}
