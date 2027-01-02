import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { useI18n } from "../i18n/i18n";
import { sizeObserver } from "../lib/quietResizeObserver";
import { Button } from "./Button";
import "./saveBar.css";

export interface SaveBarProps {
  /**
   * The names of the changed fields, in the form's order ("Zeitraum", "Empfänger"). The bar
   * stands only while there is at least one, unless `always`.
   */
  changes: readonly string[];
  /** Saves; while `saving` a second click does nothing. */
  onSave: () => void;
  /** Puts the form back to the saved state; left out where there is none yet (a new item). */
  onDiscard?: (() => void) | undefined;
  /** The save button's word when it is not "Speichern" ("Bericht anlegen"). */
  saveLabel?: string | undefined;
  /** Saving runs: the save button shows it, and Discard waits. */
  saving?: boolean | undefined;
  /** The bar stands (`always`), but there is nothing to save yet. */
  saveDisabled?: boolean | undefined;
  /**
   * The bar stands from the start, also without changes: a new item, whose form has nothing
   * saved to compare with and only one way to be kept.
   */
  always?: boolean | undefined;
  /**
   * The item is saved already, and the bar stands for its `extra` alone (the rule editor on a
   * phone): without changes it says there are none instead of calling the item new.
   */
  saved?: boolean | undefined;
  /**
   * An action next to Save that belongs to the editor ("Jetzt auswerten"). With `extraOnPhone`
   * only on a phone, where the editor's own place for it lies far down the page.
   */
  extra?: ReactNode;
  /** Shows `extra` only on a phone. */
  extraOnPhone?: boolean | undefined;
  /** The region's name for screen readers; "Speichern" unless given. */
  label?: string | undefined;
  /**
   * `inline` stands in the flow instead of at the window's edge: for showing several bars at
   * once (the kit's gallery). `form` is the edge bar of an editor whose form is one column of
   * the settings width (alert rule, policy, contact point, report): on a wide screen the bar is
   * as wide as that column and rests on the window's lower edge (final UI run FR-3). Other
   * editors keep the default.
   */
  placement?: "edge" | "form" | "inline" | undefined;
}

/** As far above the window's lower edge the notifications can reach: below it, a bar is in their way. */
const TOASTS_REACH = 200;

/**
 * The room a bar takes at the window's lower edge, as `--save-bar-room` on the root: the
 * notifications stand above it (toast.css), so they never cover Discard and Save. None while the
 * bar stands higher up, right under the content of a page that does not fill the window.
 */
function useBarRoom(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (bar === null) {
      return;
    }
    const root = document.documentElement;
    let published = "";
    const publish = () => {
      const box = bar.getBoundingClientRect();
      const taken = window.innerHeight - box.bottom < TOASTS_REACH && box.height > 0;
      const room = taken ? `${Math.max(0, Math.ceil(window.innerHeight - box.top))}px` : "";
      if (room === published) {
        return;
      }
      published = room;
      if (room === "") {
        root.style.removeProperty("--save-bar-room");
      } else {
        root.style.setProperty("--save-bar-room", room);
      }
    };
    publish();
    // Its own height (a text that wraps), and the page's above it.
    const sizes = typeof ResizeObserver === "undefined" ? null : sizeObserver(publish);
    sizes?.observe(bar);
    if (bar.parentElement !== null) {
      sizes?.observe(bar.parentElement);
    }
    window.addEventListener("resize", publish);
    // At the page's end the bar stands where the page put it, not at the window's edge.
    window.addEventListener("scroll", publish, { capture: true, passive: true });
    return () => {
      sizes?.disconnect();
      window.removeEventListener("resize", publish);
      window.removeEventListener("scroll", publish, { capture: true });
      root.style.removeProperty("--save-bar-room");
    };
  }, [ref]);
}

