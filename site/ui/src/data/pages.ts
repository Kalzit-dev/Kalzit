import { GROUPS, slugOf } from "./groups";

/**
 * The component files that have their page: one Markdown file per language in
 * src/content/components (<slug>.en.md, <slug>.de.md). The coverage test names every component
 * file without one.
 */
const CONTENT = import.meta.glob("../content/components/*.en.md");

export function componentPages(): string[] {
  const slugs = new Set(
    Object.keys(CONTENT).map((path) => path.replace(/^.*\/([^/]+)\.en\.md$/, "$1")),
  );
  return GROUPS.flatMap((group) => group.files).filter((file) => slugs.has(slugOf(file)));
}
