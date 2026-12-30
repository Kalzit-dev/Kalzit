import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GROUPS } from "../../e2e/visual/kitGallery";
import internal from "../components/kitInternal.json";
import { Gallery } from "./Gallery";
import de from "./messages/de.json";
import en from "./messages/en.json";

const COMPONENTS = resolve(import.meta.dirname, "../components");
const SOURCE = readdirSync(import.meta.dirname)
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
  .map((file) => readFileSync(resolve(import.meta.dirname, file), "utf8"))
  .join("\n");

/**
 * Components of the kit the gallery does not draw, each with the reason (owner rule, 13 Dec: the
 * gallery shows every component we have). Keep this list short; a new component gets its case
 * in the gallery instead. The list is shared with the kit's site (site/ui/tests/coverage.test.ts,
 * board UiSite): what the gallery leaves out has no page there either.
 */
const INTERNAL: Readonly<Record<string, string>> = internal;

/** Every exported component of components/*.tsx, by name, with its file. */
function exportedComponents(): { name: string; file: string }[] {
  return readdirSync(COMPONENTS)
    .filter((file) => /^[A-Z]\w*\.tsx$/.test(file) && !file.endsWith(".test.tsx"))
    .flatMap((file) =>
      [
        ...readFileSync(resolve(COMPONENTS, file), "utf8").matchAll(
          /^export function ([A-Z]\w*)/gm,
        ),
      ].map((match) => ({ name: match[1] ?? "", file })),
    );
}

describe("the kit gallery", () => {
  it("shows every exported component of the kit", () => {
    const components = exportedComponents();
    expect(components.length).toBeGreaterThan(60);
    const missing = components
      .filter(
        ({ name }) => INTERNAL[name] === undefined && !new RegExp(`<${name}[\\s/>]`).test(SOURCE),
      )
      .map(({ name, file }) => `${name} (components/${file})`);
    expect(missing, "add these to the kit gallery (ui/src/kitGallery)").toEqual([]);
    // A reason for a component that the gallery draws after all, or that is gone, is stale.
    const names = new Set(components.map(({ name }) => name));
    expect(
      Object.keys(INTERNAL).filter(
        (name) => !names.has(name) || new RegExp(`<${name}[\\s/>]`).test(SOURCE),
      ),
    ).toEqual([]);
  });

  it("has a section for every group the visual comparison takes, and no other", async () => {
    const root = createRootRoute({ component: Gallery });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    const { container } = render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Kit gallery", level: 1 });
    for (const group of GROUPS) {
      expect(container.querySelector(`#kit-${group}`)).not.toBeNull();
    }
    // A group missing from GROUPS (e2e/visual/kitGallery.ts) would never be pictured.
    const drawn = [...container.querySelectorAll(".kit-gallery__group")].map((group) => group.id);
    expect(drawn.sort()).toEqual(GROUPS.map((group) => `kit-${group}`).sort());
  });

  it("has the same keys, none empty, no formal address", () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    // The app's own check (i18n.test.ts, "address the user with du"), word for word.
    const formal = /\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)\b/;
    for (const [key, text] of Object.entries(de)) {
      expect(text, key).not.toBe("");
      expect(formal.test(text), `${key} uses the formal address: ${text}`).toBe(false);
    }
    for (const [key, text] of Object.entries(en)) {
      expect(text, key).not.toBe("");
    }
  });

  it("uses no word the glossary says to avoid in German", () => {
    // The gallery's texts are not in the app's catalogs, so the glossary test of i18n.test.ts
    // does not see them; the same list (docs/glossary.md, column "Nicht verwenden") runs here
    // over the German file. The English file keeps "Disabled" and "Tiles" on purpose (messages.ts).
    const glossary = readFileSync(
      resolve(import.meta.dirname, "../../../docs/glossary.md"),
      "utf8",
    );
    const avoid: string[] = [];
    for (const line of glossary.split("\n")) {
      const cells = line.split("|").map((cell) => cell.trim());
      if (cells.length !== 6 || cells[1] === "Deutsch" || cells[1]?.startsWith("---")) continue;
      for (const raw of (cells[4] ?? "").split(",").map((part) => part.trim())) {
        const qualified = /^(.*?)\s*\((.+)\)$/.exec(raw);
        if (raw === "") continue;
        if (qualified === null) avoid.push(raw);
        else if (qualified[2] === "im Deutschen") avoid.push(qualified[1] ?? "");
      }
    }
    expect(avoid.length).toBeGreaterThan(20);
    const found: string[] = [];
    for (const word of avoid) {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}-])${escaped}($|[^\\p{L}\\p{N}-])`, "u");
      for (const [key, text] of Object.entries(de)) {
        if (pattern.test(text)) found.push(`${key} uses "${word}": ${text}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("uses only keys the texts have", () => {
    const used = [...SOURCE.matchAll(/\bg\("(kitGallery\.\w+)"\)/g)].map((match) => match[1] ?? "");
    expect(used.length).toBeGreaterThan(100);
    expect(used.filter((key) => !(key in en))).toEqual([]);
    expect(Object.keys(en).filter((key) => !used.includes(key))).toEqual([]);
  });
});
