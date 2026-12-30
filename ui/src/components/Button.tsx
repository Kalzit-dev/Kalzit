import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { CutText } from "./CutText";
import { Icon, type IconName } from "./Icon";

/**
 * The look of a button (components/button.css):
 * - `primary`: the one main action of a form or dialog, filled with the accent.
 * - `secondary`: every other action, raised with a frame.
 * - `ghost`: quiet actions in rows, cards and toolbars, no fill until hovered.
 * - `danger`: deletes or discards, the danger tint as a fill.
 * - `ghost-danger`: a quiet delete or revoke in a row, its word in the danger tone.
 * - `link`: reads as a link inside running text or a notice ("Warum?", "Rückgängig").
 * - `link-muted`: a side path under or beside the main action ("Use a recovery code"): small muted
 *   text, underlined only under the pointer.
 * - `bar`: no look of its own; a bar of a chart that fills its row's height and takes its look
 *   from the content inside (the time bars of the held graph).
 * - `entry`: one entry of a list in a popover (a property to filter by, a time source): as wide as
 *   the list, its name at the start, cut with an ellipsis where it is too long, and a quieter
 *   fact at the end (`detail`); chosen (`aria-pressed`) it has a quiet fill.
 */
export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "ghost-danger"
  | "link"
  | "link-muted"
  | "bar"
  | "entry";

export type ButtonSize = "medium" | "small";

export interface ButtonLook {
  variant?: ButtonVariant | undefined;
  /** `medium` (default), or `small` in rows and toolbars. */
  size?: ButtonSize | undefined;
  /** As wide as its container (the actions of the pages before the app, phone layouts). */
  block?: boolean | undefined;
  /** Square corners at its end, where a menu button joins it into one control (Save and more). */
  joinedEnd?: boolean | undefined;
  /** Square corners and no frame at its start: the menu half of a joined control (SplitButton). */
  joinedStart?: boolean | undefined;
  /**
   * Shown as on: a quiet fill and more weight, never a color or a frame. `Button` and `IconButton`
   * set it from their own `pressed`, which also says it to screen readers. For quiet and framed
   * buttons (`ghost`, `secondary`).
   */
  pressed?: boolean | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
}

/**
 * The classes for a button's look. For elements the kit does not render itself, such as a
 * router `<Link>` that looks like a button; everything else uses `<Button>` or `<LinkButton>`.
 */
export function buttonClass({
  variant = "secondary",
  size = "medium",
  block = false,
  joinedEnd = false,
  joinedStart = false,
  pressed = false,
  className,
}: ButtonLook = {}): string {
  const classes =
    variant === "link" || variant === "link-muted"
      ? ["link-button", variant === "link-muted" ? "link-button--muted" : null]
      : [
          "button",
          variant === "ghost-danger" ? "button--ghost button--ghost-danger" : `button--${variant}`,
          size === "small" ? "button--small" : null,
          block ? "button--block" : null,
          joinedEnd ? "button--joined-end" : null,
          joinedStart ? "button--joined-start" : null,
          pressed ? "button--pressed" : null,
        ];
  if (className !== undefined && className !== "") {
    classes.push(className);
  }
  return classes.filter((part) => part !== null).join(" ");
}

interface ContentProps {
  /** An icon before the text. */
  icon?: IconName | undefined;
  /** An icon after the text, such as the chevron of a menu named in words. */
  iconEnd?: IconName | undefined;
  /** The leading icon plays its motion once: a change of state the person just caused. */
  playIcon?: boolean | undefined;
  children?: ReactNode;
}

function Content({
  icon,
  iconEnd,
  playIcon = false,
  children,
  detail,
  loading,
  entry = false,
}: ContentProps & { detail?: ReactNode; loading: boolean; entry?: boolean }) {
  // While busy the leading icon turns into the refresh icon, which spins (components.css).
  const lead = loading ? "refresh" : icon;
  return (
    <>
      {lead === undefined ? null : <Icon name={lead} play={playIcon && !loading} />}
      {!entry ? (
        children
      ) : typeof children === "string" ? (
        <CutText className="button__name" text={children} />
      ) : (
        <span className="button__name">{children}</span>
      )}
      {detail === undefined || detail === null ? null : (
        <>
          {/* Keeps text and detail apart in the name ("Steps 2"); the gap draws it. */}
          {entry ? null : " "}
          <span className="button__detail">{detail}</span>
        </>
      )}
      {iconEnd === undefined ? null : <Icon name={iconEnd} />}
    </>
  );
}

export interface ButtonProps
  extends Omit<ButtonLook, "pressed" | "joinedStart">,
    ContentProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> {
  /**
   * Busy with what it started: announced as busy, kept in the tab order, and a click does
   * nothing until it is done. The leading icon spins in the meantime.
   */
  loading?: boolean | undefined;
  /**
   * A button that is on or off (Live, a card it opens beside the page): announced as pressed or
   * not, shown with a quiet fill and more weight. Its words stay the same in both states.
   */
  pressed?: boolean | undefined;
  /**
   * A quieter fact after the text, never cut: how many ("Steps 2"), which range. Part of the
   * button's name.
   */
  detail?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A button in one of the kit's looks. It is `type="button"` unless a form asks for `submit`, so
 * a button in a form never submits it by accident.
 */
export function Button({
  variant,
  size,
  block,
  joinedEnd,
  className,
  icon,
  iconEnd,
  playIcon,
  loading = false,
  pressed,
  detail,
  children,
  type = "button",
  onClick,
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, block, joinedEnd, pressed, className })}
      // The label stays on one line and inside the button (e2e/support/layout-rules.ts). An entry
      // cuts a long name itself, whole in the name's title.
      data-layout={variant === "entry" ? undefined : "one-line"}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      {...rest}
      {...(loading ? { "aria-busy": true, "aria-disabled": true } : {})}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (loading) {
          // A submit button must not submit its form a second time either.
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      <Content
        icon={icon}
        iconEnd={iconEnd}
        playIcon={playIcon}
        detail={detail}
        loading={loading}
        entry={variant === "entry"}
      >
        {children}
      </Content>
    </button>
  );
}

export interface LinkButtonProps
  extends Omit<ButtonLook, "pressed" | "joinedStart">,
    ContentProps,
    Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children"> {
  href: string;
  ref?: Ref<HTMLAnchorElement>;
}

/**
 * A link that looks like a button: it goes somewhere (a download, another site) instead of
 * doing something. Links inside the app use the router's `<Link>` with `buttonClass`.
 */
export function LinkButton({
  variant,
  size,
  block,
  joinedEnd,
  className,
  icon,
  iconEnd,
  playIcon,
  children,
  ref,
  ...rest
}: LinkButtonProps) {
  return (
    <a
      ref={ref}
      className={buttonClass({ variant, size, block, joinedEnd, className })}
      data-layout="one-line"
      {...rest}
    >
      <Content icon={icon} iconEnd={iconEnd} playIcon={playIcon} loading={false}>
        {children}
      </Content>
    </a>
  );
}
