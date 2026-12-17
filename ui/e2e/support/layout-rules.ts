/**
 * Layout relation rules: how the elements of a kit component stand to each other, which the
 * checks of one box at a time (overflow, overlap with anything) cannot see. The kit components
 * mark themselves with `data-layout` (and their parts with `data-layout-part`); the page is
 * measured once (`measureLayout`, runs in the page) and the rules judge the measurements here, so
 * they are plain functions that unit tests can feed with boxes (layout-rules.test.ts).
 *
 * The marks:
 * - `data-layout="header"`: a title with actions beside it (Page, the admin Section, the settings
 *   section). Parts: `data-layout-part="title"` (the heading block, its first h1/h2 is the title
 *   line) and `data-layout-part="actions"`.
 * - `data-layout="row"`: controls side by side (page and section actions, dialog footers, a list
 *   row's actions).
 * - `data-layout="one-line"`: a control whose label stays on one line inside it (Button).
 * - `data-layout="popup"`: something drawn over the page (Menu, the Select popup, Dialog).
 * - `data-layout="sheet"`: a side sheet beside or over the page's content (the dashboard
 *   inspector, docked as a column beside the panels in edit mode). Docked, it overlaps nothing
 *   and the rule has nothing to judge; wherever it does overlap the content (a sticky bar
 *   reaching under it), every sticky part it overlaps lies under it.
 * - `data-layout="panel"`: a dashboard panel. It lies whole inside the window and inside every
 *   box that clips it, sideways: nothing of it is cut off at the left or right.
 * - `data-layout="pane"`: a pane inside a panel below the panel's own toolbar (the graph's style
 *   and details sheets). The toolbar is the nearest `data-layout-part="toolbar"` around it; the
 *   pane's top edge is neither under that toolbar nor clipped by a box around it.
 *
 * How to add a rule: measure what it needs in `measureLayout`, judge it in `judge`, give the
 * rule a name in RULES and a unit test with boxes that break it and boxes that keep it.
 */

export const RULES = [
  "header-actions-wrapped",
  "row-unequal-height",
  "row-overlap",
  "one-line-wraps",
  "text-overflow",
  "popup-outside-viewport",
  "popup-away-from-trigger",
  "sheet-under-sticky",
  "panel-cut-off",
  "pane-top-hidden",
  // Judged in frame-rules.ts, by focus-rings.spec.ts and frames.spec.ts with lists of their own.
  "ring-clipped",
  "box-outside-frame",
  // Judged in glitch-rules.ts, by glitch-rules.spec.ts with a list of its own.
  "scroll-in-scroll",
  "ring-partial",
  "double-frame",
  "overlap",
  "text-clipped",
  "outside-frame",
  "pane-too-tall",
  "edge-misaligned",
  "stray-close",
  "controls-wrap",
] as const;
export type Rule = (typeof RULES)[number];

/**
 * The widths the rules run at: a phone, a tablet, a small window (where settings rows wrap), a
 * laptop, 1500 (a laptop at 125 %, the owner's own width) and a large monitor.
 */
export const WIDTHS = [360, 768, 900, 1280, 1500, 2560] as const;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The share of the header row that compact actions take at most: with the title's basis of
 * `--size-header-heading` (min(20rem, 60%), tokens.css) they always fit beside it, so finding
 * them under the title is a layout bug, not a narrow screen.
 */
export const COMPACT_ACTIONS_SHARE = 0.4;
/** Boxes that touch within this many CSS pixels count as touching (subpixel layout). */
export const TOLERANCE_PX = 1;
/** The largest gap between a popup and the control that opened it. */
export const POPUP_TRIGGER_GAP_PX = 24;

export interface MeasuredHeader {
  kind: "header";
  element: string;
  /** The row's content box. */
  row: Box;
  /** The row's column gap, in pixels. */
  gap: number;
  /** The first heading line of the title part. */
  heading: Box | null;
  actions: Box | null;
}

export interface MeasuredRow {
  kind: "row";
  element: string;
  items: {
    element: string;
    box: Box /** The kit button's size, null for other items. */;
    button: string | null;
  }[];
}

export interface MeasuredOneLine {
  kind: "one-line";
  element: string;
  /** The content box (inside padding and border). */
  content: Box;
  /** The union of the text's line boxes; null without text. */
  text: Box | null;
  /** Distinct lines the text stands on. */
  lines: number;
  /** Cut with an ellipsis and whole in its title: a cut that is accounted for. */
  cutWithTitle: boolean;
}

export interface MeasuredPopup {
  kind: "popup";
  element: string;
  box: Box;
  viewport: { width: number; height: number };
  trigger: Box | null;
}

