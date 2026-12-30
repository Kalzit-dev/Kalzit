/**
 * What is published (board UiSite, frame 12, D6). A page or a variant may name the version it
 * comes with (`since: 0.8.8`); until that version is out, it carries the quiet note “from 0.8.8,
 * not released yet”. A version is out once its release notes stand in docs/releases/v<version>.md:
 * the release pull request writes them, and the tag follows it. The note then goes by itself.
 *
 * The list comes from scripts/releases.mjs, which finds the notes from its own place and stops
 * the build when there are none, so a build started elsewhere cannot mark every version as not
 * released. The bundler reads the file next to this one (the type check needs no generated file);
 * when the step has not run, nothing is found and the build stops here.
 */
const FOUND = Object.values(
  import.meta.glob<{ released: string[] }>("../generated/releases.json", {
    eager: true,
    import: "default",
  }),
);
const LIST = FOUND[0];
if (LIST === undefined || LIST.released.length === 0) {
  throw new Error("src/generated/releases.json is missing or empty: run scripts/releases.mjs.");
}
const RELEASED = new Set<string>(LIST.released);

export function isReleased(version: string): boolean {
  return RELEASED.has(version);
}

/** The version to name in the note, or null when there is none to show. */
export function unreleased(since: string | undefined): string | null {
  if (since === undefined || since === "") return null;
  return isReleased(since) ? null : since;
}
