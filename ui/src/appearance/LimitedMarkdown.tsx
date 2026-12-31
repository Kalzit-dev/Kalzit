import { Fragment, type ReactNode } from "react";

/**
 * Text an admin wrote for the sign-in page, with a few Markdown marks: paragraphs (a blank line),
 * line breaks, lists ("- " and "1. "), **strong**, *emphasis* and [links](https://...) to http,
 * https and mailto; own text pages have headings ("# ") too. It is
 * built from React elements, never parsed as HTML, so nothing in the text can run or style the
 * page; anything else stays as it was typed.
 */

type Token = { kind: "text"; text: string } | { kind: "node"; node: ReactNode };

const LINK = /\[([^\]\n]{1,200})\]\(([^)\s]{1,2000})\)/;
const STRONG = /\*\*([^*\n]{1,500})\*\*/;
const EMPHASIS = /(?:^|(?<=[\s(]))\*([^*\n]{1,500})\*/;

/** The link target if it is safe to follow: http, https or mailto only. */
export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function splitBy(
  tokens: Token[],
  pattern: RegExp,
  prefix: string,
  make: (match: RegExpExecArray, key: string) => ReactNode,
): Token[] {
  const out: Token[] = [];
  let counter = 0;
  for (const token of tokens) {
    if (token.kind === "node") {
      out.push(token);
      continue;
    }
    let rest = token.text;
    for (let match = pattern.exec(rest); match !== null; match = pattern.exec(rest)) {
      if (match.index > 0) {
        out.push({ kind: "text", text: rest.slice(0, match.index) });
      }
      out.push({ kind: "node", node: make(match, `${prefix}${counter++}`) });
      rest = rest.slice(match.index + match[0].length);
    }
    if (rest !== "") {
      out.push({ kind: "text", text: rest });
    }
  }
  return out;
}

function inline(text: string): ReactNode[] {
  let tokens: Token[] = [{ kind: "text", text }];
  tokens = splitBy(tokens, LINK, "l", (match, key) => {
    const href = safeHref(match[2] ?? "");
    return href === null ? (
      match[0]
    ) : (
      <a key={key} href={href} rel="noopener noreferrer" target="_blank">
        {match[1]}
      </a>
    );
  });
  tokens = splitBy(tokens, STRONG, "s", (match, key) => <strong key={key}>{match[1]}</strong>);
  tokens = splitBy(tokens, EMPHASIS, "e", (match, key) => <em key={key}>{match[1]}</em>);
  return tokens.map((token, index) =>
    token.kind === "text" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one line never reorder
      <Fragment key={index}>{token.text}</Fragment>
    ) : (
      token.node
    ),
  );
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
