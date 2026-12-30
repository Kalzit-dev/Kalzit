/**
 * A comment from the kit's source as HTML: its text escaped, words in backticks as code. Nothing
 * else of Markdown is read; the comments are plain sentences.
 */
export function codeSpans(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}
