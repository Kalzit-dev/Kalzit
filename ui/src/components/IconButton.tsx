import {
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useId,
} from "react";
import { useI18n } from "../i18n/i18n";
import { type TooltipAnchor, visibleBox } from "../lib/tooltipPlace";
import { Keys } from "../shortcuts/Keys";
import { nameWithShortcut, type ShortcutId, shortcutProps } from "../shortcuts/registry";
import { buttonClass } from "./Button";
import { FloatingTooltip } from "./FloatingTooltip";
import { Icon, type IconName } from "./Icon";
import { useTip } from "./useTip";
import "./iconButton.css";

/**
 * On an element around controls: their tooltips open before them (to the left, into the page)
 * instead of below, as on the dashboard's rail at the window's edge.
 */
export const TIP_SIDE_ATTRIBUTE = "data-tip-side";

/** A shortcut of the registry (shortcuts/builtins.ts), shown as key caps in the tooltip. */
export type ShortcutKeys = ShortcutId;

interface TooltipProps {
  /** The text: the control's name. */
  label: string;
  shortcut?: ShortcutKeys | undefined;
  /** A sentence after the name: why the control does nothing now. */
  detail?: string | undefined;
  children: ReactNode;
  /** Which edge of the control the tooltip lines up with: its end (default) or its start. */
  align?: "start" | "end" | undefined;
}

/**
 * A short tooltip under a control, shown on hover and on keyboard focus, hidden again with
 * Escape (WCAG 1.4.13); `useTip` decides when. It lies above the whole page (FloatingTooltip),
 * so the bar or panel around the control cannot clip it, and it stays inside the viewport. The
 * control carries the same text as its accessible name, so the tooltip is hidden from screen
 * readers; shortcuts reach them through `aria-keyshortcuts`.
 */
export function WithTooltip({ label, shortcut, detail, children, align = "end" }: TooltipProps) {
  const { anchorRef, shown, handlers } = useTip();

  function tipAnchor(): TooltipAnchor | null {
    const anchor = anchorRef.current;
    // A focused control that has scrolled out of view (or under a bar) takes its tooltip along.
    if (anchor === null || visibleBox(anchor) === null) {
      return null;
    }
    const { left, top, right, bottom } = anchor.getBoundingClientRect();
    const before =
      anchor.closest(`[${TIP_SIDE_ATTRIBUTE}]`)?.getAttribute(TIP_SIDE_ATTRIBUTE) === "before";
    return { control: { left, top, right, bottom }, side: before ? "before" : "below", align };
  }

  return (
    // Pointer, focus and Escape only show and hide the tooltip; the control inside takes them.
    <span className="tip-anchor" ref={anchorRef} {...handlers}>
      {children}
      {shown ? (
        <FloatingTooltip className="tip" anchor={tipAnchor}>
          <span>{label}</span>
          {detail === undefined ? null : <span className="tip__detail">{detail}</span>}
          {shortcut === undefined ? null : <Keys id={shortcut} className="tip__keys" />}
        </FloatingTooltip>
      ) : null}
    </span>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /**
   * A kit icon, or a drawing of another set (the icons of a graph's nodes), which hides itself
   * from screen readers (`aria-hidden`).
   */
  icon: IconName | ReactElement;
  /** The accessible name, also the tooltip. */
  label: string;
  /**
   * The shortcut that does the same: shown in the tooltip, and named for assistive technology
   * (`aria-keyshortcuts`, or in the name for keys pressed one after the other).
   */
  shortcut?: ShortcutKeys | undefined;
  /** Text next to the icon (the refresh interval beside the refresh icon). */
  text?: ReactNode;
  /** Which edge the tooltip lines up with: the button's end (default) or its start. */
  tipAlign?: "start" | "end";
  /**
   * `ghost` (default) is quiet, `secondary` has the frame of a row where every control has one,
   * `primary` is the one main action of a box, filled with the accent (Send).
   */
  variant?: "ghost" | "secondary" | "primary";
  /** The older word for `variant="secondary"`; `variant` wins when both are given. */
  framed?: boolean;
  /** `round` for the one main action of a box; everything in a bar is square. */
  shape?: "square" | "round";
  /** `small` for the row under a message, `large` for a target of its own; at least 44 px on touch. */
  size?: "small" | "medium" | "large";
  /** A button that is on or off: announced as pressed, shown with a quiet fill and more weight. */
  pressed?: boolean | undefined;
  /** A sentence after the name, in the tooltip and read as its description (what a key does). */
  detail?: string | undefined;
  /**
   * Why it does nothing now, in place of `detail`. The button stays in the tab order, says the reason after its name
   * and in its tooltip, and a click does nothing.
   */
  disabledReason?: string | undefined;
  /** The icon plays its motion once: a change of state the person just caused (Icon `play`). */
  playIcon?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A button with only an icon (or an icon and a short text) and a tooltip: quiet in a toolbar, or
 * the round main action of a box.
 */
export function IconButton({
  icon,
  label,
  shortcut,
  text,
  tipAlign = "end",
  framed = false,
  variant = framed ? "secondary" : "ghost",
  shape = "square",
  size = "medium",
  pressed,
  detail,
  disabledReason,
  playIcon = false,
  className,
  ref,
  onClick,
  "aria-describedby": describedBy,
  "aria-pressed": ariaPressed,
  ...rest
}: IconButtonProps) {
  const { language } = useI18n();
  const detailId = useId();
  const on = pressed ?? ariaPressed;
  const blocked = disabledReason !== undefined;
  const sentence = disabledReason ?? detail;
  const classes = [
    "icon-button",
    shape === "round" ? "icon-button--round" : null,
    size === "medium" ? null : `icon-button--${size}`,
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <WithTooltip label={label} shortcut={shortcut} detail={sentence} align={tipAlign}>
      <button
        ref={ref}
        type="button"
        className={buttonClass({
          variant,
          size: size === "small" ? "small" : "medium",
          pressed: on === true || on === "true",
          className: classes,
        })}
        aria-label={shortcut === undefined ? label : nameWithShortcut(label, shortcut, language)}
        {...(shortcut === undefined ? {} : shortcutProps(shortcut))}
        {...(on === undefined ? {} : { "aria-pressed": on })}
        {...rest}
        {...(blocked ? { "aria-disabled": true } : {})}
        aria-describedby={
          [describedBy, sentence === undefined ? undefined : detailId].filter(Boolean).join(" ") ||
          undefined
        }
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (blocked) {
            // A submit button must not submit its form either.
            event.preventDefault();
            return;
          }
          onClick?.(event);
        }}
      >
        {typeof icon === "string" ? <Icon name={icon} play={playIcon} /> : icon}
        {text === undefined ? null : <span className="icon-button__text">{text}</span>}
      </button>
      {sentence === undefined ? null : (
        <span id={detailId} className="visually-hidden">
          {sentence}
        </span>
      )}
    </WithTooltip>
  );
}