/** The bar's frame at the window's edge. */
function EdgeBar({
  className,
  label,
  children,
}: {
  className: string;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useBarRoom(ref);
  return (
    <section ref={ref} className={className} aria-label={label}>
      {children}
    </section>
  );
}

/**
 * The bar to save an editor (board Redesign089, frames 4 and 20, D3): it appears at the lower
 * edge as soon as something is changed, says what is changed and offers Discard and Save, and
 * stays at the edge while the page scrolls. On a phone it is the bottom bar across the width,
 * its buttons as large as a finger needs. One bar for every editor; the question before leaving
 * with changes is the page's leave guard (`shell/useLeaveGuard`), not the bar's.
 */
export function SaveBar({
  changes,
  onSave,
  onDiscard,
  saveLabel,
  saving = false,
  saveDisabled = false,
  always = false,
  saved = false,
  extra,
  extraOnPhone = false,
  label,
  placement = "edge",
}: SaveBarProps) {
  const { t } = useI18n();
  if (changes.length === 0 && !always) {
    return null;
  }
  const fields = changes.join(", ");
  const name = label ?? t("common.saveBar.label");
  const content = (
    <>
      <p className="save-bar__text">
        {changes.length === 0
          ? // A new item: nothing changed yet, nothing kept yet (and the bar is not a lone button
            // in a frame on a phone).
            always
            ? t(saved ? "common.saveBar.none" : "common.saveBar.new")
            : null
          : changes.length === 1
            ? t("common.saveBar.one", { fields })
            : t("common.saveBar.many", { count: changes.length, fields })}
      </p>
      <div className="save-bar__actions">
        {extra === undefined || extra === null ? null : (
          <span
            className={extraOnPhone ? "save-bar__extra save-bar__extra--phone" : "save-bar__extra"}
          >
            {extra}
          </span>
        )}
        {onDiscard === undefined || changes.length === 0 ? null : (
          <Button onClick={onDiscard} disabled={saving}>
            {t("common.saveBar.discard")}
          </Button>
        )}
        <Button variant="primary" onClick={onSave} loading={saving} disabled={saveDisabled}>
          {saveLabel ?? t("common.saveBar.save")}
        </Button>
      </div>
    </>
  );
  if (placement === "inline") {
    return (
      <section className="save-bar save-bar--inline" aria-label={name}>
        {content}
      </section>
    );
  }
  return (
    <EdgeBar
      className={placement === "form" ? "save-bar save-bar--form" : "save-bar"}
      label={name}
    >
      {content}
    </EdgeBar>
  );
}

/**
 * The bar at the lower edge with a page's main actions on a phone (board Redesign089, frame 18:
 * "Stummschalten" and "Bearbeiten" under a rule's overview): the phone look of the save bar,
 * without its text; the actions share the width and are as tall as a finger needs. A page shows
 * it only on a phone (`styles/breakpoints`), in place of the same actions in its header. It
 * stands at the window's lower edge also on a page shorter than the window.
 * A `ToolbarMenu` with the rest stands last, beside the wide main action. Without any action (a
 * page's content brings its own, or none) neither the bar nor its room shows.
 */
export function ActionBar({
  label,
  placement = "edge",
  children,
}: {
  /** The region's name for screen readers ("Aktionen"). */
  label: string;
  /** `inline` stands in the flow, for the kit's gallery. */
  placement?: "edge" | "inline" | undefined;
  children: ReactNode;
}) {
  if (placement === "inline") {
    return (
      <section className="save-bar save-bar--actions save-bar--inline" aria-label={label}>
        <div className="save-bar__actions">{children}</div>
      </section>
    );
  }
  return (
    <>
      {/* The bar's room at the page's end, which the fixed bar would cover otherwise. */}
      <div className="save-bar__room" aria-hidden="true" />
      <section className="save-bar save-bar--actions" aria-label={label}>
        <div className="save-bar__actions" data-layout="row" data-layout-part="actions">
          {children}
        </div>
      </section>
    </>
  );
}
