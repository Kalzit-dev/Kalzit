import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RELEASE_NOTES, releasedVersions } from "../scripts/releases.mjs";

/**
 * The released versions come from docs/releases, found from the script's own place. A missing or
 * empty folder stops the build instead of marking every version "not released yet".
 */
const made: string[] = [];
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "kalzit-ui-releases-"));
  made.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the released versions", () => {
  it("are read from the repository's docs/releases, wherever the build runs", () => {
    expect(RELEASE_NOTES.replaceAll("\\", "/")).toMatch(/\/docs\/releases$/);
    const versions = releasedVersions();
    expect(versions).toContain("0.8.7");
    expect(versions).not.toContain("unreleased");
  });

  it("take only the notes of a version", () => {
    const dir = folder();
    writeFileSync(join(dir, "v1.2.3.md"), "# 1.2.3\n");
    writeFileSync(join(dir, "README.md"), "notes\n");
    expect(releasedVersions(dir)).toEqual(["1.2.3"]);
  });

  it("stop the build when the folder is missing", () => {
    expect(() => releasedVersions(join(folder(), "missing"))).toThrow(/No release notes folder/);
  });

  it("stop the build when the folder has no notes", () => {
    expect(() => releasedVersions(folder())).toThrow(/No release notes in/);
  });
});
