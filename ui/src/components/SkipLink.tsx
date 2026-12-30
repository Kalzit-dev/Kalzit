import type { ReactNode, RefObject } from "react";
import "./skipLink.css";

/**
 * "Skip to content": the first stop of the keyboard on a page, out of sight until it has the
 * focus. It moves the focus to `target` (an element with `tabIndex={-1}`, the page's `main`). One
 * per layout. A button rather than a link to "#...": a hash link would add an entry to the
 * router's history, and the fragment of the mailed links carries their token.
 */
export function SkipLink({
  target,
  children,
}: {
  /** What takes the focus: the page's `main`, with `tabIndex={-1}`. */
  target: RefObject<HTMLElement | null>;
  /** The words of the link ("Skip to content"). */
  children: ReactNode;
}) {
  return (
    <button type="button" className="skip-link" onClick={() => target.current?.focus()}>
      {children}
    </button>
  );
}
