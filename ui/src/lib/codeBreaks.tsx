import { Fragment, type ReactNode } from "react";

/**
 * The longest piece that is kept whole. A longer one (a hash, a long host name) may still break
 * where the browser finds room, so it never runs past a phone's screen.
 */
export const WHOLE_MAX = 32;

/**
 * Code, a path or a header value in running text, broken only where a reader expects it: after
 * a `/` or `\` (not inside `//`), after a comma and at spaces. The pieces between stay whole
 * (`no-break`), so `setup-token.txt` never ends a line with `setup-` and
 * `/usr/lib/systemd/system/kalzit.service` breaks after a slash, not inside `kalzit`. A `<wbr>`
 * marks each break after a separator.
 */
export function codeParts(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const piece of text.split(/(?<=[/\\,])(?![/\\])|(?=\s)|(?<=\s)/)) {
    if (piece === "") continue;
    // The piece's place in the text: unique and stable, a key that is not a list index.
    const key = `at-${at}`;
    at += piece.length;
    if (/^\s+$/.test(piece) || piece.length > WHOLE_MAX) {
      out.push(<Fragment key={key}>{piece}</Fragment>);
      continue;
    }
    out.push(
      <Fragment key={key}>
        <span className="no-break">{piece}</span>
        {/[/\\,]$/.test(piece) ? <wbr /> : null}
      </Fragment>,
    );
  }
  return out;
}
