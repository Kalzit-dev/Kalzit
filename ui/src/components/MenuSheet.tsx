import { type KeyboardEvent, useState } from "react";
import { moveInMenu } from "../shell/useMenuButton";
import { Drawer } from "./Drawer";
import { focusables } from "./focus";
import type { IconName } from "./Icon";
import { IconButton } from "./IconButton";
import { MenuEntries, type MenuEntry } from "./Menu";
import "./menuSheet.css";

/**
 * A long menu on a phone (phone audit D4): a framed icon button that opens its entries as a sheet
 * from below instead of a popover that would run past the window. The entries are the kit's menu
 * entries, best in groups (`kind: "group"`); arrow keys, Home, End and letters move between them
 * as in every menu, Tab goes to the sheet's close button and back. The sheet closes with a choice,
 * the X, Escape, Back or a tap beside it, and the focus returns to the button.
 */
export function MenuSheet({
  label,
  icon,
  entries,
  framed = true,
}: {
  /** The button's accessible name, and the sheet's title. */
  label: string;
  /** The icon of the button. */
  icon: IconName;
  /** The menu's entries, best in groups. */
  entries: readonly MenuEntry[];
  /** Without its frame (`false`) in a row of bare icon buttons. */
  framed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      // One tab stop, as a menu has: from any entry on to the close button.
      const sheet = event.currentTarget.closest('[role="dialog"]');
      const first = sheet === null ? undefined : focusables(sheet)[0];
      event.preventDefault();
      event.stopPropagation();
      first?.focus();
    } else if (moveInMenu(event, event.currentTarget)) {
      event.preventDefault();
    }
  }

  return (
    <>
      <IconButton
        framed={framed}
        icon={icon}
        label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <Drawer edge="bottom" title={label} open={open} onClose={close}>
        <div
          role="menu"
          aria-label={label}
          className="menu-sheet"
          // The menu's one tab stop: reached from the close button, it hands the focus on.
          tabIndex={0}
          onFocus={(event) => {
            if (event.target === event.currentTarget) {
              focusables(event.currentTarget)[0]?.focus();
            }
          }}
          onKeyDown={onKeyDown}
        >
          <MenuEntries entries={entries} onChosen={close} />
        </div>
      </Drawer>
    </>
  );
}
