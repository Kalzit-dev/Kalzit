import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * What is published (board UiSite, frame 12, D6). A page or a variant may name the version it
 * comes with (`since: 0.8.8`); until that version is out, it carries the quiet note “from 0.8.8,
 * not released yet”. A version is out once its release notes stand in docs/releases/v<version>.md:
 * the release pull request writes them, and the tag follows it. The note then goes by itself.
 */
const RELEASES = resolve(process.cwd(), "../../docs/releases");

export function isReleased(version: string): boolean {
  return existsSync(resolve(RELEASES, `v${version}.md`));
}

/** The version to name in the note, or null when there is none to show. */
export function unreleased(since: string | undefined): string | null {
  if (since === undefined || since === "") return null;
  return isReleased(since) ? null : since;
}
