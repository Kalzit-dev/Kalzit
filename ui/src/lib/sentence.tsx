import { Fragment, type ReactNode } from "react";

/**
 * A sentence of a catalog with some of its parts set apart (board Redesign089: the report and the
 * rule as a sentence, frames 4, 11 and 12). The catalog holds the whole sentence with
 * placeholders, `{when} geht {what} als {format} an {recipients}`, so each language keeps its own
 * word order; `fill` puts the parts in, the ones in `strong` in bold, the rest as plain text.
 *
 * `template` is the catalog's text with its placeholders still in it: `t(key)` without the
 * sentence's values (a placeholder without a value stays as it is).
 */
export function fill(
  template: string,
  values: Readonly<Record<string, string>>,
  strong: readonly string[] = [],
): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of template.matchAll(/\{(\w+)\}/g)) {
    const name = match[1] ?? "";
    const value = values[name];
    if (value === undefined) continue;
    const at = match.index;
    if (at > last) out.push(template.slice(last, at));
    out.push(
      strong.includes(name) ? (
        <strong key={`${name}-${at}`}>{value}</strong>
      ) : (
        <Fragment key={`${name}-${at}`}>{value}</Fragment>
      ),
    );
    last = at + match[0].length;
  }
  if (last < template.length) out.push(template.slice(last));
  return out;
}

/** The same sentence as plain text, for a title, a label or a test. */
export function fillText(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => values[name] ?? placeholder);
}
