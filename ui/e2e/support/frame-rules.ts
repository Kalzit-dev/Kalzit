/**
 * Two geometric rules beside the layout relations (layout-rules.ts), for glitches no other check
 * sees (docs/quality/ui/test-gaps-2026-12-15.md, TG-1 and TG-2):
 *
 * - `ring-clipped`: the focus ring of the focused element (its outline with the offset, and a
 *   ring drawn as a non-inset box-shadow with a spread) lies inside every ancestor that clips it
 *   (`overflow` other than `visible`, or `contain: paint`). A list that scrolls cuts the ring of
 *   an entry flush with its edge (the settings section list of 0.8.8, UT-14).
 * - `box-outside-frame`: every element lies inside the padding box of its nearest ancestor that
 *   draws a frame (a visible border on that side, a background of its own or a shadow: cards,
 *   fields, nav surfaces). A field wider than its card runs over the card's border (the settings
 *   search of 0.8.8).
 *
 * As in layout-rules.ts the page is measured in the page (`measureFocusRing`, `measureFrames`:
 * sent as text, so everything they need is inside) and judged here (`judgeRing`, `judgeFrame`),
 * so unit tests can feed the judges with boxes (frame-rules.test.ts).
 */

import type { Box, Violation } from "./layout-rules";

/** A ring cut by less than this is subpixel rounding, not a visible cut. */
export const RING_TOLERANCE_PX = 0.5;
/** An element past its frame by less than this is subpixel rounding. */
export const FRAME_TOLERANCE_PX = 1;

/** The widths the focus rings are checked at: a laptop and the owner's own width. */
export const RING_WIDTHS = [1280, 1500] as const;
/** The widths the frames are checked at: a phone, a small window, a laptop, 1500 and a monitor. */
export const FRAME_WIDTHS = [360, 900, 1280, 1500, 2560] as const;

/** How the focus came to the element: the three ways the ring shows. */
export const RING_STATES = ["tab", "click, then ArrowDown", "focus() after a key"] as const;
export type RingState = (typeof RING_STATES)[number];

export interface Clip {
  /** The clipping ancestor, as `parent > tag.class`. */
  element: string;
  /** Its padding box, widened by `overflow-clip-margin` where that applies. */
  box: Box;
  /**
   * The axes on which it clips a ring for good: `overflow-x` and `overflow-y` other than
   * `visible`, and no scrolling on that axis. Along an axis the clip scrolls, the cut depends on
   * the scroll position (focus scrolls an element just into view, flush with the edge), which a
   * person changes by scrolling; across it (a list that scrolls down cuts the rings of its entries
   * at the sides, G1) nothing helps.
   */
  x: boolean;
  y: boolean;
}

export interface MeasuredRing {
  kind: "ring";
  element: string;
  /** The border box of the element that draws the ring. */
  border: Box;
  /** The outer edge of the ring. */
  ring: Box;
  /** The ancestors that clip it, nearest first. */
  clips: Clip[];
}

export interface MeasuredFrame {
  kind: "frame";
  element: string;
  /** The part of the element that shows (inside every clipping ancestor below the frame). */
  box: Box;
  /** The nearest ancestor that draws a frame. */
  frame: string;
  /** The frame's padding box (inside its border). */
  inner: Box;
  /** The frame's sides that are drawn and do not clip: only those count. */
  sides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
}

const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;
const px = (value: number) => `${Math.round(value * 10) / 10} px`;

/**
 * The sides of the ring a clip cuts: only where the element itself is inside the clip, so an
 * entry scrolled half out of its list is a scroll position, not a cut ring.
 */
