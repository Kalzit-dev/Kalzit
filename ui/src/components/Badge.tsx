import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from "react";
import { Icon, type SmallIconName } from "./Icon";

export type BadgeTone = "neutral" | "quiet" | "outlined" | "danger" | "warning";

interface BadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "className"> {
  /**
   * `neutral` (default) for a fact about the row ("Dieser Browser"); `quiet` for a count or a
   * state that is not the point of the row; `outlined` for a state on a card's title line;
   * `danger` and `warning` only for a state that is a problem (an alert firing, a rule in error),
   * as a tinted fill with its word, never a colored frame. The word carries the meaning: the tint
   * is never the only sign.
   */
  tone?: BadgeTone;
  /** A 12 px icon before the text: only icons with a drawing of their own for 12 px. */
  icon?: SmallIconName | undefined;
  className?: string | undefined;
  children: ReactNode;
}

export interface BadgeButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className"> {
  /**
   * As a `Badge`'s. `quiet` has no fill until it is pointed at: an icon alone, for a state that
   * is as it should be. `outlined` for a badge about a whole record or page, not a state of it.
   */
  tone?: BadgeTone;
  /**
   * `line` (default): as high as the least pointer target. `pad`: a transparent rim that moves
   * nothing, for a badge in a title line. `text`: 24 px high beside text, also on a phone, where
   * an invisible layer around it takes the touch. `control`: as high as the buttons beside it, its
   * words wrap where the room ends.
   */
  target?: "line" | "pad" | "text" | "control";
  /**
   * Only the sign and the word in the tone's color, no fill until it is pointed at or open: a
   * calm note in a header. A long word is cut: give it a `truncate` span.
   */
  bare?: boolean;
  ref?: Ref<HTMLButtonElement>;
  /** An icon, a word, or both. An icon alone needs an `aria-label`. */
  children: ReactNode;
}

/**
 * A badge that opens what it stands for: a panel's alert state with its rules, a number of equal
 * lines that unfold. Give it `aria-haspopup` or `aria-expanded` for what a press does. A chip that
 * filters or can be removed is a `Tag`.
 */
export function BadgeButton({
  tone = "neutral",
  target = "line",
  bare = false,
  ref,
  children,
  ...rest
}: BadgeButtonProps) {
  const classes = [
    "badge badge-button",
    tone === "neutral" ? null : `badge--${tone}`,
    bare ? "badge-button--bare" : null,
    target === "pad" ? "badge-button--pad target-pad" : `badge-button--${target}`,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <button ref={ref} type="button" className={classes} {...rest}>
      {children}
    </button>
  );
}

/** Badges side by side that wrap, as a named list (a team's roles, say). */
export function BadgeList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="badge-list" aria-label={label}>
      {children}
    </ul>
  );
}

/** One entry of a `BadgeList`. */
export function BadgeItem({ children, tone }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <li>
      <Badge tone={tone ?? "neutral"}>{children}</Badge>
    </li>
  );
}

/** A short word or count in a pill. It is text: its words are read where it stands. */
export function Badge({ tone = "neutral", icon, className, children, ...rest }: BadgeProps) {
  const classes = ["badge", tone === "neutral" ? null : `badge--${tone}`, className ?? null]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <span className={classes} {...rest}>
      {icon === undefined ? null : <Icon name={icon} size="small" />}
      {children}
    </span>
  );
}
