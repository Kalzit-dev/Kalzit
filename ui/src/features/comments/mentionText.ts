import type { Mention } from "./api";

/**
 * Mentions in a text being written. Stored, a mention is the id of a person or team
 * (`@[user:<id>]`); in the field it is their name ("@Jonas Brandt"). Which stretches of the text
 * are mentions is kept beside it and moves along with every change. A change inside a name ends
 * that mention: what is left is ordinary text, so nobody is mentioned by half a name.
 */
export interface MentionRange {
  start: number;
  end: number;
  kind: Mention["kind"];
  id: string;
}

export interface MentionDraft {
  text: string;
  mentions: readonly MentionRange[];
}

export const EMPTY_DRAFT: MentionDraft = { text: "", mentions: [] };

const TOKEN = /@\[(user|team):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/g;

/** What stands for a mention whose name the reader does not get. */
export interface MentionWords {
  /** Someone who was deleted. */
  person: string;
  /** A team the reader may not read about, or that is gone. */
  team: string;
}

export type MentionPart = string | { kind: Mention["kind"]; id: string; name: string };

/** The stretches of a stored text: plain text, and mentions with the name to show. */
export function mentionParts(
  text: string,
  mentions: readonly Mention[],
  words: MentionWords,
): MentionPart[] {
  const parts: MentionPart[] = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    const [whole, rawKind, id = ""] = match;
    const kind = rawKind === "team" ? "team" : "user";
    if (match.index > at) parts.push(text.slice(at, match.index));
    const known = mentions.find((mention) => mention.kind === kind && mention.id === id);
    parts.push({ kind, id, name: known?.name ?? (kind === "team" ? words.team : words.person) });
    at = match.index + whole.length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** A stored text as it stands in the field. */
export function toDraft(
  text: string,
  mentions: readonly Mention[],
  words: MentionWords,
): MentionDraft {
  let shown = "";
  const ranges: MentionRange[] = [];
  for (const part of mentionParts(text, mentions, words)) {
    if (typeof part === "string") {
      shown += part;
    } else {
      const start = shown.length;
      shown += `@${part.name}`;
      ranges.push({ start, end: shown.length, kind: part.kind, id: part.id });
    }
  }
  return { text: shown, mentions: ranges };
}

/** The text as it is stored, without the white space around it. */
export function toStored(draft: MentionDraft): string {
  let out = "";
  let at = 0;
  for (const mention of draft.mentions) {
    out += `${draft.text.slice(at, mention.start)}@[${mention.kind}:${mention.id}]`;
    at = mention.end;
  }
  return (out + draft.text.slice(at)).trim();
}

/** What was typed behind a text that was sent meanwhile; `null` for nothing. */
export function withoutSent(draft: MentionDraft, sent: MentionDraft): MentionDraft | null {
  if (!draft.text.startsWith(sent.text)) {
    // Changed in its middle: nobody can tell the parts apart, so all of it stays.
    return draft.text.trim() === "" ? null : draft;
  }
  const text = draft.text.slice(sent.text.length).trimStart();
  const cut = draft.text.length - text.length;
  const mentions = draft.mentions
    .filter((mention) => mention.start >= cut)
    .map((mention) => ({ ...mention, start: mention.start - cut, end: mention.end - cut }));
  return text === "" ? null : { text, mentions };
}

/** How many characters it has for the server: a mention counts as one. */
export function draftLength(draft: MentionDraft): number {
  const names = draft.mentions.reduce(
    (sum, mention) => sum + [...draft.text.slice(mention.start, mention.end)].length - 1,
    0,
  );
  return [...draft.text.trim()].length - names;
}

/**
 * The draft after the field's text became `text`. `caret` is where the caret stands afterwards:
 * what was typed or pasted ends there, which tells two equal letters beside each other apart.
 */
export function changeDraft(draft: MentionDraft, text: string, caret?: number): MentionDraft {
  const before = draft.text;
  const most = Math.min(before.length, text.length);
  let tail = 0;
  const known = caret === undefined ? -1 : text.length - caret;
  if (known >= 0 && known <= most && before.endsWith(text.slice(text.length - known))) {
    tail = known;
  } else {
    while (tail < most && before.at(-1 - tail) === text.at(-1 - tail)) tail += 1;
  }
  let head = 0;
  while (head < most - tail && before[head] === text[head]) head += 1;
  const end = before.length - tail;
  const moved = text.length - before.length;
  const mentions = draft.mentions.flatMap((mention) => {
    if (mention.end <= head) return [mention];
    if (mention.start >= end) {
      return [{ ...mention, start: mention.start + moved, end: mention.end + moved }];
    }
    return [];
  });
  return { text, mentions };
}

/** The word at the caret that a mention may come from: from its "@" to the caret. */
export interface MentionQuery {
  start: number;
  end: number;
  query: string;
}

/** "@" at the start of a word, then a name of at most two words so far. */
const TYPED = /(?:^|[\s([{"'„“])@([^\s@]{0,60}(?: [^\s@]{1,60})?)$/u;

/** What is being looked for at the caret, if it stands after an "@" that is no mention yet. */
export function mentionQuery(draft: MentionDraft, caret: number): MentionQuery | null {
  const query = TYPED.exec(draft.text.slice(0, caret))?.[1];
  if (query === undefined) return null;
  const start = caret - query.length - 1;
  const taken = draft.mentions.some((mention) => mention.start <= start && start < mention.end);
  return taken ? null : { start, end: caret, query };
}

/** The draft with a mention in place of what was typed, and where the caret goes. */
export function insertMention(
  draft: MentionDraft,
  { start, end }: Pick<MentionQuery, "start" | "end">,
  { kind, id, name }: { kind: Mention["kind"]; id: string; name: string },
): { draft: MentionDraft; caret: number } {
  const after = draft.text.slice(end);
  const space = /^\s/.test(after) ? "" : " ";
  const shown = `@${name}`;
  const moved = shown.length + space.length - (end - start);
  const mentions = [
    ...draft.mentions.filter((mention) => mention.end <= start),
    { start, end: start + shown.length, kind, id },
    ...draft.mentions
      .filter((mention) => mention.start >= end)
      .map((mention) => ({
        ...mention,
        start: mention.start + moved,
        end: mention.end + moved,
      })),
  ];
  return {
    draft: { text: `${draft.text.slice(0, start)}${shown}${space}${after}`, mentions },
    caret: start + shown.length + 1,
  };
}
