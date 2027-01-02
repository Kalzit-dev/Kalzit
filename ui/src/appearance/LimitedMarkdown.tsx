import { Fragment, type ReactNode } from "react";

/**
 * Text an admin wrote for the sign-in page, with a few Markdown marks: paragraphs (a blank line),
 * line breaks, lists ("- " and "1. "), **strong**, *emphasis* and [links](https://...) to http,
 * https and mailto, with the two marks around a link or in its text; own text pages have headings ("# ") too. It is
 * built from React elements, never parsed as HTML, so nothing in the text can run or style the
 * page; anything else stays as it was typed.
 */

/** A part of a line that is already built: a link, or what stands between two marks. */
type Span = { start: number; end: number; node: ReactNode };

const LINK = /\[([^\]\n]{1,200})\]\(([^)\s]{1,2000})\)/g;
// Long enough for a link with its address between the marks.
const STRONG = /\*\*([^*\n]{1,2500})\*\*/g;
const EMPHASIS = /(?:^|(?<=[\s(]))\*([^*\n]{1,2500})\*/g;

/** The link target if it is safe to follow: http, https or mailto only. */
export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** The text with blanks in place of the spans, so no mark is found inside a link's address. */
function withoutSpans(text: string, spans: Span[]): string {
  let out = "";
  let at = 0;
  for (const span of spans) {
    out += text.slice(at, span.start) + " ".repeat(span.end - span.start);
    at = span.end;
  }
  return out + text.slice(at);
}

/** What is shown from `start` to `end`: the spans there and the text between them as typed. */
function shown(text: string, spans: Span[], start: number, end: number): ReactNode[] {
  const out: ReactNode[] = [];
  let at = start;
  for (const span of spans) {
    if (span.start < start || span.end > end) {
      continue;
    }
    if (span.start > at) {
      out.push(<Fragment key={`t${at}`}>{text.slice(at, span.start)}</Fragment>);
    }
    out.push(<Fragment key={`s${span.start}`}>{span.node}</Fragment>);
    at = span.end;
  }
  if (at < end) {
    out.push(<Fragment key={`t${at}`}>{text.slice(at, end)}</Fragment>);
  }
  return out;
}

/** Puts an element around everything between two marks, the spans in there included. */
function marked(text: string, spans: Span[], pattern: RegExp, Tag: "strong" | "em"): Span[] {
  const width = Tag === "strong" ? 2 : 1;
  const found = [...withoutSpans(text, spans).matchAll(pattern)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    return { start, end, node: <Tag>{shown(text, spans, start + width, end - width)}</Tag> };
  });
  const outside = spans.filter(
    (span) => !found.some((mark) => mark.start < span.start && span.end < mark.end),
  );
  return [...outside, ...found].sort((a, b) => a.start - b.start);
}

/** A line with its links and marks; marks may stand around a link and inside its text. */
function inline(text: string): ReactNode[] {
  let spans: Span[] = [...text.matchAll(LINK)].map((match) => {
    const href = safeHref(match[2] ?? "");
    return {
      start: match.index,
      end: match.index + match[0].length,
      node:
        href === null ? (
          match[0]
        ) : (
          <a href={href} rel="noopener noreferrer" target="_blank">
            {inline(match[1] ?? "")}
          </a>
        ),
    };
  });
  spans = marked(text, spans, STRONG, "strong");
  spans = marked(text, spans, EMPHASIS, "em");
  return shown(text, spans, 0, text.length);
}

type Block =
  | { kind: "paragraph"; lines: string[] }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "heading"; level: 2 | 3 | 4; text: string };

const BULLET = /^\s{0,3}[-*]\s+(.+)$/;
const NUMBER = /^\s{0,3}\d{1,3}[.)]\s+(.+)$/;
const HEADING = /^(#{1,3})\s+(.+)$/;

/** The blocks of a text; headings only where the page has room for them (own text pages). */
function blocksOf(text: string, headings: boolean): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = headings ? HEADING.exec(line) : null;
    const bullet = BULLET.exec(line);
    const item = bullet ?? NUMBER.exec(line);
    if (line.trim() === "") {
      open = null;
    } else if (heading !== null) {
      // The page's own heading is the first level.
      const level = ((heading[1] ?? "").length + 1) as 2 | 3 | 4;
      blocks.push({ kind: "heading", level, text: (heading[2] ?? "").trim() });
      open = null;
    } else if (item !== null) {
      const ordered = bullet === null;
      if (open?.kind !== "list" || open.ordered !== ordered) {
        open = { kind: "list", ordered, items: [] };
        blocks.push(open);
      }
      open.items.push((item[1] ?? "").trim());
    } else {
      if (open?.kind !== "paragraph") {
        open = { kind: "paragraph", lines: [] };
        blocks.push(open);
      }
      open.lines.push(line.trim());
    }
  }
  return blocks;
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "heading") {
    const Heading = `h${block.level}` as const;
    return <Heading>{inline(block.text)}</Heading>;
  }
  if (block.kind === "list") {
    const List = block.ordered ? "ol" : "ul";
    return (
      <List>
        {block.items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: items of a fixed text
          <li key={index}>{inline(item)}</li>
        ))}
      </List>
    );
  }
  return (
    <p>
      {block.lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
        <Fragment key={index}>
          {index === 0 ? null : <br />}
          {inline(line)}
        </Fragment>
      ))}
    </p>
  );
}

export function LimitedMarkdown({
  text,
  className,
  headings = false,
}: {
  text: string;
  className?: string;
  /** Lines starting with one to three "#" are headings (own text pages). */
  headings?: boolean;
}) {
  return (
    <div className={className}>
      {blocksOf(text, headings).map((block, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks of a fixed text
        <BlockView key={index} block={block} />
      ))}
    </div>
  );
}
