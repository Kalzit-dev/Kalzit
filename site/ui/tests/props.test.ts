import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { PropsFile } from "../src/data/props";
import baseline from "./props.baseline.json";

/**
 * The props of the component pages (board UiSite, D5) come from scripts/props.mjs, which reads
 * the kit's TypeScript types and their comments. A prop without a comment shows an empty
 * description; the list of those may only get shorter. A new prop needs its comment, and a prop
 * that got one leaves props.baseline.json.
 */
const ROOT = resolve(import.meta.dirname, "..");
let props: PropsFile;

beforeAll(() => {
  const run = spawnSync(process.execPath, ["scripts/props.mjs"], { cwd: ROOT, encoding: "utf8" });
  expect(run.status, run.stderr).toBe(0);
  props = JSON.parse(readFileSync(resolve(ROOT, "src/generated/props.json"), "utf8")) as PropsFile;
}, 180_000);

function undocumented(): string[] {
  return Object.values(props)
    .flat()
    .flatMap((doc) =>
      doc.props.filter((prop) => prop.description === "").map((prop) => `${doc.name}.${prop.name}`),
    )
    .sort();
}

describe("the props of the kit", () => {
  it("read every component file, each with its components", () => {
    expect(Object.keys(props).length).toBeGreaterThan(30);
    const button = props.Button?.map((doc) => doc.name);
    expect(button).toEqual(["Button", "LinkButton"]);
  });

  it("spell out short unions in the order of the source, with the defaults of the signature", () => {
    const variant = props.Button?.[0]?.props.find((prop) => prop.name === "variant");
    expect(variant?.type).toMatch(/^"primary" \| "secondary" \| "ghost"/);
    expect(variant?.default).toBe('"secondary"');
    expect(variant?.description).not.toBe("");
    const loading = props.Button?.[0]?.props.find((prop) => prop.name === "loading");
    expect(loading?.default).toBe("false");
  });

  it("name the element a component passes its other attributes to", () => {
    expect(props.Button?.[0]?.inherits).toEqual({
      element: "button",
      omitted: ["className", "children"],
    });
    expect(props.Button?.[0]?.ref).toBe(true);
    expect(props.Table?.find((doc) => doc.name === "TableRow")?.inherits?.element).toBe("tr");
  });

  it("read other shapes of props the same way", () => {
    const find = (file: string, component: string, prop: string) =>
      props[file]?.find((doc) => doc.name === component)?.props.find((p) => p.name === prop);

    // A generic component keeps its type parameter as written.
    expect(find("Tabs", "Tabs", "value")?.type).toBe("K");
    expect(find("Tabs", "Tabs", "tabs")?.type).toBe("readonly TabItem<K>[]");
    // A function type as written; an optional one without its `| undefined`.
    expect(find("Popover", "Popover", "onClose")?.type).toBe("(returnFocus: boolean) => void");
    expect(find("Tag", "Tag", "onRemove")?.type).toBe("() => void");
    expect(find("Tag", "Tag", "removeLabel")?.type).toBe("string");
    // `unknown` in an inline props type stays `unknown`.
    expect(find("QueryPreview", "QueryPreview", "query")?.type).toBe("unknown");
    // A union of number literals with its default from the signature.
    expect(find("Popover", "Popover", "headingLevel")?.type).toBe("2 | 3 | 4 | 5 | 6");
    expect(find("Popover", "Popover", "headingLevel")?.default).toBe("3");
    // Required and optional, and a default that is a string literal.
    expect(find("Progress", "Progress", "label")?.required).toBe(true);
    expect(find("Progress", "Progress", "value")?.required).toBe(false);
    expect(find("Toggletip", "Toggletip", "icon")?.default).toBe('"info"');
  });

  it("take the type from the prop's own declaration, not from a namesake in the file", () => {
    const type = (file: string, component: string, prop: string) =>
      props[file]?.find((doc) => doc.name === component)?.props.find((p) => p.name === prop)?.type;
    expect(type("Tabs", "Tabs", "label")).toBe("string");
    expect(type("Tabs", "TabLinks", "label")).toBe("string");
    expect(type("SegmentedControl", "SegmentedControl", "label")).toBe("string");
    expect(type("Menu", "MenuItem", "label")).toBe("ReactNode");
    expect(type("Menu", "MenuItemContent", "label")).toBe("ReactNode");
    expect(type("Menu", "MenuGroup", "label")).toBe("ReactNode");
    expect(type("FigureTile", "FigureTile", "label")).toBe("ReactNode");
    expect(type("Dialog", "FormDialog", "onSubmit")).toBe("() => void");
  });

  it("say whether a component takes children or a ref, and what it passes on", () => {
    const doc = (file: string, component: string) =>
      props[file]?.find((entry) => entry.name === component);
    expect(doc("Drawer", "Drawer")?.children).toBe(true);
    expect(doc("Progress", "Progress")?.children).toBe(false);
    expect(doc("FloatingTooltip", "FloatingTooltip")?.ref).toBe(true);
    expect(doc("Toaster", "Toaster")?.props).toEqual([]);
    expect(doc("Notice", "Notice")?.inherits).toEqual({ element: "div", omitted: ["className"] });
    expect(doc("Progress", "Progress")?.inherits).toBeNull();
    // Several components in one file, in the order of the file.
    expect(props.Badge?.map((entry) => entry.name)).toEqual([
      "BadgeButton",
      "BadgeList",
      "BadgeItem",
      "Badge",
    ]);
  });

  it("let the props without a comment only get fewer", () => {
    const known = new Set(baseline.undocumented);
    const grown = undocumented().filter((name) => !known.has(name));
    expect(grown.map((name) => `Undocumented props grew: ${name}`)).toEqual([]);
  });

  it("list no prop in the baseline that has its comment now", () => {
    const now = new Set(undocumented());
    const stale = baseline.undocumented.filter((name) => !now.has(name));
    expect(stale, "remove these from tests/props.baseline.json").toEqual([]);
  });
});
