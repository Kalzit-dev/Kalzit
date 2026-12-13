import { marked } from "marked";
import type { Locale } from "../i18n/routes";
import { GROUPS, slugOf } from "./groups";
import { partsOf } from "./parts";

/**
 * The text of a component page (board UiSite, frame 4): one Markdown file per language in
 * src/content/components, `<slug>.en.md` and `<slug>.de.md`. The front matter holds the lead and
 * the sections that have a fixed shape; the body has one `## Name` section per further component
 * of the file (LinkButton on the page Button), whose text stands over that component's props.
 *
 *   lead           one sentence under the name
 *   since          the version the component comes with, while it is not released (frame 12)
 *   example        the live example's address name; none for a page without one
 *   variants       the variants example's address name
 *   variantNotes   variants shown apart, such as one not released yet: name, since, text
 *   accessibility  rows: term and text (Markdown in a line)
 *   do / dont      pairs: text, and a live example's name or a line of code
 *   related        component files or other words, each with a short note
 */
export interface PageText {
  lead: string;
  since?: string;
  example?: string;
  variants?: string;
  variantNotes?: readonly { name: string; since?: string; text: string }[];
  accessibility?: readonly { term: string; text: string }[];
  rules?: readonly { do: Rule; dont: Rule }[];
  related?: readonly { file?: string; label?: string; note?: string }[];
  /** The text over each further component's props, by its name. */
  parts: Readonly<Record<string, string>>;
}

export interface Rule {
  text: string;
  example?: string;
  code?: string;
}

interface MarkdownModule {
  frontmatter: Record<string, unknown>;
  rawContent: () => string;
}

const CONTENT = import.meta.glob<MarkdownModule>("../content/components/*.md", { eager: true });

export function pageText(file: string, locale: Locale): PageText | null {
  const module = CONTENT[`../content/components/${slugOf(file)}.${locale}.md`];
  if (module === undefined) return null;
  const front = module.frontmatter as Omit<PageText, "parts">;
  return { ...front, parts: partsOf(module.rawContent()) };
}

/** The group a component file belongs to. */
export function groupOf(file: string) {
  return GROUPS.find((group) => group.files.includes(file));
}

/** Markdown inside a line (`code`, *emphasis*, links), as HTML. */
export function inline(text: string): string {
  return marked.parseInline(text, { async: false });
}
