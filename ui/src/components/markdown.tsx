import type { ReactNode } from "react";
import { isSafeHref } from "../lib/safeHref";
import { useScrollStop } from "./useScrollStop";
import "./markdown.css";

/**
 * A small Markdown renderer that builds React elements and never HTML strings, so nothing a
 * panel's text contains can become markup or script: raw HTML shows as the text it is. It knows
 * headings, paragraphs, emphasis, inline code, code blocks, lists, quotes, rules, tables and
 * links. Links are kept only for web, mail and same-site addresses, and pictures are never loaded.
 * The text panel (panels/text), the kit's Prose and the guides use it.
 */

export function safeHref(href: string): string | null {
  const trimmed = href.trim();
  return isSafeHref(trimmed) ? trimmed : null;
}

type Variables = Readonly<Record<string, string>>;
const NONE: Variables = {};

/**
 * How links are shown: followed (`follow`); followed in a new tab, which learns nothing about the
 * page it came from (`new-tab`, for what people write to each other); or, for text nobody here
 * wrote (a model's answer), only those that stay on this server; one that leaves it is plain text
 * with its host (`external-as-text`), so a crafted link cannot carry data away with one click.
 */
export type LinkMode = "follow" | "new-tab" | "external-as-text";

/** What text that people write to each other has beside Markdown. */
export interface PeopleText {
  /**
   * The name of who is mentioned by `@[user:<id>]` or `@[team:<id>]`. It is shown as text only,
   * so a name can never add a link or markup.
   */
  mention: (kind: "user" | "team", id: string) => string;
  /** What a screen reader hears after a link's words ("opens in a new tab"). */
  newTab: string;
}

const MENTIONS = /@\[(user|team):([0-9a-f-]{36})\]/g;

/** Code as typed, its mentions as names: nobody can read an id. */
function codeText(text: string, people: PeopleText | undefined): string {
  return people === undefined
    ? text
    : text.replace(
        MENTIONS,
        (_, kind: "user" | "team", id: string) => `@${people.mention(kind, id)}`,
      );
}

/** What a screen reader calls a block of code and a table that scroll ("Code", "Table"). */
export interface BlockNames {
  code: string;
  table: string;
}

/** A block of code or a table that Tab reaches, by its name, while it is wider than the text. */
function ScrollBlock({
  as,
  name,
  children,
}: {
  as: "pre" | "div";
  name: string;
  children: ReactNode;
}) {
  const { ref, stop } = useScrollStop({ text: true, name: { label: name } });
  return as === "pre" ? (
    <pre ref={ref} {...stop}>
      {children}
    </pre>
  ) : (
    <div ref={ref} className="md-table" {...stop}>
      {children}
    </div>
  );
}

/** The place an address leads to when it leaves this server, else undefined. */
function externalHost(href: string): string | undefined {
  const origin = globalThis.location?.origin ?? "http://kalzit.invalid";
  try {
    const url = new URL(href, origin);
    if (url.protocol === "mailto:") {
      return url.pathname;
    }
    return url.origin === new URL(origin).origin ? undefined : url.host;
  } catch {
    return href;
  }
}

/** `$name`, `${name}` and `[[name]]` replaced by the variable's value; unknown names stay. */
export function interpolate(text: string, variables: Readonly<Record<string, string>>): string {
  return text.replace(
    /\$\{(\w+)\}|\[\[(\w+)\]\]|\$(\w+)/g,
    (
      match,
      braced: string | undefined,
      bracketed: string | undefined,
      plain: string | undefined,
    ) => {
      const name = braced ?? bracketed ?? plain ?? "";
      return Object.hasOwn(variables, name) ? (variables[name] as string) : match;
    },
  );
}

