import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { useEscapeLayer } from "../lib/layers";
import { useBackGuard } from "../lib/useBackGuard";
import { usePhone } from "../styles/breakpoints";
import { focusables } from "./focus";
import { type FocusOrigin, focusOrigin, keepFocusInside, returnFocus } from "./focusReturn";
import { IconButton } from "./IconButton";
import "./drawer.css";

export interface DrawerProps {
  /** The heading in its title line, and its name. */
  title: string;
  /**
   * The X, and while it is modal Escape, the dimmed page and Back. `from` says which one was
   * closed. For `modal` clear `open` and leave `docked` as it is: closing it on a phone does not
   * unpin it for a wide window. For `column` clear `docked`, and `open` with it. It is also called
   * once with `modal` when the window gets narrow and `open` is left over, so that the button that
   * opens the drawer works again.
   */
  onClose: (from: "modal" | "column") => void;
  /**
   * Shown when true; a drawer that is only mounted while open leaves it out. With `docked` it is
   * about the modal drawer of a phone alone (off unless given): set it only when a person opens
   * the drawer on a phone, so nothing covers the page by itself. An `open` left over from before
   * the window got narrow does not count: it has to go from false to true.
   */
  open?: boolean;
  /** Further classes on the drawer, for the content's own layout. */
  className?: string | undefined;
  /**
   * The edge it comes in from: the end edge (default), or the bottom as a sheet across the width,
   * for a result on a phone that belongs under the form it came from (board Redesign089, D17).
   */
  edge?: "end" | "bottom";
  /**
   * From the bottom: at most 60 % of the window, so what it belongs to stays in sight above it (a
   * span's detail under its bar).
   */
  low?: boolean;
  /**
   * A column where it stands in the page, not modal: no dimmed page, Tab goes through it, and
   * Escape leaves it open. On a phone there is no room beside the page: there it is closed until
   * `open` is set, and then modal. Its content is built anew when this changes: keep what is typed
   * or loaded outside.
   */
  docked?: boolean;
  /**
   * Shows the pin: docks the drawer (set `docked`, clear `open`), or lets it float again (the
   * other way round). Not on a phone.
   */
  onDock?: (() => void) | undefined;
  /** What the pin does now, needed with `onDock` ("Pin", "Unpin"). */
  dockLabel?: string | undefined;
  /** Controls at the end of the title line, before the pin and the X. */
  headerEnd?: ReactNode;
  /** A row under the title line that stays while the body scrolls (the tabs of its content). */
  headerBelow?: ReactNode;
  /** Actions below the body, always in view. */
  footer?: ReactNode;
  /** The body, which scrolls on its own. */
  children: ReactNode;
}

/**
 * A modal panel that comes in from the end edge over a dimmed page (board KitCss087, frame 8),
 * for details next to the page that do not need a whole dialog. A title line with the one close
 * button (the X), then the body, which scrolls on its own. Escape closes it (only when it is the
 * topmost layer), a click on the dimmed page and the browser's Back button too, which then leaves
 * the page behind where it is; Tab stays inside, and focus returns to where it was when it opened.
 * `docked`, it is a column beside the page instead (board Ask091, K13).
 */
export function Drawer({
  title,
  onClose,
  className,
  edge = "end",
  low = false,
  docked = false,
  open = !docked,
  onDock,
  dockLabel,
  headerEnd,
  headerBelow,
  footer,
  children,
}: DrawerProps) {
  const { t } = useI18n();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const pinRef = useRef<HTMLButtonElement>(null);
  const phone = usePhone();
  const column = docked && !phone;
  // While it is a column `open` says nothing; what is left of it when the window gets narrow is
  // no wish to see the drawer over the page.
  const [stale, setStale] = useState(column);
  const old = column || (stale && docked && open);
  if (old !== stale) {
    setStale(old);
  }
  const kind = column ? "column" : open && !old ? "modal" : "closed";
  const modal = kind === "modal";
  // The caller clears the leftover, or its next `open` would be no change.
  const leftover = !column && old;
  const clearOpen = useEffectEvent(() => onClose("modal"));
  useEffect(() => {
    if (leftover) {
      clearOpen();
    }
  }, [leftover]);

  const close = () => onClose(modal ? "modal" : "column");
  useEscapeLayer(modal, close);
  // Back closes the drawer, as Escape does, rather than leaving the page behind it.
  useBackGuard(modal, { onClose: close, hasInput: () => false, onKept: () => {} });

  const lastKind = useRef<"closed" | "column" | "modal">("closed");
  const origin = useRef<FocusOrigin>({ element: null, around: [] });
  useLayoutEffect(() => {
    const switched =
      kind !== "closed" && lastKind.current !== "closed" && lastKind.current !== kind;
    lastKind.current = kind;
    const drawer = ref.current;
    if (kind === "closed" || drawer === null) {
      return;
    }
    if (switched) {
      // The pin was pressed: the same pin in the drawer's new place has the focus.
      (pinRef.current ?? drawer).focus();
    } else {
      origin.current = focusOrigin();
      if (kind === "modal") {
        const body = drawer.querySelector(".drawer__body");
        const target =
          drawer.querySelector<HTMLElement>("[data-autofocus]") ??
          (body === null ? undefined : focusables(body)[0]) ??
          drawer;
        target.focus();
      }
    }
    const release = kind === "modal" ? keepFocusInside(drawer) : undefined;
    return () => {
      release?.();
      const active = document.activeElement;
      // A column leaves the focus alone unless it was in it.
      if (kind === "modal" || active === document.body || drawer.contains(active)) {
        returnFocus(origin.current);
      }
    };
  }, [kind]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || ref.current === null) {
      return;
    }
    const items = focusables(ref.current);
    const first = items[0];
    const last = items.at(-1);
    if (first === undefined || last === undefined) {
      event.preventDefault();
      return;
    }
    // Focus on the drawer itself (after a click on its background) counts as before the first.
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === ref.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (kind === "closed") {
    return null;
  }
  const content = (
    <>
      <div className="drawer__header">
        <h2 className="drawer__title" id={titleId}>
          {title}
        </h2>
        <div className="drawer__tools">
          {headerEnd}
          {onDock === undefined || dockLabel === undefined || phone ? null : (
            <IconButton ref={pinRef} icon="pin" label={dockLabel} onClick={onDock} />
          )}
          <IconButton icon="close" label={t("common.dialog.close")} onClick={close} />
        </div>
      </div>
      {headerBelow === undefined ? null : <div className="drawer__below">{headerBelow}</div>}
      <div className="drawer__body">{children}</div>
      {footer === undefined || footer === null ? null : (
        <div className="drawer__footer">{footer}</div>
      )}
    </>
  );
  const classes = [
    "drawer",
    modal ? (edge === "bottom" ? "drawer--bottom" : null) : "drawer--docked",
    modal && edge === "bottom" && low ? "drawer--low" : null,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  if (!modal) {
    return (
      <aside ref={ref} className={classes} aria-labelledby={titleId} tabIndex={-1}>
        {content}
      </aside>
    );
  }
  return createPortal(
    <>
      {/* The page behind is dimmed; a click on it closes the drawer, Escape does from the keyboard. */}
      <div className="drawer-scrim" aria-hidden="true" onClick={close} />
      <div
        ref={ref}
        className={classes}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {content}
      </div>
    </>,
    document.body,
  );
}
