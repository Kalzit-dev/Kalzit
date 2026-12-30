import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDist, externalLoads, isExternal } from "../scripts/checks.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A small built site in a temporary folder. */
function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "kalzit-ui-site-"));
  dirs.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const head = (en: string, de: string) =>
  `<link rel="alternate" hreflang="en" href="https://ui.kalzit.dev${en}"><link rel="alternate" hreflang="de" href="https://ui.kalzit.dev${de}">`;

describe("nothing from outside", () => {
  it("tells other hosts from the site's own addresses", () => {
    expect(isExternal("https://fonts.googleapis.com/css")).toBe(true);
    expect(isExternal("//cdn.example.org/a.js")).toBe(true);
    expect(isExternal("/_astro/a.js")).toBe(false);
    expect(isExternal("https://ui.kalzit.dev/components/")).toBe(false);
    expect(isExternal("data:image/svg+xml,")).toBe(false);
  });

  it("finds a font, a script and a frame from another host, but not a link", () => {
    const html = `<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2">
      <script src="https://cdn.example.org/x.js"></script></head>
      <body><iframe src="https://example.org/"></iframe><a href="https://github.com/">GitHub</a>
      <link rel="canonical" href="https://kalzit.dev/"></body></html>`;
    expect(externalLoads("html", html)).toEqual([
      "https://cdn.example.org/x.js",
      "https://example.org/",
      "https://fonts.googleapis.com/css2",
    ]);
    expect(externalLoads("css", "a{background:url(https://example.org/a.png)}")).toEqual([
      "https://example.org/a.png",
    ]);
    expect(externalLoads("css", "@font-face{src:url(../fonts/a.woff2)}")).toEqual([]);
    expect(externalLoads("js", 'fetch("https://example.org/count")')).toEqual([
      "https://example.org/count",
    ]);
    expect(externalLoads("js", 'throw Error("see https://react.dev/errors/1")')).toEqual([]);
  });

  it("fails a built site that loads from another host", () => {
    const dir = site({
      "index.html": `<html><head>${head("/", "/de/")}<link rel="stylesheet" href="https://fonts.googleapis.com/x"></head></html>`,
      "de/index.html": `<html><head>${head("/", "/de/")}</head></html>`,
    });
    expect(checkDist(dir)).toEqual([
      "External request in /index.html: https://fonts.googleapis.com/x",
    ]);
  });
});

describe("links and anchors", () => {
  it("passes a site whose links, anchors and counterparts are all there", () => {
    const dir = site({
      "index.html": `<html><head>${head("/", "/de/")}</head><body><a href="/components/#fields">x</a></body></html>`,
      "de/index.html": `<html><head>${head("/", "/de/")}</head><body><a href="/de/">x</a></body></html>`,
      "components/index.html": `<html><head>${head("/components/", "/de/komponenten/")}</head><body><h2 id="fields">F</h2></body></html>`,
      "de/komponenten/index.html": `<html><head>${head("/components/", "/de/komponenten/")}</head></html>`,
    });
    expect(checkDist(dir)).toEqual([]);
  });

  it("names a dead link, a missing anchor and a missing counterpart", () => {
    const dir = site({
      "index.html": `<html><head>${head("/", "/de/")}</head><body><a href="/gone/">x</a><a href="/#nope">y</a></body></html>`,
      "components/index.html": `<html><head>${head("/components/", "/de/komponenten/")}</head></html>`,
    });
    expect(checkDist(dir).sort()).toEqual(
      [
        "Dead link in /index.html: /gone/",
        "Missing anchor in /index.html: /#nope",
        "Missing de page for /index.html: /de/",
        "Missing de page for /components/index.html: /de/komponenten/",
      ].sort(),
    );
  });
});
