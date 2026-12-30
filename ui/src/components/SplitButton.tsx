import type { ReactNode } from "react";
import { Button, type ButtonProps } from "./Button";
import { WithTooltip } from "./IconButton";
import type { MenuEntry } from "./Menu";
import { ToolbarMenu } from "./ToolbarMenu";
import "./splitButton.css";

export interface SplitButtonProps
  extends Omit<ButtonProps, "variant" | "block" | "joinedEnd" | "className"> {
  /** `secondary` (default) with one frame around both halves, `ghost` for a quiet bar. */
  variant?: "secondary" | "ghost";
  /** The name of the menu half ("More ways to save"). */
  menuLabel: string;
  /** What the menu offers; without any the button stands alone, with its four corners. */
  entries: readonly MenuEntry[];
  /** A quiet line above the menu's entries ("Saved 6 min ago by you"). */
  header?: ReactNode;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
}

/**
 * A button with a menu of its variants beside it, joined into one control: Save with "Save as",
 * Refresh with its interval. Two tab stops with a name each; the menu keeps working while the
 * button is disabled. With only an icon (no children) the button's `aria-label` is its tooltip too.
 */
export function SplitButton({
  variant = "secondary",
  menuLabel,
  entries,
  header,
  className,
  size,
  children,
  ...rest
}: SplitButtonProps) {
  const joined = entries.length > 0;
  const iconOnly = children === undefined;
  const name = rest["aria-label"];
  const main = (
    <Button
      variant={variant}
      size={size}
      joinedEnd={joined}
      className={
        !iconOnly
          ? undefined
          : size === "small"
            ? "icon-button icon-button--small"
            : "icon-button"
      }
      {...rest}
    >
      {children}
    </Button>
  );
  return (
    <span className={className === undefined ? "split-button" : `split-button ${className}`}>
      {iconOnly && name !== undefined ? <WithTooltip label={name}>{main}</WithTooltip> : main}
      {joined ? (
        <ToolbarMenu
          label={menuLabel}
          icon="chevronDown"
          entries={entries}
          header={header}
          framed={variant === "secondary"}
          size={size}
          joinedStart
        />
      ) : null}
    </span>
  );
}
