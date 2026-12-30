/**
 * What stands in the input of a `TagInput`: the text being typed, or several values that wait there
 * (pasted during a save, or given back by the place). A list stays a list, so two values never
 * become one.
 */
export type TagInputDraft = string | readonly string[];

/** Between the values of a list in the input. It is part of no value, also where one has a comma. */
const JOINT = ", ";

/** The values of a draft; an empty input has none. */
export function draftValues(draft: TagInputDraft): readonly string[] {
  return typeof draft === "string" ? (draft === "" ? [] : [draft]) : draft;
}

/** A draft as the input shows it. */
export function draftText(draft: TagInputDraft): string {
  return draftValues(draft).join(JOINT);
}

/**
 * The draft with the characters from `from` to `to` of its text replaced. Every value keeps its
 * bounds; only where the change touches the joint between two do they become one.
 */
export function replaceInDraft(
  draft: TagInputDraft,
  from: number,
  to: number,
  text: string,
): readonly string[] {
  const shown = draftText(draft);
  const result: string[] = [];
  // Where the value being read starts in the shown text, and where the next joint does.
  let start = 0;
  let joint = 0;
  const cut = (end: number) =>
    from >= start && from <= end
      ? shown.slice(start, from) + text + shown.slice(to, end)
      : shown.slice(start, end);
  for (const value of draftValues(draft)) {
    joint += value.length;
    const kept = to <= joint || from >= joint + JOINT.length;
    if (kept && joint < shown.length) {
      result.push(cut(joint));
      start = joint + JOINT.length;
    }
    joint += JOINT.length;
  }
  result.push(cut(shown.length));
  return result;
}

/** A change typed into the input: the draft after it, and the characters that came in. */
export function typeInDraft(
  draft: TagInputDraft,
  next: string,
): { draft: TagInputDraft; typed: string } {
  const shown = draftText(draft);
  const most = Math.min(shown.length, next.length);
  let from = 0;
  while (from < most && shown[from] === next[from]) {
    from += 1;
  }
  let same = 0;
  while (same < most - from && shown.at(-1 - same) === next.at(-1 - same)) {
    same += 1;
  }
  const typed = next.slice(from, next.length - same);
  const values = replaceInDraft(draft, from, shown.length - same, typed);
  return { draft: values.length === 1 ? (values[0] ?? "") : values, typed };
}