export function ringCuts(
  ring: MeasuredRing,
  clip: Clip,
): { side: "left" | "right" | "top" | "bottom"; by: number }[] {
  const { border, ring: outer } = ring;
  const { box } = clip;
  const cuts: { side: "left" | "right" | "top" | "bottom"; by: number }[] = [];
  const consider = (
    side: "left" | "right" | "top" | "bottom",
    axis: boolean,
    inside: boolean,
    by: number,
  ) => {
    if (axis && inside && by > RING_TOLERANCE_PX) {
      cuts.push({ side, by });
    }
  };
  consider("left", clip.x, border.x >= box.x - RING_TOLERANCE_PX, box.x - outer.x);
  consider(
    "right",
    clip.x,
    right(border) <= right(box) + RING_TOLERANCE_PX,
    right(outer) - right(box),
  );
  consider("top", clip.y, border.y >= box.y - RING_TOLERANCE_PX, box.y - outer.y);
  consider(
    "bottom",
    clip.y,
    bottom(border) <= bottom(box) + RING_TOLERANCE_PX,
    bottom(outer) - bottom(box),
  );
  return cuts;
}

export function judgeRing(ring: MeasuredRing): Violation[] {
  for (const clip of ring.clips) {
    const cuts = ringCuts(ring, clip);
    if (cuts.length > 0) {
      // The nearest clip that cuts is the one to fix; one violation per element.
      return [
        {
          rule: "ring-clipped",
          element: ring.element,
          detail: `focus ring cut by ${clip.element} on the ${cuts
            .map((cut) => `${cut.side} (${px(cut.by)})`)
            .join(", ")}`,
        },
      ];
    }
  }
  return [];
}

export function judgeFrame(frame: MeasuredFrame): Violation[] {
  const { box, inner, sides } = frame;
  const out: string[] = [];
  const consider = (side: keyof MeasuredFrame["sides"], by: number) => {
    if (sides[side] && by > FRAME_TOLERANCE_PX) {
      out.push(`${side} (${px(by)})`);
    }
  };
  consider("left", inner.x - box.x);
  consider("right", right(box) - right(inner));
  consider("top", inner.y - box.y);
  consider("bottom", bottom(box) - bottom(inner));
  if (out.length === 0) {
    return [];
  }
  return [
    {
      rule: "box-outside-frame",
      element: frame.element,
      detail: `runs past the frame of ${frame.frame} on the ${out.join(", ")}`,
    },
  ];
}

/** Each violation once per element: a list of rows repeats the same one. */
export function judgeAll(measured: readonly (MeasuredRing | MeasuredFrame)[]): Violation[] {
  const found = new Map<string, Violation>();
  for (const one of measured) {
    for (const violation of one.kind === "ring" ? judgeRing(one) : judgeFrame(one)) {
      const key = `${violation.rule} ${violation.element}`;
      if (!found.has(key)) {
        found.set(key, violation);
      }
    }
  }
  return [...found.values()];
}

/** The elements that take focus, for `measureFocusRings({ focus })`. */
export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex], [contenteditable="true"]';

/**
 * Runs in the page: the rings of focused elements. Without `focus` it measures the element that
 * has focus now; with a selector it focuses each visible match in turn (`element.focus()`, up to
 * `max`) and measures it, which shows the ring when the last input was a key (press one first).
 * An element shows no ring when nothing is focused or focus does not match `:focus-visible`. A
 * component that hides the ring of the focused element and draws it on a wrapper
 * (`:focus-within`, `:has(:focus-visible)`) is measured at that wrapper: the nearest of the three
 * ancestors above that draws an outline.
 */
