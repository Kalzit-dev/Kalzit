import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import type { Locale } from "../i18n/routes";
import { COMPONENTS_DIR } from "./kit";

/**
 * The kit's guide, ui/src/components/README.md, stays the source of the rules and of the tables
 * "Which component" (board UiSite, frame 3). The site embeds its sections and never copies them
 * by hand. The German version is a translation in this project (src/content/guide/README.de.md);
 * its first line names the SHA-256 of the English text it was made from, and tests/guide.test.ts
 * fails when the English source changed after it.
 */
export const GUIDE_EN = resolve(COMPONENTS_DIR, "README.md");
export const GUIDE_DE = resolve(process.cwd(), "src/content/guide/README.de.md");

const SOURCE_LINE = /^<!-- source: sha256:([0-9a-f]{64}) -->\r?\n/;

/** The SHA-256 of a text with its line ends made plain, so a checkout on Windows counts the same. */
export function digest(text: string): string {
  return createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
}

/** The English guide and its digest; the German translation and the digest it was made from. */
export function guideSources(): {
  en: string;
  enDigest: string;
  de: string;
  deSource: string | null;
} {
  const en = readFileSync(GUIDE_EN, "utf8");
  const deFile = readFileSync(GUIDE_DE, "utf8");
  const match = SOURCE_LINE.exec(deFile);
  return {
    en,
    enDigest: digest(en),
    de: deFile.replace(SOURCE_LINE, ""),
    deSource: match?.[1] ?? null,
  };
}

/** A section of the guide: its heading, an id for its anchor, and its body as HTML. */
export interface GuideSection {
  id: string;
  title: string;
  html: string;
}

function anchor(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const marked = new Marked({ gfm: true });

/** Renders Markdown of the guide or of a page to HTML; wide tables scroll inside the column. */
export function renderMarkdown(markdown: string): string {
  return marked
    .parse(markdown, { async: false })
    .replace(/<table>/g, '<div class="s-table-wrap" tabindex="0"><table>')
    .replace(/<\/table>/g, "</table></div>");
}

/** The guide's `##` sections in a language, in their order. */
export function guideSections(locale: Locale): GuideSection[] {
  const sources = guideSources();
  const text = locale === "en" ? sources.en : sources.de;
  const parts = text.split(/^## /m).slice(1);
  return parts.map((part) => {
    const newline = part.indexOf("\n");
    const title = part.slice(0, newline).trim();
    const body = part.slice(newline + 1);
    return { id: anchor(title), title, html: renderMarkdown(body) };
  });
}
