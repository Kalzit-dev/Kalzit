import { Icon, type IconName } from "./Icon";
import "./floatingAction.css";

export interface FloatingActionProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  /** Off, it is not there: nothing to see, to reach with Tab or to read out. */
  visible: boolean;
  /** Where it stands: above the middle of the box it is put in. */
  placement?: "bottom-center";
}

/**
 * One action that floats over the text it belongs to ("To the end", board Ask091, K14). Put it
 * into the footer of a reading `Page` (or another positioned box at the lower edge): it stands
 * just above it. What it does moves the focus on where that matters, since it leaves by itself.
 */
export function FloatingAction({
  label,
  icon,
  onClick,
  visible,
  placement = "bottom-center",
}: FloatingActionProps) {
  if (!visible) {
    return null;
  }
  return (
    <button
      type="button"
      className={`floating-action floating-action--${placement}`}
      onClick={onClick}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
}
