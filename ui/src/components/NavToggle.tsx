import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

export interface NavToggleProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "title" | "aria-label" | "aria-expanded" | "aria-controls" | "aria-haspopup"
  > {
  /** What it shows and hides: the accessible name ("Sidebar", "Pages under Dashboards"). */
  label: string;
  /** Whether that part is shown now (`aria-expanded`). */
  expanded: boolean;
  /** The id of that part; leave it out while the part is not in the page. */
  controls?: string | undefined;
  /** The part opens as a dialog over the page (the drawer on a phone). */
  dialog?: boolean | undefined;
  /** The tooltip, such as the label or the keys that do the same. */
  hint?: string | undefined;
  /**
   * The look of the place: the button brings none of its own, so the place also brings the
   * 44 px on touch. Without it the button looks like the browser's.
   */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
  /** The icon: the content is not read, the label names the button. */
  children: ReactNode;
}

/**
 * A button that shows and hides navigation: the sidebar, the drawer, the pages of a group. It
 * brings no look. Registry shortcuts go in as `aria-keyshortcuts`.
 */
export function NavToggle({
  label,
  expanded,
  controls,
  dialog = false,
  hint,
  ref,
  children,
  ...rest
}: NavToggleProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-haspopup={dialog ? "dialog" : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      title={hint}
      {...rest}
    >
      {children}
    </button>
  );
}