export function measureFocusRings(options: { focus: string | null; max: number }): MeasuredRing[] {
  const own = (element: Element) => {
    const classes = [...element.classList]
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
  const boxOf = (rect: DOMRect) => ({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  });
  const num = (value: string) => Number.parseFloat(value) || 0;

  /** How far the ring reaches past the border box on each side, from the outline and shadows. */
  const reach = (element: Element) => {
    const style = getComputedStyle(element);
    const sides = { left: 0, right: 0, top: 0, bottom: 0 };
    const width = num(style.outlineWidth);
    if (style.outlineStyle !== "none" && width > 0) {
      const outside = Math.max(0, num(style.outlineOffset) + width);
      sides.left = sides.right = sides.top = sides.bottom = outside;
    }
    // A ring drawn as a shadow has a spread; a shadow without one is elevation, not a ring.
    // Computed shadows read "rgb(...) x y blur spread [inset]", one per comma outside brackets.
    const shadows = style.boxShadow === "none" ? [] : style.boxShadow.split(/,(?![^(]*\))/);
    for (const shadow of shadows) {
      if (/\binset\b/.test(shadow)) {
        continue;
      }
      const lengths = [...shadow.replace(/\w+\([^)]*\)/g, "").matchAll(/-?[\d.]+px/g)].map(
        (match) => num(match[0]),
      );
      const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
      if (spread <= 0) {
        continue;
      }
      sides.left = Math.max(sides.left, spread + blur - x);
      sides.right = Math.max(sides.right, spread + blur + x);
      sides.top = Math.max(sides.top, spread + blur - y);
      sides.bottom = Math.max(sides.bottom, spread + blur + y);
    }
    return sides;
  };
  const measure = (): MeasuredRing | null => {
    let focused: Element | null = document.activeElement;
    // Into open shadow roots and same-origin frames would need their own walk; none in the app.
    if (focused === null || focused === document.body || focused === document.documentElement) {
      return null;
    }
    if (!focused.matches(":focus-visible")) {
      return null;
    }
    let sides = reach(focused);
    if (sides.left + sides.right + sides.top + sides.bottom === 0) {
      let wrapper = focused.parentElement;
      for (let level = 0; level < 3 && wrapper !== null && wrapper !== document.body; level += 1) {
        const style = getComputedStyle(wrapper);
        if (style.outlineStyle !== "none" && num(style.outlineWidth) > 0) {
          focused = wrapper;
          sides = reach(wrapper);
          break;
        }
        wrapper = wrapper.parentElement;
      }
    }
    if (sides.left + sides.right + sides.top + sides.bottom === 0) {
      return null;
    }
    const border = boxOf(focused.getBoundingClientRect());
    if (border.width === 0 || border.height === 0) {
      return null;
    }
    const ring = {
      x: border.x - sides.left,
      y: border.y - sides.top,
      width: border.width + sides.left + sides.right,
      height: border.height + sides.top + sides.bottom,
    };

    // The ancestors that clip it. An absolutely positioned element escapes the clips of ancestors
    // up to its containing block, a fixed one those of every ancestor (no transforms on the way).
    const clips: {
      element: string;
      box: { x: number; y: number; width: number; height: number };
      x: boolean;
      y: boolean;
    }[] = [];
    const containingBlock = (style: CSSStyleDeclaration) =>
      style.position !== "static" ||
      style.transform !== "none" ||
      style.filter !== "none" ||
      /paint|layout|strict|content/.test(style.contain);
    let escaping: "none" | "absolute" | "fixed" = "none";
    const first = getComputedStyle(focused).position;
    if (first === "absolute") escaping = "absolute";
    if (first === "fixed") escaping = "fixed";
    for (
      let ancestor = focused.parentElement;
      ancestor !== null && ancestor !== document.body && ancestor !== document.documentElement;
      ancestor = ancestor.parentElement
    ) {
      const style = getComputedStyle(ancestor);
      const block = containingBlock(style);
      const applies =
        escaping === "none" ||
        (escaping === "absolute" && block) ||
        (escaping === "fixed" && style.transform !== "none");
      if (applies) {
        escaping = "none";
        const paint = /paint|strict|content/.test(style.contain);
        const clipX = paint || style.overflowX !== "visible";
        const clipY = paint || style.overflowY !== "visible";
        if (clipX || clipY) {
          const rect = ancestor.getBoundingClientRect();
          const left = num(style.borderLeftWidth);
          const top = num(style.borderTopWidth);
          // `overflow: clip` paints up to its clip margin outside the padding box.
          const margin =
            style.overflowX === "clip" || style.overflowY === "clip"
              ? num((style as unknown as { overflowClipMargin?: string }).overflowClipMargin ?? "0")
              : 0;
          clips.push({
            element: nameOf(ancestor),
            box: {
              x: rect.x + left - margin,
              y: rect.y + top - margin,
              width: rect.width - left - num(style.borderRightWidth) + 2 * margin,
              height: rect.height - top - num(style.borderBottomWidth) + 2 * margin,
            },
            x:
              clipX &&
              !(
                ancestor.scrollWidth > ancestor.clientWidth &&
                style.overflowX !== "clip" &&
                style.overflowX !== "hidden"
              ),
            y:
              clipY &&
              !(
                ancestor.scrollHeight > ancestor.clientHeight &&
                style.overflowY !== "clip" &&
                style.overflowY !== "hidden"
              ),
          });
        }
      }
      if (escaping === "none") {
        if (style.position === "absolute") escaping = "absolute";
        if (style.position === "fixed") escaping = "fixed";
      }
    }
    return { kind: "ring", element: nameOf(focused), border, ring, clips };
  };
  if (options.focus === null) {
    const one = measure();
    return one === null ? [] : [one];
  }
  const rings: MeasuredRing[] = [];
  const targets = [...document.querySelectorAll(options.focus)].filter((element) => {
    const rect = element.getBoundingClientRect();
    return (
      element instanceof HTMLElement &&
      rect.width > 0 &&
      rect.height > 0 &&
      element.checkVisibility({ visibilityProperty: true }) &&
      element.closest("[inert]") === null
    );
  });
  for (const target of targets.slice(0, options.max)) {
    (target as HTMLElement).focus();
    if (document.activeElement !== target) {
      continue;
    }
    const one = measure();
    if (one !== null) {
      rings.push(one);
    }
  }
  // The check lets go of the focus, not the app (glitches.ts, focus-lost).
  document.dispatchEvent(new Event("kalzit-test-lets-go"));
  (document.activeElement as HTMLElement | null)?.blur();
  return rings;
}

