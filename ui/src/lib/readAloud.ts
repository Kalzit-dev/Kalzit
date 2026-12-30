/**
 * What of an answer is ready to be read out after the first `announced` characters: every
 * sentence finished since then (several, when they arrived together), or, once the answer is
 * whole, all the rest, also a last sentence without end punctuation. `upTo` is where the next
 * announcement starts. The screen reader hears the answer sentence by sentence, never per token.
 */
export function nextAnnouncement(
  text: string,
  announced: number,
  whole: boolean,
): { say: string; upTo: number } {
  if (whole) {
    return { say: text.slice(announced).trim(), upTo: text.length };
  }
  let end = announced;
  for (const match of text.slice(announced).matchAll(/[.!?:](?=\s)/g)) {
    end = announced + (match.index ?? 0) + 1;
  }
  return { say: text.slice(announced, end).trim(), upTo: end };
}

/** Fenced code, closed or still being written. */
const FENCE = /(```|~~~)[\s\S]*?(?:\1|$)/g;

/**
 * Markdown with its fenced code blanked out, every other character at its place: a query is not
 * read out, and its dots end no sentence. What was blank stays blank while the text grows.
 */
export function withoutCode(markdown: string): string {
  return markdown.replace(FENCE, (code) => code.replace(/\S/g, " "));
}

/** A piece of Markdown as it is read out: the words without the marks, a link by its text. */
export function spoken(markdown: string): string {
  return markdown
    .replace(/[ \t]+/g, " ")
    .replace(/(?: ?\n)+/g, "\n")
    .replace(/!?\[([^\]]{1,500})\]\([^()\s]{1,2000}\)/g, "$1")
    .replace(/^ ?(?:#{1,6}|>|[-*+]|\d+[.)]) /gm, "")
    .replace(/^[ |:-]+$/gm, " ")
    .replace(/[*`|]+|__/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ (?=[.,;:!?])/g, "")
    .trim();
}
