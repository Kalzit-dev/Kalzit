import type { MouseEvent, ReactNode } from "react";
import "./legendKey.css";

export interface LegendKeyProps {
  /** The mark of what is drawn: its shape and data color. Decoration: the name says the same. */
  swatch: ReactNode;
  /** How many there are, quieter after the name. */
  count?: ReactNode;
  /**
   * Whether what the entry stands for is drawn (`aria-pressed`); a hidden one is muted and struck
   * through. Leave it out where a click does something else, such as selecting the hits.
   */
  shown?: boolean | undefined;
  /** What a click does ("Hide Person"), or for an entry that only explains, its full words. */
  title?: string | undefined;
  /** Says more than there is room for; only read out, after name and count. */
  hiddenText?: string | undefined;
  /** With the event, for a legend that shows one entry alone on Ctrl or Cmd and click. */
  onClick?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  /** The name. */
  children: ReactNode;
}

/**
 * One entry of a legend that stands apart from its chart (the labels of a graph, the levels of a
 * log volume): mark, name and count. With `onClick` it is a button, else plain text in the same
 * place. The legend of a chart's series has its own entries (panels/fieldConfig/Legend).
 */
export function LegendKey({
  swatch,
  count,
  shown,
  title,
  hiddenText,
  onClick,
  children,
}: LegendKeyProps) {
  // The spaces are for the name as it is read out; between flex items they are not drawn.
  const inner = (
    <>
      <span className="legend-key__swatch" aria-hidden="true">
        {swatch}
      </span>
      <span className="legend-key__name">{children}</span>
      {count === undefined || count === null ? null : (
        <>
          {" "}
          <span className="legend-key__count">{count}</span>
        </>
      )}
      {hiddenText === undefined ? null : (
        <>
          {" "}
          <span className="visually-hidden">{hiddenText}</span>
        </>
      )}
    </>
  );
  if (onClick === undefined) {
    return (
      <span className="legend-key" title={title}>
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="legend-key legend-key--button"
      aria-pressed={shown}
      title={title}
      onClick={onClick}
    >
      {inner}
    </button>
  );
}