/**
 * Runs in the page: every visible element that runs past the padding box of its nearest framed
 * ancestor by more than the tolerance (the judge decides; this only leaves out the many that do
 * not). Left out: positioned content on the way (popups, badges and handles placed on purpose),
 * the inside of SVG and canvas, visually hidden text, and the sides on which a frame clips (what
 * runs past them is cut, not drawn over the border).
 */
export function measureFrames(tolerance: number): MeasuredFrame[] {
  const own = (element: Element) => {
    const classes = [...element.classList]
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
  const num = (value: string) => Number.parseFloat(value) || 0;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element) => {
    let style = styles.get(element);
    if (style === undefined) {
      style = getComputedStyle(element);
      styles.set(element, style);
    }
    return style;
  };
  const transparent = (color: string) =>
    color === "transparent" ||
    /^rgba\(.*,\s*0\)$/.test(color) ||
    /\/\s*0\)$/.test(color) ||
    color === "";
  /** The background behind an element: the nearest ancestor's that has one. */
  const behind = (element: Element): string => {
    for (let up = element.parentElement; up !== null; up = up.parentElement) {
      const color = styleOf(up).backgroundColor;
      if (!transparent(color)) {
        return color;
      }
    }
    return "";
  };
  /** The sides on which an element draws a frame; null when it draws none. */
  const frameSides = (element: Element) => {
    if (element === document.body || element === document.documentElement) {
      return null;
    }
    const style = styleOf(element);
    // No box of its own: nothing to stay inside.
    if (style.display === "contents" || style.display === "inline") {
      return null;
    }
    const surface =
      (!transparent(style.backgroundColor) && style.backgroundColor !== behind(element)) ||
      (style.boxShadow !== "none" && !/\binset\b/.test(style.boxShadow));
    const drawn = (side: "Left" | "Right" | "Top" | "Bottom") =>
      surface ||
      (num(style[`border${side}Width`]) > 0 &&
        style[`border${side}Style`] !== "none" &&
        style[`border${side}Style`] !== "hidden" &&
        !transparent(style[`border${side}Color`]));
    const sides = {
      left: drawn("Left"),
      right: drawn("Right"),
      top: drawn("Top"),
      bottom: drawn("Bottom"),
    };
    return sides.left || sides.right || sides.top || sides.bottom ? sides : null;
  };
  const found: {
    kind: "frame";
    element: string;
    box: { x: number; y: number; width: number; height: number };
    frame: string;
    inner: { x: number; y: number; width: number; height: number };
    sides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  }[] = [];
  for (const element of document.body.querySelectorAll("*")) {
    const tag = element.tagName.toLowerCase();
    if (["script", "style", "template", "noscript", "br", "option", "optgroup"].includes(tag)) {
      continue;
    }
    // The inside of a picture is its own coordinate system.
    if (element.parentElement?.closest("svg, canvas") != null) {
      continue;
    }
    const rect = element.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) {
      continue;
    }
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
      continue;
    }
    const style = styleOf(element);
    if (style.position === "absolute" || style.position === "fixed") {
      continue;
    }
    if (style.clipPath !== "none" || (style.clip !== "auto" && style.clip !== "")) {
      continue;
    }
    let box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    let frame: Element | null = null;
    let sides: ReturnType<typeof frameSides> = null;
    let positioned = false;
    for (let up = element.parentElement; up !== null; up = up.parentElement) {
      const upStyle = styleOf(up);
      sides = frameSides(up);
      if (sides !== null) {
        frame = up;
        break;
      }
      if (upStyle.position === "absolute" || upStyle.position === "fixed") {
        positioned = true;
        break;
      }
      // A clipping ancestor below the frame cuts what shows of the element.
      const clipX = upStyle.overflowX !== "visible";
      const clipY = upStyle.overflowY !== "visible";
      if (clipX || clipY) {
        const clip = up.getBoundingClientRect();
        const x1 = clipX ? Math.max(box.x, clip.x) : box.x;
        const x2 = clipX ? Math.min(box.x + box.width, clip.right) : box.x + box.width;
        const y1 = clipY ? Math.max(box.y, clip.y) : box.y;
        const y2 = clipY ? Math.min(box.y + box.height, clip.bottom) : box.y + box.height;
        box = { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
      }
    }
    if (frame === null || sides === null || positioned || box.width <= 1 || box.height <= 1) {
      continue;
    }
    const frameStyle = styleOf(frame);
    const outer = frame.getBoundingClientRect();
    const inner = {
      x: outer.x + num(frameStyle.borderLeftWidth),
      y: outer.y + num(frameStyle.borderTopWidth),
      width: outer.width - num(frameStyle.borderLeftWidth) - num(frameStyle.borderRightWidth),
      height: outer.height - num(frameStyle.borderTopWidth) - num(frameStyle.borderBottomWidth),
    };
    // What runs past a side that clips is cut there, not drawn over the border.
    const counted = {
      left: sides.left && frameStyle.overflowX === "visible",
      right: sides.right && frameStyle.overflowX === "visible",
      top: sides.top && frameStyle.overflowY === "visible",
      bottom: sides.bottom && frameStyle.overflowY === "visible",
    };
    const out = Math.max(
      counted.left ? inner.x - box.x : 0,
      counted.right ? box.x + box.width - (inner.x + inner.width) : 0,
      counted.top ? inner.y - box.y : 0,
      counted.bottom ? box.y + box.height - (inner.y + inner.height) : 0,
    );
    if (out > tolerance) {
      found.push({
        kind: "frame",
        element: nameOf(element),
        box,
        frame: nameOf(frame),
        inner,
        sides: counted,
      });
    }
  }
  return found;
}
