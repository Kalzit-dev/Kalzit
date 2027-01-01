/**
 * The `## Name` sections of a component page's body, by name: the text over the props of each
 * further component of the file (LinkButton on the page Button).
 */
export function partsOf(body: string): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const section of body.split(/^## /m).slice(1)) {
    const [heading = "", ...rest] = section.split("\n");
    parts[heading.trim()] = rest.join("\n").trim();
  }
  return parts;
}