export interface MeasuredSheet {
  kind: "sheet";
  element: string;
  box: Box;
  /**
   * The sticky elements outside the sheet that it overlaps, and whether the sheet is what is on
   * top at the middle of the overlap (the browser's own hit test, which follows the stacking).
   */
  stickies: { element: string; box: Box; sheetOnTop: boolean }[];
}

export interface MeasuredPanel {
  kind: "panel";
  element: string;
  box: Box;
  /** What of the page is visible around it: the window, cut by every box that clips it. */
  visible: Box;
}

export interface MeasuredPane {
  kind: "pane";
  element: string;
  box: Box;
  /** The toolbar above it, the nearest one around it; null without one. */
  toolbar: Box | null;
  /** What of the page is visible around it: the window, cut by every box that clips it. */
  visible: Box;
}

export type Measured =
  | MeasuredHeader
  | MeasuredRow
  | MeasuredOneLine
  | MeasuredPopup
  | MeasuredSheet
  | MeasuredPanel
  | MeasuredPane;
export type MeasuredKind = Measured["kind"];

export interface Violation {
  rule: Rule;
  /** The element, as `parent > tag.class`, stable across runs, languages and themes. */
  element: string;
  /** What is wrong, with the measured values. */
  detail: string;
}

const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;
const px = (value: number) => `${Math.round(value)} px`;

/** The overlap of two boxes, as width and height (zero or less: none). */
function overlap(a: Box, b: Box): { width: number; height: number } {
  return {
    width: Math.min(right(a), right(b)) - Math.max(a.x, b.x),
    height: Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y),
  };
}

/** The distance between two boxes (0 when they touch or overlap). */
function distance(a: Box, b: Box): number {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(right(a), right(b)));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(bottom(a), bottom(b)));
  return Math.hypot(dx, dy);
}

export function judgeHeader(header: MeasuredHeader): Violation[] {
  const { heading, actions, row } = header;
  if (heading === null || actions === null || actions.width === 0) {
    return [];
  }
  // Below the title line: the actions start where the heading line ends, or further down.
  const wrapped = actions.y >= bottom(heading) - TOLERANCE_PX;
  const compact = actions.width + header.gap <= row.width * COMPACT_ACTIONS_SHARE;
  if (!wrapped || !compact) {
    return [];
  }
  return [
    {
      rule: "header-actions-wrapped",
      element: header.element,
      detail:
        `actions ${px(actions.width)} wide stand under the title in a ${px(row.width)} row ` +
        `(they fit beside it up to ${px(row.width * COMPACT_ACTIONS_SHARE - header.gap)})`,
    },
  ];
}

export function judgeRow(row: MeasuredRow): Violation[] {
  const found: Violation[] = [];
  const bySize = new Map<string, MeasuredRow["items"]>();
  for (const item of row.items) {
    if (item.button !== null) {
      bySize.set(item.button, [...(bySize.get(item.button) ?? []), item]);
    }
  }
  for (const [size, buttons] of bySize) {
    const heights = buttons.map((button) => button.box.height);
    const spread = Math.max(...heights) - Math.min(...heights);
    if (buttons.length > 1 && spread > TOLERANCE_PX) {
      found.push({
        rule: "row-unequal-height",
        element: row.element,
        detail: `${size} buttons of ${heights.map(px).join(", ")} in one row`,
      });
    }
  }
  for (let i = 0; i < row.items.length; i += 1) {
    for (let j = i + 1; j < row.items.length; j += 1) {
      const a = row.items[i];
      const b = row.items[j];
      if (a === undefined || b === undefined) {
        continue;
      }
      const shared = overlap(a.box, b.box);
      if (shared.width > TOLERANCE_PX && shared.height > TOLERANCE_PX) {
        found.push({
          rule: "row-overlap",
          element: row.element,
          detail: `${a.element} and ${b.element} overlap by ${px(shared.width)} x ${px(shared.height)}`,
        });
      }
    }
  }
  return found;
}

export function judgeOneLine(control: MeasuredOneLine): Violation[] {
  const found: Violation[] = [];
  if (control.lines > 1) {
    found.push({
      rule: "one-line-wraps",
      element: control.element,
      detail: `the label stands on ${control.lines} lines`,
    });
  }
  const { text, content } = control;
  if (text !== null && !control.cutWithTitle) {
    const out = Math.max(content.x - text.x, right(text) - right(content));
    if (out > TOLERANCE_PX) {
      found.push({
        rule: "text-overflow",
        element: control.element,
        detail: `the label runs ${px(out)} past its box`,
      });
    }
  }
  return found;
}

