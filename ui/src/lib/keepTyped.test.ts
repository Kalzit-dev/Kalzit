import { describe, expect, it } from "vitest";
import { followStored, keepTyped } from "./keepTyped";

interface Form {
  name: string;
  note: string;
  tags: string[];
}

describe("a form after its save came back", () => {
  const sent: Form = { name: " Lager ", note: "", tags: ["a"] };
  const stored: Form = { name: "Lager", note: "", tags: ["a"] };

  it("takes the stored values where nothing was typed meanwhile", () => {
    expect(keepTyped({ ...sent, tags: ["a"] }, sent, stored)).toEqual(stored);
  });

  it("keeps what was typed while the save ran", () => {
    expect(keepTyped({ ...sent, note: "neu", tags: ["a", "b"] }, sent, stored)).toEqual({
      name: "Lager",
      note: "neu",
      tags: ["a", "b"],
    });
  });
});

describe("a text field whose stored value changed under it", () => {
  it("follows while nothing else was typed", () => {
    expect(followStored("Lager ", "Lager", "Lager Nord")).toBe("Lager Nord");
    expect(followStored(" Lager Nord", "Lager", "Lager Nord")).toBe("Lager Nord");
  });

  it("keeps what was typed", () => {
    expect(followStored("Lager Ost", "Lager", "Lager Nord")).toBe("Lager Ost");
  });
});
