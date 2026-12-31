import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIGURATION_KEYS, environmentName } from "./environment";
import { SECTIONS } from "./sections";

describe("the variable of a setting", () => {
  it("knows the same configuration keys as the server", () => {
    const rust = readFileSync(
      resolve(import.meta.dirname, "../../../../server/src/settings.rs"),
      "utf8",
    );
    const start = rust.indexOf("fn config_backed(");
    const body = rust.slice(start, rust.indexOf("_ => return None", start));
    const keys = [...body.matchAll(/^\s*"([a-z_.]+)" =>/gm)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(20);
    expect([...CONFIGURATION_KEYS].sort()).toEqual(keys.sort());
  });

  it("shows every value that only the configuration sets in the card for them", () => {
    const shown = SECTIONS.flatMap((section) => section.fileKeys ?? []);
    expect([...shown].sort()).toEqual([...CONFIGURATION_KEYS].sort());
  });

  it("is named after its section, or as a setting", () => {
    expect(environmentName("server.http_addr")).toBe("KALZIT_SERVER_HTTP_ADDR");
    expect(environmentName("audit.retention_days")).toBe("KALZIT_SETTING_AUDIT_RETENTION_DAYS");
  });
});
