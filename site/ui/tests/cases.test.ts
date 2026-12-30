import { describe, expect, it } from "vitest";
import { casesOf } from "../src/examples/cases";
import { onOff, overPage } from "../src/examples/options";
import { EXAMPLES } from "../src/examples/registry";
import type { ExampleSpec } from "../src/examples/types";

const spec: ExampleSpec = {
  height: 100,
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [{ value: "medium" }, { value: "small", label: { en: "small", de: "klein" } }],
      default: "medium",
    },
    onOff("disabled", { en: "Disabled", de: "Deaktiviert" }),
    onOff("hint", { en: "Hint", de: "Hinweis" }, true),
    overPage(onOff("open", { en: "Open", de: "Offen" })),
  ],
};

describe("the cases of a component page", () => {
  it("show every value of an option, the others at their default", () => {
    const [size] = casesOf(spec, "de");
    expect(size?.title).toBe("Größe");
    expect(size?.cases.map((entry) => entry.name)).toEqual(["medium", "klein"]);
    expect(size?.cases[1]?.values).toEqual({
      size: "small",
      disabled: "off",
      hint: "on",
      open: "off",
    });
  });

  it("show a yes/no option by its other value, and leave out what opens over the page", () => {
    const [, switches] = casesOf(spec, "en");
    expect(switches?.title).toBeNull();
    expect(switches?.cases.map((entry) => entry.name)).toEqual(["Disabled", "Hint: off"]);
    expect(switches?.cases[0]?.values.disabled).toBe("on");
    expect(switches?.cases[1]?.values.hint).toBe("off");
  });

  it("have distinct names in every example, in both languages", () => {
    for (const [name, example] of EXAMPLES) {
      for (const locale of ["en", "de"] as const) {
        for (const group of casesOf(example.spec, locale)) {
          const names = group.cases.map((entry) => entry.name);
          expect(new Set(names).size, `${name}: ${names.join(", ")}`).toBe(names.length);
        }
      }
    }
  });
});
