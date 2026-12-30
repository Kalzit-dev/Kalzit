import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import type { useMenuButton } from "../shell/useMenuButton";

/*
 * The two halves of a menu button for a place that draws the button itself (the workspace card,
 * the account row, a pin's "more"): `MenuAnchor` is the box the button and its menu belong to,
 * `MenuTrigger` the button. The menu button pattern comes from `useMenuButton`, as in
 * `ToolbarMenu`; a toolbar's icon or worded button with a list of entries is a `ToolbarMenu`.
 */

export interface MenuAnchorProps {
  /** `span` for an anchor inside a line of text or controls; else a `div`. */
  as?: "div" | "span" | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** `menu.anchorRef`: a pointer press outside this box closes the menu. */
  ref?: Ref<HTMLElement> | undefined;
  /** The button, and the `Menu` while it is open (or a portal of it). */
  children: ReactNode;
}

/**
 * The box of a menu button. A `Menu` drawn inside it stands at it (above, as wide as it, unless
 * the place says otherwise); on a phone it opens below, from the end of the box.
 */
export function MenuAnchor({ as = "div", className, ref, children }: MenuAnchorProps) {
  const Box = as as "div";
  return (
    <Box
      className={className === undefined ? "menu-anchor" : `menu-anchor ${className}`}
      ref={ref as Ref<HTMLDivElement> | undefined}
    >
      {children}
    </Box>
  );
}

export interface MenuTriggerProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "aria-haspopup" | "aria-expanded" | "aria-controls" | "onClick" | "onKeyDown"
  > {
  /** The menu button it opens: what `useMenuButton()` returns. */
  menu: Pick<
    ReturnType<typeof useMenuButton>,
    "open" | "menuId" | "buttonRef" | "toggle" | "onButtonKeyDown"
  >;
  /**
   * The look of the place: the button brings none of its own, so the place also brings the
   * 44 px on touch. Without it the button looks like the browser's.
   */
  className?: string | undefined;
  children: ReactNode;
}

/**
 * A button that opens a menu and brings no look: a click opens and closes it, Arrow down and
 * Arrow up open it on the first and the last item, and it says whether the menu is open.
 */
export function MenuTrigger({ menu, children, ...rest }: MenuTriggerProps) {
  return (
    <button
      ref={menu.buttonRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={menu.open}
      aria-controls={menu.open ? menu.menuId : undefined}
      onClick={menu.toggle}
      onKeyDown={menu.onButtonKeyDown}
      {...rest}
    >
      {children}
    </button>
  );
}
