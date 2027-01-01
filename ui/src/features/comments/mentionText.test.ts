import { describe, expect, it } from "vitest";
import { changeDraft, draftLength, toDraft, toStored } from "./mentionText";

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

  it("names a deleted person and a hidden team", () => {
    expect(toDraft(stored, [], WORDS).text).toBe("Ask @Deleted person now");
    const team = toDraft(`@[team:${ID}]`, [{ kind: "team", id: ID, name: null }], WORDS);
    expect(team.text).toBe("@Team");
    expect(toStored(team)).toBe(`@[team:${ID}]`);
  });
});