// Every part has an upper length, so a long run of "[", "*" or "`" without a closing mark costs
// a bounded scan per position instead of one to the end of the text: parsing stays linear. A
// backslash keeps a mark as text only before the marks themselves (`\*`, `\_`, `` \` ``, `\[`,
// `\]`), and two backslashes become one only in a run that ends at such a mark (`\\\*` is `\*`),
// so other backslashes stay as typed: `C:\Users\me\.ssh`, `\\server\share`, `\\\`, `\$name`.
// A run of backslashes is matched whole, of any length, and `backslashes` decides what it shows.
const INLINE =
  /(`{1,10})([\s\S]{0,2000}?)\1|\*\*([^*]{1,500})\*\*|__([^_]{1,500})__|\*([^*\s][^*]{0,499})\*|_([^_\s][^_]{0,499})_|\[([^\]]{1,500})\]\(((?:[^()\s]|\([^()\s]{0,200}\)){1,2000})\)|(\\+)|@\[(user|team):([0-9a-f-]{36})\]/;

/** The marks a backslash keeps as text inside a line. */
const INLINE_MARKS = new Set(["*", "_", "`", "[", "]"]);

/**
 * What a run of backslashes shows before `next`: before a mark every two become one and an odd
 * one left over escapes the mark (`taken` is then 1: the mark is shown as text); otherwise the
 * run as typed.
 */
function backslashes(run: string, next: string | undefined): { shown: string; taken: number } {
  if (next === undefined || !INLINE_MARKS.has(next)) {
    return { shown: run, taken: 0 };
  }
  const half = "\\".repeat(Math.floor(run.length / 2));
  return run.length % 2 === 1 ? { shown: `${half}${next}`, taken: 1 } : { shown: half, taken: 0 };
}

/** A run of backslashes and the mark after it, with every two backslashes made one. */
function halve(_: string, before: string, run: string, mark: string): string {
  return `${before}${"\\".repeat(Math.floor(run.length / 2))}${mark}`;
}

/**
 * A line of a paragraph with the escape of a mark that would start a block taken off: `\#`,
 * `\>`, `\-`, `\+` at its start and `\.` or `\)` after leading digits. In a run of backslashes
 * before such a mark two become one (`\\#` and `\\\#` both show `\#`).
 */
function lineStart(line: string): string {
  return line.replace(/^(\s*)(\\+)([#>+-])/, halve).replace(/^(\s*\d+)(\\+)([.)])/, halve);
}

/** Inline Markdown: code, strong, emphasis, links and escapes; the rest is text. */
export function inline(
  text: string,
  key = "i",
  variables: Variables = NONE,
  links: LinkMode = "follow",
  people?: PeopleText,
): ReactNode[] {
  const fill = (part: string) => interpolate(part, variables);
  const nodes: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest !== "") {
    const match = INLINE.exec(rest);
    if (match === null) {
      nodes.push(fill(rest));
      break;
    }
    if (match.index > 0) {
      nodes.push(fill(rest.slice(0, match.index)));
    }
    const id = `${key}-${n++}`;
    const [whole, , code, strong1, strong2, em1, em2, label, href, run, kind, who] = match;
    let taken = 0;
    if (run !== undefined) {
      const after = backslashes(run, rest[match.index + whole.length]);
      nodes.push(after.shown);
      taken = after.taken;
    } else if (kind !== undefined && who !== undefined) {
      if (people === undefined) {
        // No mention here: the "@" is text, and what follows is read on its own.
        nodes.push("@");
        taken = 1 - whole.length;
      } else {
        nodes.push(
          <bdi key={id} className="md-mention">
            @{people.mention(kind as "user" | "team", who)}
          </bdi>,
        );
      }
    } else if (code !== undefined) {
      // One space on each side pads a code that starts or ends with a backtick (CommonMark).
      const padded =
        code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "";
      nodes.push(<code key={id}>{codeText(fill(padded ? code.slice(1, -1) : code), people)}</code>);
    } else if (strong1 !== undefined || strong2 !== undefined) {
      nodes.push(
        <strong key={id}>{inline(strong1 ?? strong2 ?? "", id, variables, links, people)}</strong>,
      );
    } else if (em1 !== undefined || em2 !== undefined) {
      nodes.push(<em key={id}>{inline(em1 ?? em2 ?? "", id, variables, links, people)}</em>);
    } else if (label !== undefined && href !== undefined) {
      const safe = safeHref(href);
      const host = safe === null || links !== "external-as-text" ? undefined : externalHost(safe);
      nodes.push(
        host !== undefined ? (
          <span key={id}>
            {inline(label, id, variables, links, people)}
            <span className="md-link-text__host"> ({host})</span>
          </span>
        ) : safe === null ? (
          fill(label)
        ) : links === "new-tab" ? (
          <a key={id} href={safe} target="_blank" rel="noopener noreferrer">
            {inline(label, id, variables, links, people)}
            {people === undefined ? null : (
              <span className="visually-hidden"> ({people.newTab})</span>
            )}
          </a>
        ) : (
          <a key={id} href={safe} rel="noopener noreferrer">
            {inline(label, id, variables, links, people)}
          </a>
        ),
      );
    }
    rest = rest.slice(match.index + whole.length + taken);
  }
  return nodes;
}

/** A line across the text: three or more of one mark (`---`, `* * *`). */
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Block Markdown to React elements. Variables are filled in after parsing and only into text,
 * so a value can never add a link, emphasis or anything else.
 */
export function markdown(
  source: string,
  variables: Variables = NONE,
  /** How many levels headings move down; panel text sits below the panel's own title. */
  headingShift = 2,
  links: LinkMode = "follow",
  /** With names, code and tables that scroll are tab stops (Prose); else they are plain boxes. */
  names?: BlockNames,
  /** Text people write to each other: its mentions, and its line breaks stay. */
  people?: PeopleText,
): ReactNode[] {
  const text = (part: string, key?: string) => inline(part, key, variables, links, people);
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  const key = () => `b${k++}`;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim() === "") {
      i++;
      continue;
    }
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence !== null) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] as string).trim().startsWith(fence[1] as string)) {
        body.push(lines[i] as string);
        i++;
      }
      i++;
      const code = <code>{codeText(interpolate(body.join("\n"), variables), people)}</code>;
      blocks.push(
        names === undefined ? (
          <pre key={key()}>{code}</pre>
        ) : (
          <ScrollBlock key={key()} as="pre" name={names.code}>
            {code}
          </ScrollBlock>
        ),
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading !== null) {
      const level = Math.min(6, (heading[1] as string).length + headingShift);
      const Tag = `h${level}` as "h3";
      blocks.push(<Tag key={key()}>{text(heading[2] as string)}</Tag>);
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push(<hr key={key()} />);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] as string)) {
        quoted.push((lines[i] as string).replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote key={key()}>
          {markdown(quoted.join("\n"), variables, headingShift, links, names, people)}
        </blockquote>,
      );
      continue;
    }
    const bullet = /^\s*([-*+]|\d+[.)])\s+/;
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const entries: string[] = [];
      const first = Number.parseInt(line, 10);
      for (;;) {
        // One blank line between two points of a kind is still the same list.
        const gap = entries.length > 0 && lines[i]?.trim() === "" ? 1 : 0;
        const point = lines[i + gap] ?? "";
        const goesOn = gap === 0 || (/^\s*\d/.test(point) === ordered && !RULE.test(point));
        if (!bullet.test(point) || !goesOn) {
          break;
        }
        entries.push(point.replace(bullet, ""));
        i += gap + 1;
      }
      const children = entries.map((entry, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list entries keep their order
        <li key={n}>{text(entry, `l${n}`)}</li>
      ));
      blocks.push(
        ordered ? (
          <ol key={key()} start={first === 1 ? undefined : first}>
            {children}
          </ol>
        ) : (
          <ul key={key()}>{children}</ul>
        ),
      );
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1] as string)) {
      const head = cellsOf(line);
      const body: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] as string).includes("|")) {
        body.push(cellsOf(lines[i] as string));
        i++;
      }
      const table = (
        <table>
          <thead>
            <tr>
              {head.map((cell, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                <th key={n} scope="col">
                  {text(cell, `h${n}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
              <tr key={r}>
                {head.map((_, c) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                  <td key={c}>{text(row[c] ?? "", `c${r}-${c}`)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
      blocks.push(
        names === undefined ? (
          <div key={key()} className="md-table">
            {table}
          </div>
        ) : (
          <ScrollBlock key={key()} as="div" name={names.table}>
            {table}
          </ScrollBlock>
        ),
      );
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length &&
      (lines[i] as string).trim() !== "" &&
      !/^\s*(#{1,6}\s|```|~~~|>|[-*+]\s|\d+[.)]\s)/.test(lines[i] as string)
    ) {
      paragraph.push(lineStart((lines[i] as string).trim()));
      i++;
    }
    if (paragraph.length === 0) {
      // A line no block takes (such as a lone "|"): shown as text so nothing is lost.
      paragraph.push(lineStart(line.trim()));
      i++;
    }
    blocks.push(
      <p key={key()}>
        {people === undefined
          ? text(paragraph.join(" "))
          : paragraph.flatMap((part, n) => [
              // biome-ignore lint/suspicious/noArrayIndexKey: lines keep their order
              ...(n === 0 ? [] : [<br key={`br${n}`} />]),
              ...text(part, `p${n}`),
            ])}
      </p>,
    );
  }
  return blocks;
}
