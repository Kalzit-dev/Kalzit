import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  changeAnchor,
  changes,
  compareVersions,
  kitLines,
  lineHtml,
  RELEASES_DIR,
  refOf,
} from "../src/data/changes";

const NOTE = `# Kalzit 9.1.0

A lead.

## Improved

- Something for the people who use Kalzit.

## Fixed

- A fix.

## Kit

- Button: new variant \`bar\`,
  for bars.
- Splitter: removed; use [Drawer](../guide/drawer.md).
`;

describe("the kit lines of the release notes", () => {
  it("reads only the Kit section, continuation lines joined", () => {
    expect(kitLines(NOTE)).toEqual([
      "Button: new variant `bar`, for bars.",
      "Splitter: removed; use [Drawer](../guide/drawer.md).",
    ]);
    expect(kitLines("## Improved\n\n- Not the kit.\n")).toEqual([]);
    expect(kitLines(NOTE.replace(/\n/g, "\r\n"))).toHaveLength(2);
  });

  it("keeps code and emphasis, and turns a link into its text", () => {
    expect(lineHtml("Button: new variant `bar`.")).toBe("Button: new variant <code>bar</code>.");
    expect(lineHtml("use [Drawer](../guide/drawer.md) **now**")).toBe(
      "use Drawer <strong>now</strong>",
    );
  });

  it("shows raw HTML in a line as text, never as markup", () => {
    expect(lineHtml('Card: <img src=x onerror="alert(1)"> and <b>bold</b>')).toBe(
      "Card: &lt;img src=x onerror=&quot;alert(1)&quot;&gt; and &lt;b&gt;bold&lt;/b&gt;",
    );
    expect(lineHtml("<script>alert(1)</script>")).not.toContain("<script");
    expect(lineHtml("a < b & `<code>`")).toBe("a &lt; b &amp; <code>&lt;code&gt;</code>");
  });

  it("turns only http and https addresses into links, every other scheme into text", () => {
    expect(lineHtml("<javascript:alert(1)>")).not.toContain("<a");
    expect(lineHtml("[x](javascript:alert(1))")).toBe("x");
    expect(lineHtml("![a chart](https://example.org/x.png)")).toBe("a chart");
    expect(lineHtml("<https://kalzit.dev/>")).toBe(
      '<a class="s-external" href="https://kalzit.dev/" rel="noopener">https://kalzit.dev/<span class="s-sr-only"> (opens another site)</span></a>',
    );
    expect(lineHtml("see https://kalzit.dev/ now")).toContain('href="https://kalzit.dev/"');
    expect(lineHtml("<mailto:a@b.c>")).not.toContain("<a");
  });

  it("links a version's notes at its tag, the one untagged version on main", () => {
    expect(refOf("0.8.7")).toBe("v0.8.7");
    expect(refOf("0.1.0")).toBe("main");
  });

  it("sorts versions as numbers and gives each an anchor", () => {
    const sorted = ["0.8.9", "0.8.10", "0.10.0", "0.9.1"].sort(compareVersions);
    expect(sorted).toEqual(["0.8.9", "0.8.10", "0.9.1", "0.10.0"]);
    expect(changeAnchor("0.8.7")).toBe("v0-8-7");
    expect(changeAnchor(null)).toBe("unreleased");
  });
});

describe("the page's list", () => {
  const dir = mkdtempSync(join(tmpdir(), "kalzit-ui-site-changes-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("puts main first with the fragments' lines, then the versions, newest first", () => {
    mkdirSync(join(dir, "unreleased"));
    writeFileSync(join(dir, "unreleased", "README.md"), "## Kit\n\n- Not a fragment.\n");
    writeFileSync(join(dir, "unreleased", "20-b.md"), "## Fixed\n\n- x\n\n## Kit\n\n- Second.\n");
    writeFileSync(join(dir, "unreleased", "10-a.md"), "## Kit\n\n- First.\n");
    writeFileSync(join(dir, "v9.1.0.md"), NOTE);
    writeFileSync(join(dir, "v9.0.0.md"), "# Kalzit 9.0.0\n\n## Improved\n\n- x\n");
    writeFileSync(join(dir, "v10.0.0.md"), "# Kalzit 10.0.0\n");
    const list = changes(dir);
    expect(list.map((change) => change.version)).toEqual([null, "10.0.0", "9.1.0", "9.0.0"]);
    expect(list[0]?.lines).toEqual(["First.", "Second."]);
    expect(list[2]?.lines).toHaveLength(2);
    expect(list[3]).toEqual({
      version: "9.0.0",
      lines: [],
      source: "docs/releases/v9.0.0.md",
      ref: "v9.0.0",
    });
    expect(list[0]?.ref).toBe("main");
  });

  it("leaves main out when no fragment has kit lines", () => {
    rmSync(join(dir, "unreleased", "10-a.md"));
    rmSync(join(dir, "unreleased", "20-b.md"));
    expect(changes(dir)[0]?.version).toBe("10.0.0");
  });

  it("lists every released version of the real notes", () => {
    const released = readdirSync(RELEASES_DIR).filter((name) => /^v[\d.]+\.md$/.test(name));
    const list = changes().filter((change) => change.version !== null);
    expect(list).toHaveLength(released.length);
  });
});
