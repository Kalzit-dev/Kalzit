import { describe, expect, it } from "vitest";
import { partsOf } from "../src/data/parts";
import { isReleased, unreleased } from "../src/data/releases";
import { areaOf, usageOf } from "../src/data/usage";
import { attrs } from "../src/examples/options";
import { EXAMPLES } from "../src/examples/registry";
import { defaults, fullCode } from "../src/examples/types";

/** The parts of a component page that are worked out at build time. */
describe("a component page", () => {
  it("names a version as not released until its release notes exist", () => {
    expect(isReleased("0.8.7")).toBe(true);
    expect(isReleased("99.0.0")).toBe(false);
    expect(unreleased("0.8.7")).toBeNull();
    expect(unreleased("99.0.0")).toBe("99.0.0");
    expect(unreleased(undefined)).toBeNull();
  });

  it("splits the body into one text per further component", () => {
    const parts = partsOf("\n## LinkButton\n\nA link.\n\n## Other\n\nMore\ntext.\n");
    expect(parts).toEqual({ LinkButton: "A link.", Other: "More\ntext." });
  });

  it("counts the uses of a component by area, without its own file", () => {
    expect(areaOf("features/admin/org/Roles.tsx")).toBe("features/admin");
    expect(areaOf("panels/graph/Canvas.tsx")).toBe("panels/graph");
    expect(areaOf("components/Dialog.tsx")).toBe("components");
    expect(areaOf("main.tsx")).toBe(".");
    const usage = usageOf("Button", "Button", "en");
    expect(usage.total).toBeGreaterThan(0);
    expect(usage.areas.reduce((sum, area) => sum + area.files, 0)).toBe(usage.total);
    expect(usage.areas.find((area) => area.folder === "ui/src/features/admin")?.label).toBe(
      "Administration",
    );
  });
});

describe("the code of a live example", () => {
  it("writes JSX attributes: strings quoted, true bare, the rest left out", () => {
    expect(attrs({ variant: "primary", block: true, loading: false, icon: null })).toBe(
      ' variant="primary" block',
    );
  });

  it("follows the options and adds the imports for “Code”", () => {
    const button = EXAMPLES.get("button")?.spec;
    if (button === undefined) throw new Error("no button example");
    const values = defaults(button);
    expect(button.code?.(values, "en")).toBe('<Button variant="primary">Save</Button>');
    expect(button.code?.({ ...values, variant: "secondary" }, "de")).toBe(
      "<Button>Abbrechen</Button>",
    );
    expect(fullCode(button, values, "en")).toBe(
      'import { Button } from "../components/Button";\n\n<Button variant="primary">Save</Button>',
    );
  });

  it("has a spec for every example the pages name", () => {
    for (const name of [
      "button",
      "button-variants",
      "button-do",
      "button-dont",
      "dialog",
      "table",
    ]) {
      expect(EXAMPLES.has(name), name).toBe(true);
    }
  });
});
