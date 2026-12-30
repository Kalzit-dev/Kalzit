import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { useEscapeLayer } from "../lib/layers";
import { isPhone } from "../styles/breakpoints";
import { focusables } from "./focus";
import { returnWhenClosed } from "./focusReturn";
import { isInsideSelectPopup } from "./selectPopup";
import "./popover.css";

// Space kept between the popover and the window's edge, and half of it to its button.
const EDGE = 8;

export interface PopoverProps {
  /** Shown while true; the button that opens it carries `aria-expanded` and `aria-controls={id}`. */
  open: boolean;
  /**
   * Asked to close: `true` when focus goes back to the button (Escape), `false` when it went
   * elsewhere already (a click outside, Tab out of the popover).
   */
  onClose: (returnFocus: boolean) => void;
  /** The button it belongs to: it opens below it, its end on the button's end. */
  anchorRef: RefObject<HTMLElement | null>;
  /**
   * What stands around the button and belongs to it (a frame with the button's label): a press
   * there is no press outside, so a label that presses the button closes the box and does not
   * open it again.
   */
  frameRef?: RefObject<HTMLElement | null> | undefined;
  /** The heading that names it; it takes focus when the popover opens. */
  title: ReactNode;
  /** The level of that heading in the page's outline; 3 by default (inside a section). */
  headingLevel?: 2 | 3 | 4 | 5 | 6;
  /** Its id, for the button's `aria-controls`; generated when left out. */
  id?: string | undefined;
  /**
   * Which edge of the button it lines up with: the end (default, for buttons at a row's end) or
   * the start (for filter chips and fields at a row's start).
   */
  align?: "start" | "end";
  /** `wide` for a popover with a form row or a short list of choices side by side. */
  size?: "medium" | "wide";
  /**
   * The heading only for screen readers, where the button's own words already stand above the
   * box (a filter's chip). It still names the box and takes focus.
   */
  hideTitle?: boolean;
  /**
   * A control inside that takes the focus on opening in place of the heading: for a box opened to
   * change one value (a filter's chip), where the control's label says what it is. `control`
   * takes the one with `data-autofocus`, else the first Tab reaches, as a dialog does.
   */
  initialFocus?: RefObject<HTMLElement | null> | "control" | undefined;
  /**
   * On a phone a sheet at the bottom edge, as wide as the window: for a box with more than a few
   * lines, which has no room beside its button there.
   */
  sheet?: boolean;
  children: ReactNode;
}

/** The control marked with `data-autofocus`, else the first one Tab reaches. */
function firstControl(box: HTMLElement | null): HTMLElement | undefined {
  if (box === null) {
    return undefined;
  }
  return (
    box.querySelector<HTMLElement>("[data-autofocus]") ??
    focusables(box).find((element) => element.tabIndex >= 0)
  );
}

/**
 * A small box of facts or controls next to the button that opened it (board KitCss087, frame
 * 8): a non-modal dialog fixed to the window, so a scrolling dialog or panel does not clip it.
 * It opens below its button and above it where the window has no room below, and stays inside
 * the window. Focus moves to its heading; Escape closes it and returns focus to the button
 * itself (only when it is the topmost layer); a click outside or Tab out of it closes it too.
 */
export function Popover({
  open,
  onClose,
  anchorRef,
  frameRef,
  title,
  headingLevel = 3,
  id,
  align = "end",
  size = "medium",
  hideTitle = false,
  initialFocus,
  sheet = false,
  children,
}: PopoverProps) {
  const generated = useId();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEscapeLayer(open, () => {
    onClose(true);
    anchorRef.current?.focus();
  });
  const Heading = `h${headingLevel}` as const;

  useEffect(() => {
    if (!open) {
      return;
    }
    const control = initialFocus === "control" ? firstControl(ref.current) : initialFocus?.current;
    (control ?? titleRef.current)?.focus();
  }, [open, initialFocus]);

  // Closed by something inside it (a choice, a button that opens a dialog), the focus goes back
  // to its button too, instead of leaving with the popover. A focus that moved on stays there, and
  // the page does not scroll: a press outside closes it too, with the button maybe out of view.
  useLayoutEffect(() => {
    const box = ref.current;
    const anchor = anchorRef.current;
    if (!open || box === null || anchor === null) {
      return;
    }
    return returnWhenClosed(box, anchor);
  }, [open, anchorRef]);

  // Written to the element, as styles stay out of JSX.
  const place = useEffectEvent(() => {
    const anchor = anchorRef.current;
    const box = ref.current;
    if (anchor === null || box === null) {
      return;
    }
    if (sheet && isPhone()) {
      // The style sheet puts it at the bottom edge.
      box.style.removeProperty("left");
      box.style.removeProperty("top");
      return;
    }
    const at = anchor.getBoundingClientRect();
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    // Lined up with the button's end, unless that runs past the window's start edge: then with
    // its start, so it stays under its button rather than against the edge.
    const wanted = align === "start" || at.right - width < EDGE ? at.left : at.right - width;
    const left = Math.max(EDGE, Math.min(wanted, window.innerWidth - width - EDGE));
    const below = at.bottom + EDGE / 2;
    const top =
      below + height > window.innerHeight - EDGE
        ? Math.max(EDGE, at.top - height - EDGE / 2)
        : below;
    // From the window's corner. In older browsers a size container around it is what a fixed box
    // is placed in, so where the box starts by itself is measured and taken off.
    box.style.left = "0px";
    box.style.top = "0px";
    const origin = box.getBoundingClientRect();
    box.style.left = `${left - origin.left}px`;
    box.style.top = `${top - origin.top}px`;
  });

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // What opens inside it (a calendar under its field) makes it higher without drawing it anew.
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => place());
    if (ref.current !== null) {
      sizes?.observe(ref.current);
    }
    return () => {
      sizes?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  // Focus moving on closes it, as a menu does: out of the popover, and out of its button too when
  // Tab went back there first. On the button itself it stays: a press closes it there, and closed
  // already, the same press would open it again.
  const onOutside = useEffectEvent((target: EventTarget | null) => {
    if (
      target instanceof Node &&
      ref.current?.contains(target) !== true &&
      anchorRef.current?.contains(target) !== true &&
      frameRef?.current?.contains(target) !== true &&
      !isInsideSelectPopup(target)
    ) {
      onClose(false);
    }
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    const listener = (event: Event) => onOutside(event.target);
    document.addEventListener("pointerdown", listener);
    document.addEventListener("focusin", listener);
    return () => {
      document.removeEventListener("pointerdown", listener);
      document.removeEventListener("focusin", listener);
    };
  }, [open]);

  if (!open) {
    return null;
  }
  return (
    <div
      ref={ref}
      id={id ?? generated}
      role="dialog"
      aria-labelledby={titleId}
      className={[
        "popover",
        size === "wide" ? "popover--wide" : null,
        sheet ? "popover--sheet" : null,
      ]
        .filter((name) => name !== null)
        .join(" ")}
      // Focusable, so a click on its text keeps focus inside instead of closing it.
      tabIndex={-1}
    >
      <Heading
        className={hideTitle ? "popover__title visually-hidden" : "popover__title"}
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
      >
        {title}
      </Heading>
      {children}
    </div>
  );
}
