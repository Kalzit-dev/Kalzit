import {
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  useId,
} from "react";
import { Icon } from "./Icon";
import "./disclosure.css";

export interface DisclosureProps {
  /** The line that opens and closes it ("Erweiterte Optionen"). */
  summary: ReactNode;
  /** Open when it first shows. */
  defaultOpen?: boolean;
  /** Called with the new state when it opens or closes. */
  onToggle?: ((open: boolean) => void) | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}

/**
 * Content that opens on demand (board KitCss087, frame 8: "Erweiterte Optionen"): the
 * browser's own `<details>`, so the keyboard (Enter, Space) and screen readers (expanded,
 * collapsed) work as everywhere, with a quiet chevron that turns when open instead of the
 * browser's filled triangle. The content stays in the page and is found by the browser's search.
 * The summary has no class: the page's rule for text disclosures (`summary:not([class])` in
 * styles/components.css) draws it, so it looks like every other disclosure in the app.
 */
export function Disclosure({
  summary,
  defaultOpen = false,
  onToggle,
  className,
  children,
}: DisclosureProps) {
  return (
    <details
      className={className === undefined ? "disclosure-block" : `disclosure-block ${className}`}
      open={defaultOpen || undefined}
      onToggle={
        onToggle === undefined
          ? undefined
          : (event: SyntheticEvent<HTMLDetailsElement>) => onToggle(event.currentTarget.open)
      }
    >
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

export interface DisclosureSectionProps
  extends Omit<HTMLAttributes<HTMLElement>, "title" | "className" | "children" | "onToggle"> {
  title: ReactNode;
  /** The heading level of the title within the page. */
  titleAs?: "h2" | "h3" | "h4";
  /**
   * At the end of the title line while it is closed: what is set inside, as `Tag`s. It is read
   * with the title, so no controls go here.
   */
  summary?: ReactNode;
  /** After the summary, open or closed: a state such as "locked"; no controls either. */
  titleEnd?: ReactNode;
  /**
   * `small` for the groups of a narrow pane (a panel's options, the inspector): a smaller title
   * that starts at the pane's edge, one line whose summary is cut (a `truncate` span with its
   * `title`), and a hairline between the groups.
   */
  size?: "medium" | "small";
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}

/**
 * A part of a long form or page under a heading that opens and closes it. The caller holds the
 * state, so an error in a closed section can open it. Closed content stays mounted (hidden), so
 * what was typed is kept. A line of text that unfolds something small is a `Disclosure`.
 */
export function DisclosureSection({
  title,
  titleAs: Title = "h3",
  summary,
  titleEnd,
  size = "medium",
  open,
  onToggle,
  className,
  children,
  ...rest
}: DisclosureSectionProps) {
  const id = useId();
  const classes = [
    "disclosure-section",
    size === "small" ? "disclosure-section--small" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const bare = open || summary === undefined || summary === null || summary === false;
  return (
    <section {...rest} className={classes} aria-labelledby={`${id}-title`}>
      <Title className="disclosure-section__heading">
        <button
          type="button"
          className="disclosure-section__toggle"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => onToggle(!open)}
        >
          <Icon name="chevron" className="disclosure-section__chevron" />
          <span id={`${id}-title`} className="disclosure-section__title">
            {title}
          </span>
          {/* Spaces keep the parts apart in the button's name; the flex layout drops them. */}
          {bare ? null : " "}
          {bare ? null : <span className="disclosure-section__summary">{summary}</span>}
          {titleEnd === undefined ? null : " "}
          {titleEnd}
        </button>
      </Title>
      <div id={`${id}-body`} className="disclosure-section__body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

export interface DisclosureButtonProps {
  /** Names the part; cut on one line, whole in its title. */
  title: string;
  /** How many are inside, quieter after the title: the number alone or with its word. */
  count?: number | string | undefined;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** The id of what it opens, where that stays in the page while closed. */
  controls?: string | undefined;
  /** The line's context menu is open: it keeps the hover tint. */
  menuOpen?: boolean | undefined;
  /** To bring the focus back to it, after its menu. */
  ref?: Ref<HTMLButtonElement> | undefined;
}

/**
 * The line that opens and closes a part of a page that is laid out elsewhere: a dashboard's row,
 * whose panels stand in the grid under it and whose actions stand beside it. With its content in
 * one block it is a `DisclosureSection`.
 */
export function DisclosureButton({
  title,
  count,
  open,
  onToggle,
  controls,
  menuOpen = false,
  ref,
}: DisclosureButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={menuOpen ? "disclosure-button disclosure-button--menu" : "disclosure-button"}
      aria-expanded={open}
      aria-controls={controls}
      onClick={() => onToggle(!open)}
    >
      <Icon name="chevron" className="disclosure-button__chevron" />
      <span className="disclosure-button__title" title={title}>
        {title}
      </span>
      {count === undefined ? null : " "}
      {count === undefined ? null : <span className="disclosure-button__count">{count}</span>}
    </button>
  );
}
