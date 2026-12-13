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
