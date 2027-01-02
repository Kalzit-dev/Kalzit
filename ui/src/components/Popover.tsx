import {
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { useEscapeLayer } from "../lib/layers";
import { sizeObserver } from "../lib/quietResizeObserver";
import { isPhone } from "../styles/breakpoints";
import { focusables } from "./focus";
import { returnWhenClosed } from "./focusReturn";
import { placePopover, roomEnd } from "./popoverPlacement";
import { isInsideSelectPopup } from "./selectPopup";
import "./popover.css";

// Space kept between the popover and the window's edge, and half of it to its button.
const EDGE = 8;

/** The pointer resting on the box or pressing in it, for a box that opens on hover. */
type PointerProps = Pick<
  HTMLAttributes<HTMLDivElement>,
  "onPointerDown" | "onPointerEnter" | "onPointerLeave"
>;

export interface PopoverProps extends PointerProps {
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
  /**
   * `wide` for a popover with a form row or a short list of choices side by side, `large` for two
   * columns, across the window on a phone.
   */
  size?: "medium" | "wide" | "large";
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
  /**
   * False for a box that opens by itself while the pointer rests on its button: the focus stays
   * where it is, and the page's shortcuts go on. Set to true while it is open (its button was
   * pressed), the focus moves in as on opening.
   */
  takesFocus?: boolean;
  /**
   * Drawn at the end of the page instead of next to its button, for a button in something that
   * clips it or takes its presses (a panel). It then lies in the room below or above the button,
   * never over it, and scrolls where that is too low. Tab past either end closes it and goes back
   * to the button; a new width of the window closes it too.
   */
  detached?: boolean;
  /** Closes when the page scrolls or the window changes, instead of staying with its button. */
  closesOnMove?: boolean;
  /**
   * For a box that something else on the page can open too (the add button at the end of a
   * dashboard): the focus goes back to what had it before the box opened. To the button
   * where that is gone.
   */
  returnsToOpener?: boolean;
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
 * Three options for a harder place: `detached` for a button in something that clips the box or
 * takes its presses, `takesFocus={false}` for one that opens by hover, `closesOnMove`.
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
  takesFocus = true,
  detached = false,
  closesOnMove = false,
  returnsToOpener = false,
  children,
  ...pointer
}: PopoverProps) {
  const generated = useId();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Whether it has had the focus since it opened: only then does closing give it back.
  const hadFocus = useRef(false);
  // What had the focus as it opened, where that is what gets it back.
  const openerRef = useRef<HTMLElement | null>(null);

  /** In the box, on its button or in the button's frame, or in the list of a select in the box. */
  function isInside(target: EventTarget | null): boolean {
    return (
      target instanceof Node &&
      (ref.current?.contains(target) === true ||
        anchorRef.current?.contains(target) === true ||
        frameRef?.current?.contains(target) === true ||
        isInsideSelectPopup(target))
    );
  }

  function closeToButton() {
    onClose(true);
    const opener = openerRef.current;
    (opener?.isConnected === true ? opener : anchorRef.current)?.focus();
  }

  // A box that left the focus alone does not take it away on closing either.
  useEscapeLayer(
    open,
    () => (takesFocus || isInside(document.activeElement) ? closeToButton() : onClose(false)),
    { blocking: takesFocus },
  );
  const Heading = `h${headingLevel}` as const;

  useEffect(() => {
    if (!open || !takesFocus) {
      return;
    }
    hadFocus.current = true;
    const control = initialFocus === "control" ? firstControl(ref.current) : initialFocus?.current;
    (control ?? titleRef.current)?.focus();
  }, [open, initialFocus, takesFocus]);

  // Closed by something inside it (a choice, a button that opens a dialog), the focus goes back
  // to its button too, instead of leaving with the popover. A focus that moved on stays there, and
  // the page does not scroll: a press outside closes it too, with the button maybe out of view.
  useLayoutEffect(() => {
    const box = ref.current;
    const anchor = anchorRef.current;
    if (!open || box === null || anchor === null) {
      return;
    }
    hadFocus.current = false;
    // A press that leaves the focus on the page (Safari) names no opener: then it is the button.
    const before = document.activeElement;
    if (!box.contains(before)) {
      const known = before instanceof HTMLElement && before !== document.body;
      openerRef.current = returnsToOpener && known ? before : null;
    }
    // Read now, so a button that is gone by then still leads to the heading it stood under.
    const toAnchor = returnWhenClosed(box, anchor);
    return () => {
      if (!hadFocus.current) {
        return;
      }
      const opener = openerRef.current;
      if (opener?.isConnected === true) {
        returnWhenClosed(box, opener)();
      } else {
        toAnchor();
      }
    };
  }, [open, anchorRef, returnsToOpener]);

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
    const left = Math.max(EDGE, Math.min(wanted, roomEnd(anchor) - width - EDGE));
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
    if (!open || detached) {
      return;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // What opens inside it (a calendar under its field) makes it higher without drawing it anew.
    const sizes = typeof ResizeObserver === "undefined" ? null : sizeObserver(() => place());
    if (ref.current !== null) {
      sizes?.observe(ref.current);
    }
    return () => {
      sizes?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  // Detached, it is placed as it opens and stays there while its content changes, so what grows in
  // it never moves it to the button's other side.
  // As a sheet on a phone the style sheet puts it at the bottom edge.
  const placeDetached = useEffectEvent(() => {
    if (!(sheet && isPhone())) {
      placePopover(anchorRef.current, ref.current, align);
    }
  });
  useLayoutEffect(() => {
    if (open && detached) {
      placeDetached();
    }
  }, [open, detached]);

  const onMoved = useEffectEvent(() => onClose(false));

  // Only the height of the window changed (a phone's soft keyboard): it stays open and is placed
  // again. The page may move the button after that only (a header that gets compact in a low
  // window), and a scroll moves it too: it is placed again over the next two frames.
  useEffect(() => {
    if (!open || !(detached || closesOnMove)) {
      return;
    }
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        placeDetached();
        frame = requestAnimationFrame(() => placeDetached());
      });
    };
    let width = window.innerWidth;
    const onResize = () => {
      if (closesOnMove || window.innerWidth !== width) {
        width = window.innerWidth;
        onMoved();
      } else {
        placeDetached();
        follow();
      }
    };
    // Scrolling in the box itself moves nothing outside it.
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target) === true) {
        return;
      }
      if (closesOnMove) {
        onMoved();
      } else {
        follow();
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, detached, closesOnMove]);

  // Focus moving on closes it, as a menu does: out of the popover, and out of its button too when
  // Tab went back there first. On the button itself it stays: a press closes it there, and closed
  // already, the same press would open it again.
  const onOutside = useEffectEvent((event: Event) => {
    if (!(event.target instanceof Node) || isInside(event.target)) {
      return;
    }
    // A focus that was never in a box that leaves it alone is none of its business.
    if (event instanceof FocusEvent && !takesFocus && !isInside(event.relatedTarget)) {
      return;
    }
    onClose(false);
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    const listener = (event: Event) => onOutside(event);
    document.addEventListener("pointerdown", listener);
    document.addEventListener("focusin", listener);
    return () => {
      document.removeEventListener("pointerdown", listener);
      document.removeEventListener("focusin", listener);
    };
  }, [open]);

  // Detached, it stands at the end of the page: Tab past its last control (or before its first)
  // goes back to the button, and from there on through the page.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const box = ref.current;
    if (event.key !== "Tab" || box === null) {
      return;
    }
    const stops = focusables(box).filter((element) => element.tabIndex >= 0);
    const active = document.activeElement;
    const leaving = event.shiftKey
      ? active === stops[0] || active === titleRef.current || active === box
      : stops.length === 0 || active === stops.at(-1);
    if (leaving) {
      event.preventDefault();
      closeToButton();
    }
  }

  if (!open) {
    return null;
  }
  const classes = [
    "popover",
    size === "medium" ? null : `popover--${size}`,
    detached ? "popover--detached" : null,
    sheet ? "popover--sheet" : null,
  ];
  const content = (
    <div
      ref={ref}
      id={id ?? generated}
      role="dialog"
      aria-labelledby={titleId}
      className={classes.filter((name) => name !== null).join(" ")}
      // Focusable, so a click on its text keeps focus inside instead of closing it.
      tabIndex={-1}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onKeyDown={detached ? onKeyDown : undefined}
      {...pointer}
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
  return detached ? createPortal(content, document.body) : content;
}
