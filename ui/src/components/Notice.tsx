import type { HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type NoticeTone = "info" | "success" | "warning" | "danger";

export interface NoticeProps extends Omit<HTMLAttributes<HTMLDivElement>, "className"> {
  /**
   * `success` for something that worked and stays to be read (a connection test): the success
   * tint and the check; what only says "saved" is a toast.
   * `warning` for something to heed that still works (a check that is turned off): the warning
   * tint and the triangle; `danger` for an error or a risk: the danger tint and the octagon.
   */
  tone?: NoticeTone;
  /**
   * The icon before the text: `info`, for `success` the check, for `warning` the triangle (`warning`), for `danger` the
   * octagon (`alert`) unless given; `null` for none.
   */
  icon?: IconName | null;
  /** The icon plays its motion once (a check after a change the person made). */
  playIcon?: boolean;
  /**
   * One strip from edge to edge instead of a box, for what concerns the whole page (an
   * announcement): square corners, nothing around it. Its text stands on the page's margins: the
   * area around it sets `--space-notice-start` and `--space-notice-end` where they differ.
   */
  strip?: boolean;
  /** Buttons at the end (Undo, Dismiss); they wrap under the text when the notice is narrow. */
  actions?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}

const TONE_ICONS: Readonly<Record<NoticeTone, IconName>> = {
  info: "info",
  success: "check",
  warning: "warning",
  danger: "alert",
};

/**
 * A notice: a tinted fill with an icon, never a colored frame or a bar. It is no live region by
 * itself; a message that appears while the page is open goes into a region that already exists
 * (`FormAlert`, `role="status"` on a wrapper that stays mounted), or passes `role` here when the
 * notice is mounted together with the page.
 */
export function Notice({
  tone = "info",
  icon,
  playIcon = false,
  strip = false,
  actions,
  className,
  children,
  ...rest
}: NoticeProps) {
  const shown = icon === undefined ? TONE_ICONS[tone] : icon;
  const classes = [
    "notice",
    tone === "info" ? null : `notice--${tone}`,
    strip ? "notice--strip" : null,
    actions === undefined ? null : "notice--actions",
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <div className={classes} {...rest}>
      {shown === null ? null : <Icon name={shown} play={playIcon} />}
      <div className="notice__body">
        <div className="notice__text">{children}</div>
      </div>
      {actions}
    </div>
  );
}
