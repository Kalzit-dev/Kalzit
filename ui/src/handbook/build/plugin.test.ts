import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HANDBOOK_PAGES, type HandbookSlug } from "../catalog";
import { dockerContext } from "./dockerContext";
import { buildHandbook, checkAnchors, moduleSource, pictureSize } from "./plugin";

/**
 * The handbook as the build makes it from docs/ (decision 9): every page and picture there, both
 * languages matching section by section, and an index per language.
 */

const DOCS = resolve(import.meta.dirname, "../../../../docs");
const built = buildHandbook(DOCS);

describe("the handbook's content", () => {
  it("lists every page of the guide, in English and German", () => {
    const listed = new Set(HANDBOOK_PAGES.flatMap((page) => [page.en, page.de]));
    const files = (dir: string) =>
      readdirSync(join(DOCS, dir)).filter((name) => name.endsWith(".md"));
    for (const name of files("guide")) {
      expect(listed, `docs/guide/${name}`).toContain(`guide/${name}`);
    }
    for (const name of files("guide/de")) {
      expect(listed, `docs/guide/de/${name}`).toContain(`guide/de/${name}`);
    }
  });

  it("has a title for every page and German sections that match the English ones", () => {
    for (const page of built.pages) {
      expect(page.en.title, page.slug).not.toBe("");
      if (page.de !== undefined) {
        expect(
          page.de.headings.map((heading) => heading.level),
          page.slug,
        ).toEqual(page.en.headings.map((heading) => heading.level));
      }
    }
  });

  it("gives each heading of a page its own anchor", () => {
    for (const page of built.pages) {
      for (const version of [page.en, page.de]) {
        if (version === undefined) continue;
        const ids = version.headings.map((heading) => heading.id);
        expect(new Set(ids).size, version.file).toBe(ids.length);
      }
    }
  });

  it("starts no line of a paragraph like a list", () => {
    // Markdown reads a line that starts with "31. " as a list: a date or a number that ends a
    // sentence, wrapped to the start of a line, tears the paragraph in two.
    const torn: string[] = [];
    for (const page of HANDBOOK_PAGES) {
      for (const file of [page.en, page.de]) {
        if (file === undefined) continue;
        let fenced = false;
        let before = "";
        for (const [index, line] of readFileSync(join(DOCS, file), "utf8").split("\n").entries()) {
          if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
          const inText = /^\S/.test(before) && !/^(#|\||>|<|```|~~~|[-+*] |\d+[.)] )/.test(before);
          if (!fenced && inText && /^\d+[.)] /.test(line)) torn.push(`docs/${file}:${index + 1}`);
          before = line;
        }
      }
    }
    expect(torn).toEqual([]);
  });

  it("ships only the pictures the pages show", () => {
    expect(built.images.length).toBeGreaterThan(20);
    expect(built.images.every((path) => path.startsWith("docs/screenshots/"))).toBe(true);
  });

  it("names every picture's size, so its place is kept while it loads", () => {
    const cache = mkdtempSync(join(tmpdir(), "kalzit-handbook-"));
    try {
      const source = moduleSource(built, resolve(DOCS, ".."), cache);
      for (const path of built.images) {
        const { width, height } = pictureSize(resolve(DOCS, "..", path));
        expect(width, path).toBeGreaterThan(0);
        expect(source.split("\n").find((line) => line.startsWith(`["${path}"`))).toContain(
          `width: ${width}, height: ${height}`,
        );
      }
    } finally {
      rmSync(cache, { recursive: true });
    }
  });

  it("reads a picture's size from its header: PNG and the three forms of WebP", () => {
    const folder = mkdtempSync(join(tmpdir(), "kalzit-pictures-"));
    const sizeOf = (bytes: Buffer) => {
      const path = join(folder, "picture");
      writeFileSync(path, bytes);
      return pictureSize(path);
    };
    const webp = (form: string, rest: readonly number[]) =>
      Buffer.concat([Buffer.from(`RIFF\0\0\0\0WEBP${form}\0\0\0\0`, "latin1"), Buffer.from(rest)]);
    const size = { width: 640, height: 400 };
    try {
      const png = Buffer.alloc(33);
      png.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
      png.writeUInt32BE(640, 16);
      png.writeUInt32BE(400, 20);
      expect(sizeOf(png)).toEqual(size);
      expect(sizeOf(webp("VP8X", [0, 0, 0, 0, 0x7f, 2, 0, 0x8f, 1, 0]))).toEqual(size);
      expect(sizeOf(webp("VP8L", [0x2f, 0x7f, 0xc2, 0x63, 0, 0, 0, 0, 0, 0]))).toEqual(size);
      expect(sizeOf(webp("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, 0x80, 2, 0x90, 1]))).toEqual(size);
      expect(() => pictureSize(join(DOCS, "PLAN.md"))).toThrow(/neither PNG nor WebP/);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("indexes both languages", () => {
    expect(built.search.en.entries.length).toBeGreaterThan(300);
    expect(built.search.de.entries.length).toBeGreaterThan(300);
    expect(built.search.de.entries.some((entry) => entry.h === "Bei null anfangen")).toBe(true);
  });

  it("names every page in the type the app's links use", () => {
    // A slug the type does not know cannot be linked from the app; one it knows must exist.
    const slugs: Record<HandbookSlug, true> = {
      overview: true,
      "getting-started": true,
      "query-languages": true,
      dashboards: true,
      panels: true,
      explore: true,
      "saved-analyses": true,
      "graph-patterns": true,
      "graph-explorations": true,
      "calculated-fields": true,
      "graph-algorithms": true,
      "graph-filters": true,
      "graph-time": true,
      traces: true,
      export: true,
      performance: true,
      alerting: true,
      "data-sources": true,
      arangodb: true,
      gremlin: true,
      couchbase: true,
      jira: true,
      zabbix: true,
      warehouses: true,
      sharing: true,
      reports: true,
      ai: true,
      plugins: true,
      administration: true,
      "account-security": true,
      provisioning: true,
      "grafana-import": true,
      installation: true,
      "linux-binary": true,
      https: true,
      "reverse-proxy": true,
      monitoring: true,
      backup: true,
      upgrading: true,
      offline: true,
      updates: true,
      "high-availability": true,
      winget: true,
      "sdk-typescript": true,
      "sdk-go": true,
      glossary: true,
    };
    expect(HANDBOOK_PAGES.map((page) => page.slug).sort()).toEqual(Object.keys(slugs).sort());
  });

  it("reaches the container image's build: every page and picture passes .dockerignore and a COPY", () => {
    // The image builds the UI from a narrow context; a page or picture missing there fails only
    // the docker job, long after the UI build passed everywhere else.
    const { inContext, inCopy } = dockerContext(resolve(DOCS, ".."));
    const paths = [
      ...built.pages.flatMap((page) => [page.en.file, page.de?.file]),
      ...built.images.map((path) => path.replace(/^docs\//, "")),
    ]
      .filter((file) => file !== undefined)
      .map((file) => `docs/${file}`);
    for (const path of new Set(paths)) {
      expect(inContext(path), `${path} in .dockerignore`).toBe(true);
      expect(inCopy(path), `${path} in a COPY of the Dockerfile`).toBe(true);
    }
    // And no more of docs/ than that.
    expect(inContext("docs/PLAN.md")).toBe(false);
    expect(inContext("docs/operations/performance-baseline-0.6.md")).toBe(false);
  });
});

describe("links to sections", () => {
  const backup = built.pages.find((page) => page.slug === "backup");
  const section = backup?.en.headings[1]?.id ?? "";
  const german = backup?.de?.headings[1]?.id ?? "";
  const check = (file: string, href: string) => () =>
    checkAnchors(built.pages, [{ file, hrefs: [href] }]);

  it("pass when the heading is there, in either language, or the target is no page of it", () => {
    expect(section).not.toBe("");
    expect(check("guide/backup.md", `#${section}`)).not.toThrow();
    expect(check("guide/explore.md", `backup.md#${section}`)).not.toThrow();
    expect(check("guide/de/explore.md", `backup.md#${german}`)).not.toThrow();
    expect(check("guide/explore.md", `backup.md#${german}`)).not.toThrow();
    expect(check("guide/explore.md", "../api/datasources.md#nowhere")).not.toThrow();
    expect(check("guide/explore.md", "https://example.com/#nowhere")).not.toThrow();
  });

  it("fail the build for a section no heading has", () => {
    expect(check("guide/backup.md", "#no-such-section")).toThrow(/backup has no such section/);
    expect(check("guide/explore.md", "backup.md#no-such-section")).toThrow(/guide\/explore\.md/);
    expect(check("guide/explore.md", "backup.md#%E0%A4%A")).toThrow(/no such section/);
  });
});