export function judgePopup(popup: MeasuredPopup): Violation[] {
  const found: Violation[] = [];
  const { box, viewport } = popup;
  const out = Math.max(-box.x, -box.y, right(box) - viewport.width, bottom(box) - viewport.height);
  if (out > TOLERANCE_PX) {
    found.push({
      rule: "popup-outside-viewport",
      element: popup.element,
      detail: `${px(out)} outside the ${viewport.width} x ${viewport.height} viewport`,
    });
  }
  if (popup.trigger !== null) {
    const gap = distance(box, popup.trigger);
    if (gap > POPUP_TRIGGER_GAP_PX) {
      found.push({
        rule: "popup-away-from-trigger",
        element: popup.element,
        detail: `${px(gap)} away from the control that opened it`,
      });
    }
  }
  return found;
}

export function judgeSheet(sheet: MeasuredSheet): Violation[] {
  const found: Violation[] = [];
  for (const sticky of sheet.stickies) {
    const shared = overlap(sheet.box, sticky.box);
    if (shared.width > TOLERANCE_PX && shared.height > TOLERANCE_PX && !sticky.sheetOnTop) {
      found.push({
        rule: "sheet-under-sticky",
        element: sheet.element,
        detail: `${sticky.element} is drawn over the sheet (${px(shared.width)} x ${px(shared.height)})`,
      });
    }
  }
  return found;
}

export function judgePanel(panel: MeasuredPanel): Violation[] {
  const { box, visible } = panel;
  const left = visible.x - box.x;
  const cutRight = right(box) - right(visible);
  if (left <= TOLERANCE_PX && cutRight <= TOLERANCE_PX) {
    return [];
  }
  const sides = [
    left > TOLERANCE_PX ? `${px(left)} at the left` : "",
    cutRight > TOLERANCE_PX ? `${px(cutRight)} at the right` : "",
  ].filter((side) => side !== "");
  return [{ rule: "panel-cut-off", element: panel.element, detail: `cut off ${sides.join(", ")}` }];
}

export function judgePane(pane: MeasuredPane): Violation[] {
  const { box, toolbar, visible } = pane;
  // Under the toolbar: the toolbar starts above the pane, shares columns with it and reaches
  // below the pane's top.
  const underToolbar =
    toolbar !== null && toolbar.y <= box.y && overlap(box, toolbar).width > TOLERANCE_PX
      ? bottom(toolbar) - box.y
      : 0;
  const clipped = visible.y - box.y;
  const hidden = Math.max(underToolbar, clipped);
  if (hidden <= TOLERANCE_PX) {
    return [];
  }
  return [
    {
      rule: "pane-top-hidden",
      element: pane.element,
      detail:
        underToolbar >= clipped
          ? `its top ${px(underToolbar)} lies under the toolbar`
          : `its top ${px(clipped)} is clipped by a box around it`,
    },
  ];
}

export function judge(measured: readonly Measured[]): Violation[] {
  const found: Violation[] = [];
  for (const one of measured) {
    switch (one.kind) {
      case "header":
        found.push(...judgeHeader(one));
        break;
      case "row":
        found.push(...judgeRow(one));
        break;
      case "one-line":
        found.push(...judgeOneLine(one));
        break;
      case "popup":
        found.push(...judgePopup(one));
        break;
      case "sheet":
        found.push(...judgeSheet(one));
        break;
      case "panel":
        found.push(...judgePanel(one));
        break;
      case "pane":
        found.push(...judgePane(one));
        break;
    }
  }
  return found;
}

/**
 * Runs in the page (Playwright sends it as text, so everything it needs is inside): measures
 * every visible element with a `data-layout` mark.
 */
