import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { useEscapeLayer } from "../lib/layers";
import { useBackGuard } from "../lib/useBackGuard";
import { focusables } from "./focus";
import { focusOrigin, keepFocusInside, returnFocus } from "./focusReturn";
import { IconButton } from "./IconButton";
import "./drawer.css";

export interface DrawerProps {
  title: string;
  onClose: () => void;
  /** Shown when true; a drawer that is only mounted while open leaves it out. */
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
  children: ReactNode;
}

/**
 * A modal panel that comes in from the end edge over a dimmed page (board KitCss087, frame 8),
 * for details next to the page that do not need a whole dialog. A title line with the one close
 * button (the X), then the body, which scrolls on its own. Escape closes it (only when it is the
 * topmost layer), a click on the dimmed page and the browser's Back button too, which then leaves
 * the page behind where it is; Tab stays inside, and focus returns to where it was when it opened.
 */
export function Drawer({
  title,
  onClose,
  open = true,
  className,
  edge = "end",
  low = false,
  children,
}: DrawerProps) {
  const { t } = useI18n();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEscapeLayer(open, onClose);
  // Back closes the drawer, as Escape does, rather than leaving the page behind it.
  useBackGuard(open, { onClose, hasInput: () => false, onKept: () => {} });

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const origin = focusOrigin();
    const drawer = ref.current;
    if (drawer !== null) {
      const body = drawer.querySelector(".drawer__body");
      const target =
        drawer.querySelector<HTMLElement>("[data-autofocus]") ??
        (body === null ? undefined : focusables(body)[0]) ??
        drawer;
      target.focus();
    }
    const release = drawer === null ? undefined : keepFocusInside(drawer);
    return () => {
      release?.();
      returnFocus(origin);
    };
  }, [open]);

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

  if (!open) {
    return null;
  }
  return createPortal(
    <>
      {/* The page behind is dimmed; a click on it closes the drawer, Escape does from the keyboard. */}
      <div className="drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={ref}
        className={[
          "drawer",
          edge === "bottom" ? "drawer--bottom" : null,
          edge === "bottom" && low ? "drawer--low" : null,
          className ?? null,
        ]
          .filter((part) => part !== null)
          .join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="drawer__header">
          <h2 className="drawer__title" id={titleId}>
            {title}
          </h2>
          <IconButton icon="close" label={t("common.dialog.close")} onClick={onClose} />
        </div>
        <div className="drawer__body">{children}</div>
      </div>
    </>,
    document.body,
  );
}
