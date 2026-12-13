import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The site follows the kit where its own layout depends on the kit's: a media query cannot read
 * a token, so the widths are compared here.
 */
const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), "utf8");

/** The width of the first `@media (max-width: …)` rule that holds `selector`. */
function narrowWidth(css: string, selector: string): string | undefined {
  for (const match of css.matchAll(/@media \(max-width: ([\d.]+rem)\) \{([\s\S]*?)\n {2}\}/g)) {
    if (match[2]?.includes(selector)) return match[1];
  }
  return undefined;
}

describe("breakpoints shared with the kit", () => {
  it("the standing menu turns where the kit opens menus below their anchor", () => {
    const kit = narrowWidth(read("../../../ui/src/components/menu.css"), ".menu {");
    const site = narrowWidth(read("../src/styles/example.css"), ".s-menu-room");
    expect(kit).toBeDefined();
    expect(site).toBe(kit);
  });
});
