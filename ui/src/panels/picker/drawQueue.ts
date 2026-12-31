import type { ReactNode } from "react";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import type { PickerEntry } from "./entry";
import type { Sample } from "./sample";

/**
 * When the live pictures are drawn (board ChartPicker09, frame 10): one per animation frame, so
 * typing and scrolling go first, and only a few at a time. A picture that fails or takes too long
 * is given up for its result; the tile then keeps the fixed drawing and stays choosable.
 */

/** A picture that takes longer than this is not tried again for the same result. */
export const MAX_DRAW_MS = 50;
/** Finished pictures kept per result, so opening the picker again draws nothing twice. */
export const MAX_KEPT = 40;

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

interface Kept {
  options: unknown;
  config: FieldConfig;
  picture: ReactNode;
}

const kept = new WeakMap<Sample, Map<string, Kept>>();

/** The picture of a type for a sample, drawn once; null where the fixed drawing stands in. */
export function livePicture(
  entry: PickerEntry,
  sample: Sample,
  options: unknown,
  config: FieldConfig,
  now: () => number = () => performance.now(),
): ReactNode {
  let pictures = kept.get(sample);
  if (pictures === undefined) {
    pictures = new Map();
    kept.set(sample, pictures);
  }
  const known = pictures.get(entry.type);
  if (known !== undefined && known.options === options && known.config === config) {
    return known.picture;
  }
  let picture: ReactNode = null;
  const start = now();
  try {
    picture = entry.mini?.({ sample, options, config }) ?? null;
  } catch {
    // A type that cannot draw this result shows its fixed drawing; choosing it says why.
  }
  if (now() - start > MAX_DRAW_MS) picture = null;
  pictures.delete(entry.type);
  pictures.set(entry.type, { options, config, picture });
  if (pictures.size > MAX_KEPT) {
    const [oldest] = pictures.keys();
    if (oldest !== undefined) pictures.delete(oldest);
  }
  return picture;
}
