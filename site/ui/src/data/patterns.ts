import { marked } from "marked";
import type { Locale, PatternId } from "../i18n/routes";

/**
 * The text of a pattern page (board UiSite, frame 8): one Markdown file per language in
 * src/content/patterns, `<id>.en.md` and `<id>.de.md`. A pattern is a rule with examples made
 * of real components; the front matter holds:
 *
 *   lead        one sentence under the title
 *   rule        the rule in full, as the board's table has it
 *   components  the kit files the examples use, each linked to its page
 *   sections    id, title, text, and optionally a live example's name and the code it shows
 *   table       an optional table: id, title, head and rows
 */
export interface PatternText {
  lead: string;
  rule: string;
  components: readonly string[];
  sections: readonly PatternSection[];
  table?: {
    id: string;
    title: string;
    head: readonly string[];
    rows: readonly (readonly string[])[];
  };
}

export interface PatternSection {
  id: string;
  title: string;
  text: string;
  example?: string;
  code?: string;
}

interface MarkdownModule {
  frontmatter: Record<string, unknown>;
}

const CONTENT = import.meta.glob<MarkdownModule>("../content/patterns/*.md", { eager: true });

export function patternText(id: PatternId, locale: Locale): PatternText {
  const module = CONTENT[`../content/patterns/${id}.${locale}.md`];
  if (module === undefined) throw new Error(`Missing ${locale} page: patterns/${id}`);
  return module.frontmatter as unknown as PatternText;
}

/** The files in src/content/patterns, as `<id>.<locale>`, for the coverage test. */
export function patternFiles(): string[] {
  return Object.keys(CONTENT).map((path) => path.replace(/^.*\/(.+)\.md$/, "$1"));
}

/** Markdown inside a line (`code`, *emphasis*), as HTML. */
export function inline(text: string): string {
  return marked.parseInline(text, { async: false });
}
