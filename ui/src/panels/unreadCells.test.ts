import { describe, expect, it } from "vitest";
import { formatValue } from "./frame";

describe("cells the server did not read", () => {
  it("say so in the reader's language and are told from missing values", () => {
    expect(formatValue("string", "(binary, 12 B)", "de")).toBe("(binär, 12 B)");
    expect(formatValue("string", "(binary, 12 B)", "en")).toBe("(binary, 12 B)");
    expect(formatValue("string", "(not read: GEOMETRY)", "de")).toBe("(nicht gelesen: GEOMETRY)");
    expect(formatValue("json", "(not read: VECTOR)", "de")).toBe("(nicht gelesen: VECTOR)");
    expect(formatValue("string", null, "de")).toBe("");
  });

  it("leaves other text in brackets as it is", () => {
    for (const text of ["(binary)", "(binary, x B)", "(not read)", "(Köln)"]) {
      expect(formatValue("string", text, "de")).toBe(text);
    }
  });
});
