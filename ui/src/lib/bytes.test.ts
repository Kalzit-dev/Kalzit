import { describe, expect, it } from "vitest";
import { formatBytes } from "./bytes";

describe("formatBytes", () => {
  it("writes plain bytes with the language's plural", () => {
    expect(formatBytes(0, "en")).toBe("0 bytes");
    expect(formatBytes(1, "en")).toBe("1 byte");
    expect(formatBytes(769, "en")).toBe("769 bytes");
    expect(formatBytes(0, "de")).toBe("0 Byte");
  });

  it("steps up in thousands with the short unit", () => {
    expect(formatBytes(1_500_000, "en")).toBe("1.5 MB");
    expect(formatBytes(2_000, "de")).toBe("2 kB");
  });
});
