import { type RefObject, useLayoutEffect, useRef } from "react";
import { Icon, type IconName } from "./Icon";
import "./floatingAction.css";

export interface FloatingActionProps {
  /** The words on it, also its name ("To the end"); they may change while it shows. */
  label: string;
  /** Before the words, decorative. */
  icon: IconName;
  /** What it does; most often it is gone right after. */
  onClick: () => void;
  /** Off, it is not there: nothing to see, to reach with Tab or to read out. */
  visible: boolean;
  /**
   * Where a keyboard's focus goes when it leaves while it has it (the field to write in, the end
   * of the text). Needed, since a control that goes away under the focus drops a keyboard user at
   * the start of the page. After a click or a tap the focus is not moved.
   */
  focusAfter: RefObject<HTMLElement | null>;
  /**
   * Where it stands: above the middle of the box it is put in (`bottom-center`, default), or in a
   * line of its own at the end of that box (`line`), where it would else cover what is read.
   */
  placement?: "bottom-center" | "line";
}

/**
 * One action that floats over the text it belongs to ("To the end", board Ask091, K14). Put it
 * into the footer of a reading `Page` (or another positioned box at the lower edge): it stands
 * just above it. It leaves by itself; a keyboard's focus on it then moves to `focusAfter`.
 */
export function FloatingAction({ visible, ...props }: FloatingActionProps) {
  return visible ? <Shown {...props} /> : null;
}

/** The button while it shows, so its going away is an effect of its own. */
function Shown({
  label,
  icon,
  onClick,
  focusAfter,
  placement = "bottom-center",
}: Omit<FloatingActionProps, "visible">) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = ref.current;
    return () => {
      // Runs before the button leaves the page, while it still has the focus. After a click the
      // focus stays where it falls: moving it would open a phone's keyboard, unasked.
      if (button?.matches(":focus-visible")) {
        focusAfter.current?.focus();
      }
    };
  }, [focusAfter]);
  return (
    <button
      ref={ref}
      type="button"
      className={`floating-action floating-action--${placement}`}
      onClick={onClick}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
}
