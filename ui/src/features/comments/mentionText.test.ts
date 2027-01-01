import { describe, expect, it } from "vitest";
import {
  changeDraft,
  draftLength,
  insertMention,
  mentionQuery,
  toDraft,
  toStored,
  withoutSent,
} from "./mentionText";

const ID = "0b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e";
const WORDS = { person: "Deleted person", team: "Team" };
const stored = `Ask @[user:${ID}] now`;
const draft = toDraft(stored, [{ kind: "user", id: ID, name: "Jonas Brandt" }], WORDS);

describe("mentions in a text being written", () => {
  it("shows names and stores ids", () => {
    expect(draft.text).toBe("Ask @Jonas Brandt now");
    expect(toStored(draft)).toBe(stored);
    expect(draftLength(draft)).toBe("Ask X now".length);
  });

  it("keeps a mention when the text around it changes", () => {
    const before = changeDraft(draft, `Please ask${draft.text.slice(3)}`);
    expect(toStored(before)).toBe(`Please ask @[user:${ID}] now`);
    const after = changeDraft(draft, `${draft.text}!`);
    expect(toStored(after)).toBe(`${stored}!`);
  });

  it("turns a mention into text once its name is changed", () => {
    expect(toStored(changeDraft(draft, "Ask @Jonas Brand now"))).toBe("Ask @Jonas Brand now");
  });

  it("keeps what was typed behind a text that was sent, with its mentions", () => {
    const sent = { text: "Fan replaced", mentions: [] };
    const more = toDraft(`Fan replaced\n${stored}`, [{ kind: "user", id: ID, name: "Jo" }], WORDS);
    const left = withoutSent(more, sent);
    expect(left?.text).toBe("Ask @Jo now");
    expect(left === null ? null : toStored(left)).toBe(stored);
    expect(withoutSent({ text: "Fan replaced ", mentions: [] }, sent)).toBeNull();
    const changed = { text: "Fans replaced", mentions: [] };
    expect(withoutSent(changed, sent)).toBe(changed);
  });

  it("names a deleted person and a hidden team", () => {
    expect(toDraft(stored, [], WORDS).text).toBe("Ask @Deleted person now");
    const team = toDraft(`@[team:${ID}]`, [{ kind: "team", id: ID, name: null }], WORDS);
    expect(team.text).toBe("@Team");
    expect(toStored(team)).toBe(`@[team:${ID}]`);
  });

  it("looks for a name after an @ that begins a word", () => {
    const at = (text: string, caret = text.length) =>
      mentionQuery({ text, mentions: [] }, caret)?.query ?? null;
    expect(at("@")).toBe("");
    expect(at("Ask @jo")).toBe("jo");
    expect(at("Ask (@Jonas Br")).toBe("Jonas Br");
    expect(at("Ask @jo now", 7)).toBe("jo");
    expect(at("Ask @jo and then")).toBeNull();
    expect(at("mail@example")).toBeNull();
    expect(at("Ask @jo\nnow")).toBeNull();
    // Inside a mention there is nothing to look for.
    expect(mentionQuery(draft, 8)).toBeNull();
  });

  it("puts a mention in place of what was typed and keeps the others", () => {
    const typed = changeDraft(draft, `@op ${draft.text}`, 4);
    const other = "1b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e";
    const { draft: next, caret } = insertMention(
      typed,
      { start: 0, end: 3 },
      { kind: "team", id: other, name: "Operations" },
    );
    expect(next.text).toBe("@Operations Ask @Jonas Brandt now");
    expect(caret).toBe("@Operations ".length);
    expect(toStored(next)).toBe(`@[team:${other}] ${stored}`);
  });
});
