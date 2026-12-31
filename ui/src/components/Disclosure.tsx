import {
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "./Icon";
import "./disclosure.css";

export interface DisclosureProps {
  /** The line that opens and closes it ("Erweiterte Optionen"). */
  summary: ReactNode;
  /**
   * `block` (default) is an option of a form that unfolds; `line` a quiet line of running text
   * under something, whose facts stand behind the sentence ("So wurde das beantwortet · 4 Schritte").
   */
  variant?: "block" | "line";
  /** Only `line`: facts after the summary, part of the button's name; no controls go here. */
  meta?: ReactNode;
  /** Only `line`: a fact to look at, last and in the warning tone ("gekürzt"); always in words. */
  warning?: ReactNode;
  /** Only `line`: `running` shows a turning mark in place of the chevron. */
  status?: "running" | "done";
  /** Only `line`: held by the caller, who follows `onToggle`; without it the line holds it. */
  open?: boolean | undefined;
  /** Open when it first shows. */
  defaultOpen?: boolean;
  /** Called with the new state when it opens or closes. */
  onToggle?: ((open: boolean) => void) | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** What unfolds; it stays in the page while closed, so the browser's search finds it. */
  children: ReactNode;
}

/**
 * Content that opens on demand (board KitCss087, frame 8: "Erweiterte Optionen"): the
 * browser's own `<details>`, so the keyboard (Enter, Space) and screen readers (expanded,
 * collapsed) work as everywhere, with a quiet chevron that turns when open instead of the
 * browser's filled triangle. The content stays in the page and is found by the browser's search.
 * The summary has no class: the page's rule for text disclosures (`summary:not([class])` in
 * styles/components.css) draws it, so it looks like every other disclosure in the app.
 *
 * `variant="line"` is a line of text without a heading (board Ask091, K4): a button whose name is
 * the whole sentence with its facts. A part of a form under a heading is a `DisclosureSection`.
 */
export function Disclosure({
  variant = "block",
  meta,
  warning,
  status,
  open,
  ...props
}: DisclosureProps) {
  return variant === "line" ? (
    <Line meta={meta} warning={warning} status={status} open={open} {...props} />
  ) : (
    <Block {...props} />
  );
}

type BlockProps = Omit<DisclosureProps, "variant" | "meta" | "warning" | "status" | "open">;

function Block({ summary, defaultOpen = false, onToggle, className, children }: BlockProps) {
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

interface LineProps extends BlockProps {
  meta: ReactNode;
  warning: ReactNode;
  status: "running" | "done" | undefined;
  open: boolean | undefined;
}

const given = (part: ReactNode) => part !== undefined && part !== null && part !== false;

/** The words after a sentence, each behind a dot that is only drawn. */
function Fact({ className, children }: { className: string; children: ReactNode }) {
  return (
    <>
      {/* A space keeps the parts apart in the button's name. */}{" "}
      <span className={className}>
        <span aria-hidden="true">· </span>
        {children}
      </span>
    </>
  );
}

function Line({
  summary,
  meta,
  warning,
  status,
  open: held,
  defaultOpen = false,
  onToggle,
  className,
  children,
}: LineProps) {
  const id = useId();
  const [own, setOwn] = useState(defaultOpen);
  const open = held ?? own;
  const bodyRef = useRef<HTMLDivElement>(null);

  function toggle(next: boolean) {
    setOwn(next);
    onToggle?.(next);
  }

  // Closed content stays in the page and is found by the browser's search, which opens it
  // (`beforematch`). React knows `hidden` only as on or off, so the value is set here.
  useLayoutEffect(() => {
    if (open) {
      bodyRef.current?.removeAttribute("hidden");
    } else {
      bodyRef.current?.setAttribute("hidden", "until-found");
    }
  }, [open]);
  const onFound = useEffectEvent(() => toggle(true));
  useEffect(() => {
    const body = bodyRef.current;
    const found = () => onFound();
    body?.addEventListener("beforematch", found);
    return () => body?.removeEventListener("beforematch", found);
  }, []);

  return (
    <div className={className === undefined ? "disclosure-line" : `disclosure-line ${className}`}>
      <button
        type="button"
        className="disclosure-line__toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => toggle(!open)}
      >
        <span className="disclosure-line__mark">
          {status === "running" ? (
            <Icon name="refresh" className="icon--busy" />
          ) : (
            <Icon name="chevron" className="disclosure-line__chevron" />
          )}
        </span>
        <span className="disclosure-line__text">
          <span className="disclosure-line__summary">{summary}</span>
          {given(meta) ? <Fact className="disclosure-line__meta">{meta}</Fact> : null}
          {given(warning) ? <Fact className="disclosure-line__warning">{warning}</Fact> : null}
        </span>
      </button>
      <div ref={bodyRef} id={id} className="disclosure-line__body">
        {children}
      </div>
    </div>
  );
}

/**
 * The button both headings share: it says whether its part shows, and `chevron` before the words
 * turns with it. The look comes with `className` (disclosure.css).
 */
function HeadButton({
  className,
  open,
  onToggle,
  controls,
  chevron = true,
  ref,
  children,
}: {
  className: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  controls: string | undefined;
  chevron?: boolean;
  ref?: Ref<HTMLButtonElement> | undefined;
  children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={className}
      aria-expanded={open}
      aria-controls={controls}
      onClick={() => onToggle(!open)}
    >
      {chevron ? <Icon name="chevron" className="disclosure-button__chevron" /> : null}
      {children}
    </button>
  );
}

export interface DisclosureSectionProps
  extends Omit<HTMLAttributes<HTMLElement>, "title" | "className" | "children" | "onToggle"> {
  /** The part's name, in its heading. */
  title: ReactNode;
  /** The heading level of the title within the page. */
  titleAs?: "h2" | "h3" | "h4";
  /**
   * At the end of the title line while it is closed: what is set inside, as `Tag`s. It is read
   * with the title, so no controls go here.
   */
  summary?: ReactNode;
  /** Keeps the summary while it is open too: facts that say more than the fields under it. */
  summaryStays?: boolean;
  /** After the summary, open or closed: a state such as "locked"; no controls either. */
  titleEnd?: ReactNode;
  /**
   * `small` for the groups of a narrow pane (a panel's options, the inspector): a smaller title
   * that starts at the pane's edge, one line whose summary is cut (a `truncate` span with its
   * `title`), and a hairline between the groups. `dense` is `small` with the least room around
   * its rows, for a sheet that shows many groups at once.
   */
  size?: "medium" | "small" | "dense";
  /** Whether its content shows; the caller holds it. */
  open: boolean;
  /** Called with the new state when its heading is pressed. */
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
  summaryStays = false,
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
    size === "medium" ? null : "disclosure-section--small",
    size === "dense" ? "disclosure-section--dense" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const bare =
    (open && !summaryStays) || summary === undefined || summary === null || summary === false;
  return (
    <section {...rest} className={classes} aria-labelledby={`${id}-title`}>
      <Title className="disclosure-section__heading">
        <HeadButton
          className="disclosure-section__toggle"
          open={open}
          onToggle={onToggle}
          controls={`${id}-body`}
        >
          <span id={`${id}-title`} className="disclosure-section__title">
            {title}
          </span>
          {/* Spaces keep the parts apart in the button's name; the flex layout drops them. */}
          {bare ? null : " "}
          {bare ? null : <span className="disclosure-section__summary">{summary}</span>}
          {titleEnd === undefined ? null : " "}
          {titleEnd}
        </HeadButton>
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
  /** Whether the part it opens shows; the caller holds it. */
  open: boolean;
  /** Called with the new state when it is pressed. */
  onToggle: (open: boolean) => void;
  /** The id of what it opens, where that stays in the page while closed. */
  controls?: string | undefined;
  /** The line's context menu is open: it keeps the hover tint. */
  menuOpen?: boolean | undefined;
  /**
   * `row` (default): the chevron before the title, as a row of a dashboard. `bar`: a framed line
   * over a part that folds on a narrow window, the chevron at its end, which does not turn.
   */
  look?: "row" | "bar" | undefined;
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
  look = "row",
  ref,
}: DisclosureButtonProps) {
  const bar = look === "bar";
  const base = bar ? "disclosure-button disclosure-button--bar" : "disclosure-button";
  return (
    <HeadButton
      ref={ref}
      className={menuOpen ? `${base} disclosure-button--menu` : base}
      open={open}
      onToggle={onToggle}
      controls={controls}
      chevron={!bar}
    >
      <span className="disclosure-button__title" title={bar ? undefined : title}>
        {title}
      </span>
      {count === undefined ? null : " "}
      {count === undefined ? null : <span className="disclosure-button__count">{count}</span>}
      {bar ? <Icon name="chevronDown" className="disclosure-button__end" /> : null}
    </HeadButton>
  );
}