export function measureLayout(): Measured[] {
  const own = (element: Element) => {
    const classes = [...element.classList]
      // State classes change with the state, not with the element.
      .filter((name) => !/^(is|has)-|--(active|open|current|selected|busy)$/.test(name))
      .slice(0, 2)
      .map((name) => `.${name}`)
      .join("");
    return `${element.tagName.toLowerCase()}${classes}`;
  };
  const nameOf = (element: Element) =>
    element.parentElement === null
      ? own(element)
      : `${own(element.parentElement)} > ${own(element)}`;
  const boxOf = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  };
  const visible = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })
    );
  };
  const contentBox = (element: Element) => {
    const style = getComputedStyle(element);
    const box = boxOf(element);
    const left = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.borderLeftWidth);
    const top = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.borderTopWidth);
    const width =
      box.width -
      left -
      Number.parseFloat(style.paddingRight) -
      Number.parseFloat(style.borderRightWidth);
    const height =
      box.height -
      top -
      Number.parseFloat(style.paddingBottom) -
      Number.parseFloat(style.borderBottomWidth);
    return { x: box.x + left, y: box.y + top, width, height };
  };

  /**
   * What is visible around an element: cut by every box around it that clips what overflows it,
   * up to `last` (included; to the page without one), and sideways by the window when `window`
   * is set. Up and down the window is left out: scrolling the page is the reader's choice. No
   * bound on a side: a billion pixels (finite, so it survives the trip out of the page).
   */
  const far = 1e9;
  const visibleAround = (element: Element, last: Element | null, inWindow: boolean) => {
    let x0 = inWindow ? 0 : -far;
    let y0 = -far;
    let x1 = inWindow ? document.documentElement.clientWidth : far;
    let y1 = far;
    for (
      let around = element.parentElement;
      around !== null && around !== document.documentElement && around !== document.body;
      around = around === last ? null : around.parentElement
    ) {
      const style = getComputedStyle(around);
      const rect = around.getBoundingClientRect();
      if (style.overflowX !== "visible") {
        x0 = Math.max(x0, rect.left + around.clientLeft);
        x1 = Math.min(x1, rect.left + around.clientLeft + around.clientWidth);
      }
      if (style.overflowY !== "visible" && last !== null) {
        y0 = Math.max(y0, rect.top + around.clientTop);
        y1 = Math.min(y1, rect.top + around.clientTop + around.clientHeight);
      }
    }
    return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
  };

  const measured: Measured[] = [];
  for (const element of document.querySelectorAll("[data-layout]")) {
    if (!visible(element)) {
      continue;
    }
    const kind = element.getAttribute("data-layout");
    const name = nameOf(element);
    if (kind === "header") {
      const title = element.querySelector(':scope > [data-layout-part="title"]');
      const heading = title?.querySelector("h1, h2, h3") ?? title;
      const actions = element.querySelector(':scope > [data-layout-part="actions"]');
      const gap = Number.parseFloat(getComputedStyle(element).columnGap);
      measured.push({
        kind: "header",
        element: name,
        row: contentBox(element),
        gap: Number.isFinite(gap) ? gap : 0,
        heading:
          heading !== null && heading !== undefined && visible(heading) ? boxOf(heading) : null,
        actions: actions !== null && visible(actions) ? boxOf(actions) : null,
      });
    } else if (kind === "row") {
      const items = [...element.children].filter(visible).map((item) => ({
        element: nameOf(item),
        box: boxOf(item),
        button: item.classList.contains("button")
          ? item.classList.contains("button--small")
            ? "small"
            : "medium"
          : null,
      }));
      measured.push({ kind: "row", element: name, items });
    } else if (kind === "one-line") {
      const range = document.createRange();
      range.selectNodeContents(element);
      // The text's own line boxes, without the icons beside it.
      const tops = new Set<number>();
      let lineHeight = Number.POSITIVE_INFINITY;
      let text: { x: number; y: number; width: number; height: number } | null = null;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if ((node.textContent ?? "").trim() === "") {
          continue;
        }
        const parent = node.parentElement;
        if (parent !== null && !visible(parent)) {
          continue;
        }
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (line.width === 0) {
            continue;
          }
          tops.add(Math.round(line.top));
          lineHeight = Math.min(lineHeight, line.height);
          text =
            text === null
              ? { x: line.x, y: line.y, width: line.width, height: line.height }
              : {
                  x: Math.min(text.x, line.x),
                  y: Math.min(text.y, line.y),
                  width: Math.max(text.x + text.width, line.right) - Math.min(text.x, line.x),
                  height: Math.max(text.y + text.height, line.bottom) - Math.min(text.y, line.y),
                };
        }
      }
      // Lines whose tops lie within half a line of each other are one line (a smaller font
      // beside a bigger one).
      const sorted = [...tops].sort((a, b) => a - b);
      const lines = sorted.filter(
        (top, i) => i === 0 || top - (sorted[i - 1] ?? top) > lineHeight / 2,
      ).length;
      const cut = [element, ...element.querySelectorAll("*")].some(
        (part) => getComputedStyle(part).textOverflow === "ellipsis",
      );
      const titled =
        (element.getAttribute("title") ?? "") !== "" || element.querySelector("[title]") !== null;
      measured.push({
        kind: "one-line",
        element: name,
        content: contentBox(element),
        text,
        lines,
        cutWithTitle: cut && titled,
      });
    } else if (kind === "popup") {
      // The control that opened it points at it, or at an element inside it.
      const trigger = [...document.querySelectorAll('[aria-expanded="true"][aria-controls]')].find(
        (control) => {
          const target = document.getElementById(control.getAttribute("aria-controls") ?? "");
          return target !== null && element.contains(target) && !element.contains(control);
        },
      );
      measured.push({
        kind: "popup",
        element: name,
        box: boxOf(element),
        viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
        trigger: trigger !== undefined && visible(trigger) ? boxOf(trigger) : null,
      });
    } else if (kind === "sheet") {
      const sheet = boxOf(element);
      const stickies: { element: string; box: Box; sheetOnTop: boolean }[] = [];
      for (const other of document.querySelectorAll("body *")) {
        if (element.contains(other) || other.contains(element) || !visible(other)) {
          continue;
        }
        if (getComputedStyle(other).position !== "sticky") {
          continue;
        }
        const box = boxOf(other);
        const x0 = Math.max(sheet.x, box.x);
        const y0 = Math.max(sheet.y, box.y);
        const x1 = Math.min(sheet.x + sheet.width, box.x + box.width);
        const y1 = Math.min(sheet.y + sheet.height, box.y + box.height);
        if (x1 - x0 <= 1 || y1 - y0 <= 1) {
          continue;
        }
        const top = document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
        stickies.push({
          element: nameOf(other),
          box,
          sheetOnTop: top !== null && element.contains(top),
        });
      }
      measured.push({ kind: "sheet", element: name, box: sheet, stickies });
    } else if (kind === "panel") {
      measured.push({
        kind: "panel",
        element: name,
        box: boxOf(element),
        visible: visibleAround(element, null, true),
      });
    } else if (kind === "pane") {
      // The nearest toolbar around the pane, within its panel: in the nearest element around it
      // that holds one.
      const panel = element.closest('[data-layout="panel"]');
      let toolbar: Element | null = null;
      for (
        let around = element.parentElement;
        around !== null && toolbar === null;
        around = around === panel ? null : around.parentElement
      ) {
        toolbar =
          [...around.querySelectorAll('[data-layout-part="toolbar"]')].find(
            (bar) => !element.contains(bar) && visible(bar),
          ) ?? null;
      }
      measured.push({
        kind: "pane",
        element: name,
        box: boxOf(element),
        toolbar: toolbar === null ? null : boxOf(toolbar),
        visible: panel === null ? boxOf(element) : visibleAround(element, panel, false),
      });
    }
  }
  return measured;
}

