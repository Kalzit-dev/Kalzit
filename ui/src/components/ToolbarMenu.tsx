import { type ReactNode, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useFloatingMenu } from "../shell/useFloatingMenu";
import { useMenuButton } from "../shell/useMenuButton";
import { type ButtonSize, buttonClass } from "./Button";
import { Icon, type IconName } from "./Icon";
import { type ShortcutKeys, WithTooltip } from "./IconButton";
import { Menu, MenuEntries, type MenuEntry, MenuHeading } from "./Menu";
import { MenuAnchor } from "./MenuAnchor";
import "./iconButton.css";

/** One entry of a toolbar menu: the kit's menu entry, shared with the context menu. */
export type ToolbarMenuEntry = MenuEntry;

interface ToolbarMenuProps {
  /** The button's accessible name and tooltip. */
  label: string;
  icon: IconName;
  /** Text next to the icon, as on the refresh interval button. */
  text?: ReactNode;
  entries: readonly ToolbarMenuEntry[];
  shortcut?: ShortcutKeys | undefined;
  className?: string | undefined;
  /**
   * `button`: a secondary button showing `text` (the visible name) and a chevron, without a
   * tooltip, for menus a page header or toolbar names in words ("Import", "Sort: Name").
   */
  appearance?: "icon" | "button" | undefined;
  /** The icon button with the frame of the secondary buttons beside it. */
  framed?: boolean | undefined;
  /** The smaller size, beside small buttons. */
  size?: ButtonSize | undefined;
  /** The menu half of a joined control: square and without a frame where the button before it ends. */
  joinedStart?: boolean | undefined;
  /** Something in the menu is set (a filter): shown with a quiet fill. Say what in `label`. */
  active?: boolean | undefined;
  /** A quiet line above the entries that says what they are about ("Saved 6 min ago by you"). */
  header?: ReactNode;
  /** What the button stands for is running: its icon turns (`aria-busy`). */
  busy?: boolean | undefined;
}

/**
 * A quiet icon button that opens a menu, after the menu button pattern: arrow keys, Home and End
 * move, Escape and Tab close, focus returns to the button after a choice. The menu is drawn in
 * the window under the button (above it near the bottom edge), so a toolbar that wraps or
 * scrolls never clips it. It is portaled to the end of the page's main landmark when the button
 * sits in it (else to the end of the body), so its content stays inside a landmark.
 */
export function ToolbarMenu({
  label,
  icon,
  text,
  entries,
  shortcut,
  className,
  appearance = "icon",
  framed = false,
  size,
  joinedStart,
  active,
  header,
  busy = false,
}: ToolbarMenuProps) {
  const headerId = useId();
  const menu = useMenuButton();
  const { open, anchorRef, buttonRef, menuRef, menuId, closeMenu } = menu;
  const onMenuKeyDown = useFloatingMenu(menu);
  // Where the menu is drawn, taken from the button in the event that opens it.
  const [host, setHost] = useState<Element | null>(null);
  const pickHost = (button: HTMLElement) => setHost(button.closest("main") ?? document.body);

  const look =
    appearance === "button"
      ? buttonClass({ variant: "secondary", size, joinedStart, className: "toolbar-menu__button" })
      : buttonClass({
          variant: framed ? "secondary" : "ghost",
          size,
          joinedStart,
          pressed: active,
          className: size === "small" ? "icon-button icon-button--small" : "icon-button",
        });
  const button = (
    <button
      ref={buttonRef}
      type="button"
      className={className === undefined ? look : `${look} ${className}`}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      aria-label={label}
      aria-busy={busy || undefined}
      onClick={(event) => {
        pickHost(event.currentTarget);
        menu.toggle();
      }}
      onKeyDown={(event) => {
        pickHost(event.currentTarget);
        menu.onButtonKeyDown(event);
      }}
    >
      {appearance === "button" ? (
        <>
          {text}
          <Icon name="chevronDown" />
        </>
      ) : (
        <>
          <Icon name={icon} />
          {text === undefined ? null : <span className="icon-button__text">{text}</span>}
        </>
      )}
    </button>
  );

  return (
    <MenuAnchor className="toolbar-menu" ref={anchorRef}>
      {appearance === "button" ? (
        button
      ) : (
        <WithTooltip label={label} shortcut={shortcut}>
          {button}
        </WithTooltip>
      )}
      {open
        ? createPortal(
            <Menu
              ref={menuRef}
              id={menuId}
              label={label}
              className="toolbar-menu__list"
              onKeyDown={onMenuKeyDown}
              {...(header === undefined ? {} : { "aria-describedby": headerId })}
            >
              {header === undefined ? null : <MenuHeading id={headerId}>{header}</MenuHeading>}
              <MenuEntries entries={entries} onChosen={closeMenu} />
            </Menu>,
            host ?? document.body,
          )
        : null}
    </MenuAnchor>
  );
}
