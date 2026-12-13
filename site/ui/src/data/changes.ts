import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import { UI_SRC } from "./kit";

/**
 * The page "Changes" (board UiSite, frame 10): what changed in the kit, from Kalzit's release
 * notes. Most lines of the notes are about using Kalzit and not about the kit, so a note has an
 * optional section "## Kit". A fragment in docs/releases/unreleased carries it until the release;
 * the release pull request moves it into docs/releases/v<version>.md as the last section. Only
 * this page reads it; the About page in Kalzit leaves it out. Versions from before the section
 * stand with a link to their notes, and nobody writes lines for them afterwards.
 */
export const RELEASES_DIR = resolve(UI_SRC, "../../docs/releases");
export const UNRELEASED_DIR = resolve(RELEASES_DIR, "unreleased");

const KIT_HEADING = "## Kit";

/** The list items of a note's "## Kit" section, as Markdown; empty when it has none. */
export function kitLines(markdown: string): string[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === KIT_HEADING);
  if (start === -1) return [];
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2} /.test(line)) break;
    const item = /^[-*] (.*)$/.exec(line);
    if (item?.[1] !== undefined) {
      items.push(item[1].trim());
    } else if (line.trim() !== "" && items.length > 0) {
      // A continuation line of the item above.
      items[items.length - 1] = `${items[items.length - 1]} ${line.trim()}`;
    }
  }
  return items;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Only the Markdown the page renders turns into HTML: raw HTML in a note shows as text, because
 * the line goes into the page as HTML (set:html).
 */
const marked = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    // Only http and https become a link, marked as one to another site (the notes are English,
    // like this text). A relative link (the notes' links point into their folder) and any other
    // scheme, such as javascript:, stay their text; a picture stays its description.
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      if (!/^https?:\/\//i.test(href)) return label;
      return `<a class="s-external" href="${escapeHtml(href)}" rel="noopener">${label}<span class="s-sr-only"> (opens another site)</span></a>`;
    },
    image: ({ text }) => escapeHtml(text),
  },
});

/** One line as HTML: emphasis, code and web links stay; everything else becomes text. */
export function lineHtml(markdown: string): string {
  return marked.parseInline(markdown, { async: false });
}

/** "0.8.10" after "0.8.9": the parts compared as numbers. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (left[at] ?? 0) - (right[at] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export interface Change {
  /** The version, or null for main (not released yet). */
  version: string | null;
  /** The kit lines as HTML; empty for a version from before the section. */
  lines: string[];
  /** The note on GitHub: the repository path and the ref (the version's tag, or main). */
  source: string;
  ref: string;
}

/**
 * Versions without a tag of their own: 0.1.0 came before releases were tagged. Their notes are
 * linked on main; every other version links to its notes as they stood at its tag.
 */
const UNTAGGED = new Set(["0.1.0"]);

/** The ref a version's notes are linked at. */
export function refOf(version: string): string {
  return UNTAGGED.has(version) ? "main" : `v${version}`;
}

/**
 * Main first (the fragments' kit lines, in the order of their file names, only when there are
 * any), then every released version, newest first.
 */
export function changes(dir: string = RELEASES_DIR): Change[] {
  const unreleased = resolve(dir, "unreleased");
  const fragments = readdirSync(unreleased)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort();
  const pending = fragments.flatMap((name) =>
    kitLines(readFileSync(resolve(unreleased, name), "utf8")),
  );
  const versions = readdirSync(dir)
    .map((name) => /^v(\d+(?:\.\d+)*)\.md$/.exec(name)?.[1])
    .filter((version) => version !== undefined)
    .sort((a, b) => compareVersions(b, a));
  const list: Change[] = versions.map((version) => ({
    version,
    lines: kitLines(readFileSync(resolve(dir, `v${version}.md`), "utf8")).map(lineHtml),
    source: `docs/releases/v${version}.md`,
    ref: refOf(version),
  }));
  if (pending.length > 0) {
    list.unshift({
      version: null,
      lines: pending.map(lineHtml),
      source: "docs/releases/unreleased",
      ref: "main",
    });
  }
  return list;
}

/** The anchor of a version's section: "v0-8-7", or "unreleased" for main (the page's <main> is "#main"). */
export function changeAnchor(version: string | null): string {
  return version === null ? "unreleased" : `v${version.replaceAll(".", "-")}`;
}
