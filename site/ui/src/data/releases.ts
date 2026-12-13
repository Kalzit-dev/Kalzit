/**
 * What is published (board UiSite, frame 12, D6). A page or a variant may name the version it
 * comes with (`since: 0.8.8`); until that version is out, it carries the quiet note “from 0.8.8,
 * not released yet”. A version is out once its release notes stand in docs/releases/v<version>.md:
 * the release pull request writes them, and the tag follows it. The note then goes by itself.
 *
 * The notes are found by the bundler relative to this file, not from the folder the build runs
 * in, so a build started elsewhere cannot mark every version as not released. Only the names
 * are used; the files themselves are never loaded.
 */
const NOTES = Object.keys(import.meta.glob("../../../../docs/releases/v*.md"));

const RELEASED = new Set(
  NOTES.map((path) => /\/v([^/]+)\.md$/.exec(path)?.[1]).filter(
    (version): version is string => version !== undefined,
  ),
);

if (RELEASED.size === 0) {
  throw new Error(
    "No release notes found in docs/releases: the site cannot tell what is released.",
  );
}

export function isReleased(version: string): boolean {
  return RELEASED.has(version);
}

/** The version to name in the note, or null when there is none to show. */
export function unreleased(since: string | undefined): string | null {
  if (since === undefined || since === "") return null;
  return isReleased(since) ? null : since;
}
