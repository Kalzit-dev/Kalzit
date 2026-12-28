import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { pack, packed } from "../../scripts/pack.mjs";

/** The last step of the build: text files are left in their gzip form only (scripts/pack.mjs). */

const root = mkdtempSync(join(tmpdir(), "pack-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("packing the bundle", () => {
  it("replaces text files and leaves index.html and pictures", () => {
    const script = "const a = 1;\n".repeat(100);
    mkdirSync(join(root, "assets"));
    writeFileSync(join(root, "index.html"), "<html></html>");
    writeFileSync(join(root, "layers.css"), "@layer base;");
    writeFileSync(join(root, "icon.png"), "picture");
    writeFileSync(join(root, "assets", "a.js"), script);

    expect(pack(root)).toMatchObject({ files: 2, before: script.length + 12 });
    expect(readdirSync(root).sort()).toEqual(["assets", "icon.png", "index.html", "layers.css.gz"]);
    expect(readdirSync(join(root, "assets"))).toEqual(["a.js.gz"]);
    expect(gunzipSync(readFileSync(join(root, "assets", "a.js.gz"))).toString()).toBe(script);
    expect(readFileSync(join(root, "index.html"), "utf8")).toBe("<html></html>");

    // A second run finds nothing left to do.
    expect(pack(root).files).toBe(0);
  });

  it("makes the same bytes on every system", () => {
    const out = packed(Buffer.from("text"));
    expect([...out.subarray(0, 2)]).toEqual([0x1f, 0x8b]);
    expect([...out.subarray(4, 8)], "no time").toEqual([0, 0, 0, 0]);
    expect(out[9], "no system").toBe(255);
  });
});