/** A known violation, checked in (e2e/layout-rules.known.json) until it is fixed. */
export interface Known {
  page: string;
  width: number;
  rule: Rule;
  element: string;
  /** Why it is still there, or the finding id in docs/quality/ui/sentinels.md. */
  reason: string;
}

export interface Seen {
  page: string;
  width: number;
  /** Where it was seen: "light", "dark", "light, menu open". */
  where: string;
  violation: Violation;
}

export const keyOf = (one: { page: string; width: number; rule: string; element: string }) =>
  `${one.page} @${one.width} ${one.rule} ${one.element}`;

/**
 * The ratchet: what a page shows against what is known for it. `unexpected` are new violations
 * (the test fails); `fixed` are known ones no longer seen (the test fails until they leave the
 * list, so the list only shrinks). `widths` are the widths the test looked at: a known entry of
 * another width is not judged here.
 */
export function ratchet(
  page: string,
  widths: readonly number[],
  seen: readonly Seen[],
  known: readonly Known[],
): { unexpected: Seen[]; fixed: Known[] } {
  const mine = known.filter((entry) => entry.page === page && widths.includes(entry.width));
  const knownKeys = new Set(mine.map(keyOf));
  const seenKeys = new Set(
    seen.map((one) => keyOf({ page: one.page, width: one.width, ...one.violation })),
  );
  const unexpected: Seen[] = [];
  const reported = new Set<string>();
  for (const one of seen) {
    const key = keyOf({ page: one.page, width: one.width, ...one.violation });
    if (!knownKeys.has(key) && !reported.has(key)) {
      reported.add(key);
      unexpected.push(one);
    }
  }
  return { unexpected, fixed: mine.filter((entry) => !seenKeys.has(keyOf(entry))) };
}

/** The lines a failed ratchet reports, with what to do about each. */
export function ratchetMessage(
  result: { unexpected: Seen[]; fixed: Known[] },
  list = "e2e/layout-rules.known.json",
): string {
  const lines: string[] = [];
  for (const one of result.unexpected) {
    lines.push(
      `new: ${keyOf({ page: one.page, width: one.width, ...one.violation })} (${one.where}): ${one.violation.detail}`,
    );
  }
  for (const entry of result.fixed) {
    lines.push(`fixed, remove it from ${list}: ${keyOf(entry)}`);
  }
  return lines.join("\n");
}
