import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { sizeObserver } from "../lib/quietResizeObserver";
import { buttonClass } from "./Button";
import { originAt, returnFocus } from "./focusReturn";
import { List } from "./List";
import { StartBlockHead } from "./startBlockHead";
import "./fitList.css";

/** Draws the router's `<Link>` with the class and the content given. */
export type LinkLook = (look: { className: string; children: ReactNode }) => ReactNode;

interface FitListProps {
  /** The list's accessible name, when no heading right before it names it. */
  label?: string | undefined;
  /** How many there are in all, where the rows given are only the first of them. */
  total?: number | undefined;
  /** Where the rest is: `link: (look) => <Link to="/dashboards" {...look} />`. */
  link?: LinkLook | undefined;
  /** Its words while every row fits ("All dashboards"); without them there is no link then. */
  linkLabel?: string | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  /** The `Row`s, the most important first; a quiet word at the end of one is its `detail`. */
  children: ReactNode;
}

/** What fits: how many rows of how many, and where the way to the rest stands. */
interface Fit {
  shown: number;
  all: number;
  rest: "foot" | "head" | "none";
}

/** From this many lines on, one of them can give way to the line below that names the rest. */
const LINES_WITH_FOOT = 3;

/**
 * As many rows as the height of its place holds, without a scrollbar; the rest is "3 more" below
 * them or, where a line for that would cost too much, "All 5" (without a link still "3 more") in
 * the title line of the `StartBlock` around it. Two rows stand side by side from 40rem, three from
 * 72rem. The first line always shows. Its place needs a height of its own; without one, every row
 * shows.
 *
 * Every row stays laid out and those that do not fit are only hidden (from the keyboard and from
 * screen readers too), so what is measured never depends on what the last measurement decided.
 */
export function FitList({ label, total, link, linkLabel, className, children }: FitListProps) {
  const { t } = useI18n();
  const head = useContext(StartBlockHead);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>({ shown: 0, all: 0, rest: "none" });
  const hasHead = head !== null;
  const named = link !== undefined && linkLabel !== undefined;
  // The latest measurement, for the observer, which is made once.
  const measure = useRef<() => void>(() => undefined);

  // After every render: the rows, their number or their content may be others. The state only
  // changes with the outcome, so this comes to rest.
  useLayoutEffect(() => {
    const run = () => {
      if (root.current === null || list.current === null || foot.current === null) {
        return;
      }
      const rows = Array.from(list.current.children) as HTMLElement[];
      markCut(list.current);
      const next = fitRows({
        room: root.current.clientHeight,
        foot: foot.current.offsetHeight,
        rows: rows.map((row) => ({ top: row.offsetTop, bottom: row.offsetTop + row.offsetHeight })),
        total,
        hasHead,
        named,
      });
      const focused = document.activeElement;
      const leaves = rows.slice(next.shown).some((row) => row.contains(focused));
      rows.forEach((row, index) => {
        row.toggleAttribute("data-unfit", index >= next.shown);
      });
      // A hidden row lets go of the focus, which would fall to the page: the block's title has it.
      if (leaves && focused instanceof HTMLElement) {
        const { around } = originAt(focused);
        focused.blur();
        returnFocus({ element: null, around }, { preventScroll: true });
      }
      setFit((last) =>
        last.shown === next.shown && last.all === next.all && last.rest === next.rest ? last : next,
      );
    };
    measure.current = run;
    run();
  });

  // A new size, and rows that change without this list being drawn again (a part of the caller's
  // with a state of its own), are measured in the next frame, never in the observer's own
  // callback: a change of size there is what the browser reports as a "ResizeObserver loop".
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || root.current === null || list.current === null) {
      return;
    }
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure.current());
    };
    const sizes = sizeObserver(later);
    sizes.observe(root.current);
    sizes.observe(list.current);
    // Not the attributes: this list sets some on the rows itself.
    const content = new MutationObserver(later);
    content.observe(list.current, { childList: true, characterData: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      content.disconnect();
    };
  }, []);

  const hidden = fit.all - fit.shown;
  const words =
    hidden === 0
      ? linkLabel
      : fit.rest === "head" && link !== undefined
        ? t("common.fitList.all", { count: fit.all })
        : t("common.fitList.more", { count: hidden });
  const rest =
    fit.rest === "none" || words === undefined ? null : link === undefined ? (
      <span className="fit-list__rest">{words}</span>
    ) : (
      link({ className: buttonClass({ variant: "ghost", size: "small" }), children: words })
    );
  return (
    <div ref={root} className={className === undefined ? "fit-list" : `fit-list ${className}`}>
      <div className="fit-list__window">
        <List ref={list} flush label={label} className="fit-list__rows">
          {children}
        </List>
      </div>
      <div ref={foot} className="fit-list__foot" data-shown={fit.rest === "foot" ? "" : undefined}>
        {fit.rest === "foot" ? rest : null}
      </div>
      {fit.rest === "head" && head !== null ? createPortal(rest, head) : null}
    </div>
  );
}

/** The parts of a row that are cut with an ellipsis (fitList.css). */
const CUT = ".list__title, .list__title > :is(a, button), .list__meta";

/** Gives a cut text its whole words as a tooltip, as `CutText` does, and takes it away again. */
function markCut(list: HTMLElement): void {
  for (const text of list.querySelectorAll<HTMLElement>(CUT)) {
    const own = text.hasAttribute("data-cut");
    if (text.scrollWidth > text.clientWidth + 1) {
      if (own || !text.hasAttribute("title")) {
        text.title = text.textContent ?? "";
        text.setAttribute("data-cut", "");
      }
    } else if (own) {
      text.removeAttribute("title");
      text.removeAttribute("data-cut");
    }
  }
}

/**
 * How many rows fit into `room` pixels, and where the way to the rest goes. Rows at one height are
 * one line. Without a size (not laid out yet, or a test) every row shows.
 */
export function fitRows({
  room,
  foot,
  rows,
  total,
  hasHead,
  named,
}: {
  room: number;
  foot: number;
  rows: readonly { top: number; bottom: number }[];
  /** How many there are, where `rows` are only the first of them. */
  total?: number | undefined;
  /** A title line can take the way to the rest. */
  hasHead: boolean;
  /** The link has words of its own for when every row fits. */
  named: boolean;
}): Fit {
  const all = Math.max(total ?? 0, rows.length);
  const end = rows.reduce((most, row) => Math.max(most, row.bottom), 0);
  if (room === 0 || end === 0) {
    return { shown: rows.length, all, rest: all > rows.length ? "foot" : "none" };
  }
  if (end <= room && all === rows.length) {
    const rest = !named ? "none" : end + foot <= room ? "foot" : hasHead ? "head" : "none";
    return { shown: rows.length, all, rest };
  }
  const lines = [...new Set(rows.map((row) => row.top))].sort((a, b) => a - b);
  const linesIn = (height: number) =>
    lines.filter((top) => rows.every((row) => row.top !== top || row.bottom <= height)).length;
  const upTo = (count: number) => {
    const last = lines[Math.max(count, 1) - 1] ?? 0;
    return rows.filter((row) => row.top <= last).length;
  };
  const above = linesIn(room - foot);
  return above >= LINES_WITH_FOOT || !hasHead
    ? { shown: upTo(above), all, rest: "foot" }
    : { shown: upTo(linesIn(room)), all, rest: "head" };
}
