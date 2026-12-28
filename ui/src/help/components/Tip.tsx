import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { Button } from "../../components/Button";
import { returnWhenRemovedTo } from "../../components/focusReturn";
import { Icon } from "../../components/Icon";
import { useI18n } from "../../i18n/i18n";
import type { TipState } from "../tips";
import "../help.css";

/**
 * A tip from `useTip`: one calm line beside the work, never in the way. It does not take the
 * focus or move what is around it; closing it, or turning all tips off, is one click. With
 * `words` both are worded buttons ("Verstanden", "Keine Tipps mehr") instead of a close icon.
 */
export function Tip({
  tip,
  id,
  after,
  words,
  keyboardOnly = false,
  children,
}: {
  tip: TipState;
  /** For a `TipJump` to it. */
  id?: string;
  /** The `id` of the work it belongs to, which takes the focus when the tip closes. */
  after?: string;
  words?: { dismiss: string; turnOff: string };
  /** A tip about keys only: left out on a touch screen without a keyboard pointer (D10). */
  keyboardOnly?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const { visible } = tip;
  // Its buttons leave with it: the keyboard goes on at the work, not at the top of the page.
  const leave = returnWhenRemovedTo(() =>
    after === undefined ? null : document.getElementById(after),
  );
  const seen = useEffectEvent(() => tip.seen());
  // One below the fold is not used up before the person scrolled to it.
  useEffect(() => {
    const element = box.current;
    if (!visible || element === null) return;
    // One about keys is not drawn on a touch screen, where it never comes into view: seen as well,
    // or it would keep the place from every other tip.
    if (
      typeof IntersectionObserver === "undefined" ||
      getComputedStyle(element).display === "none"
    ) {
      seen();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        seen();
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);
  if (!visible) {
    return null;
  }
  return (
    // A note, not a landmark: it belongs to the work beside it.
    <div
      ref={box}
      id={id}
      // Takes the focus only from `TipJump`.
      tabIndex={id === undefined ? undefined : -1}
      className={keyboardOnly ? "help-tip keyboard-only" : "help-tip"}
      role="note"
      aria-label={t("help.tip.label")}
    >
      <Icon name="help" />
      <p className="help-tip__text">
        <span className="help-tip__lead">{t("help.tip.lead")}</span> {children}
      </p>
      <div className="help-tip__actions">
        {/* Worded, "Verstanden" comes first (board Graph084, frame 25). */}
        {words === undefined ? null : (
          <Button ref={leave} variant="ghost" size="small" onClick={tip.dismiss}>
            {words.dismiss}
          </Button>
        )}
        <Button ref={leave} variant="ghost" size="small" onClick={tip.turnOff}>
          {words?.turnOff ?? t("help.tip.turnOff")}
        </Button>
        {words !== undefined ? null : (
          <Button
            ref={leave}
            variant="ghost"
            size="small"
            className="help-tip__close"
            onClick={tip.dismiss}
            aria-label={t("help.tip.dismiss")}
            title={t("help.tip.dismiss")}
          >
            <Icon name="close" />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The way to a tip that stands below a long piece of work, for the keyboard and screen readers:
 * placed before that piece, out of sight until it has the focus, as the link to the content is.
 */
export function TipJump({
  tip,
  target,
  keyboardOnly = false,
}: {
  tip: TipState;
  /** The tip's `id`. */
  target: string;
  keyboardOnly?: boolean;
}) {
  const { t } = useI18n();
  if (!tip.visible) {
    return null;
  }
  return (
    <div className={keyboardOnly ? "help-tip-jump keyboard-only" : "help-tip-jump"}>
      <Button onClick={() => document.getElementById(target)?.focus()}>{t("help.tip.jump")}</Button>
    </div>
  );
}
