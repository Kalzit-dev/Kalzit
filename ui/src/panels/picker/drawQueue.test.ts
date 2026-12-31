import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_FIELD_CONFIG } from "../fieldConfig/fieldConfig";
import { inOwnFrame, LiveSlots, livePicture, MAX_DRAW_MS } from "./drawQueue";
import type { PickerEntry } from "./entry";
import type { Sample } from "./sample";

afterEach(() => vi.unstubAllGlobals());

const newSample = () => ({}) as Sample;
const entry = (mini: PickerEntry["mini"]): PickerEntry => ({
  type: "bar",
  group: "compare",
  needs: {},
  words: "",
  ...(mini === undefined ? {} : { mini }),
});

it("draws one picture per animation frame, and none that was taken back", () => {
  const frames: (() => void)[] = [];
  vi.stubGlobal("requestAnimationFrame", (job: () => void) => frames.push(job));
  const drawn: string[] = [];
  inOwnFrame(() => drawn.push("a"));
  const takeBack = inOwnFrame(() => drawn.push("b"));
  inOwnFrame(() => drawn.push("c"));
  takeBack();
  expect(frames).toHaveLength(1);
  frames[0]?.();
  expect(drawn).toEqual(["a"]);
  frames[1]?.();
  expect(drawn).toEqual(["a", "c"]);
});

it("gives a place back to the first that waits", () => {
  const slots = new LiveSlots(1);
  const got: string[] = [];
  const leave = slots.claim(() => got.push("a"));
  const leaveB = slots.claim(() => got.push("b"));
  slots.claim(() => got.push("c"));
  expect(got).toEqual(["a"]);
  leaveB();
  leave();
  expect(got).toEqual(["a", "c"]);
});

describe("a live picture", () => {
  it("is drawn once per result and options", () => {
    const mini = vi.fn(() => "picture");
    const [sample, options] = [newSample(), {}];
    expect(livePicture(entry(mini), sample, options, EMPTY_FIELD_CONFIG)).toBe("picture");
    livePicture(entry(mini), sample, options, EMPTY_FIELD_CONFIG);
    expect(mini).toHaveBeenCalledTimes(1);
    livePicture(entry(mini), sample, {}, EMPTY_FIELD_CONFIG);
    livePicture(entry(mini), newSample(), options, EMPTY_FIELD_CONFIG);
    expect(mini).toHaveBeenCalledTimes(3);
  });

  it("gives way to the fixed drawing when it fails or takes too long", () => {
    const failing = entry(() => {
      throw new Error("no");
    });
    expect(livePicture(failing, newSample(), {}, EMPTY_FIELD_CONFIG)).toBeNull();
    const times = [0, MAX_DRAW_MS + 1];
    const slow = entry(() => "picture");
    expect(
      livePicture(slow, newSample(), {}, EMPTY_FIELD_CONFIG, () => times.shift() ?? 0),
    ).toBeNull();
  });
});
