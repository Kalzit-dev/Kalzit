import { Icon } from "../../../../ui/src/components/Icon";
import { Menu, MenuEntries } from "../../../../ui/src/components/Menu";
import { MenuAnchor, MenuTrigger } from "../../../../ui/src/components/MenuAnchor";
import { useMenuButton } from "../../../../ui/src/shell/useMenuButton";
import { MENU_ANCHOR_TEXT } from "./MenuAnchor.spec";
import { menuEntries } from "./menuEntries";
import type { ExampleProps } from "./types";

/** The page MenuAnchor: a workspace card that opens a menu. */
export default function MenuAnchorExample({ locale }: ExampleProps) {
  const text = MENU_ANCHOR_TEXT[locale];
  const menu = useMenuButton();
  return (
    <div className="s-menu-room">
      <MenuAnchor ref={menu.anchorRef}>
        <MenuTrigger menu={menu} className="s-trigger">
          {text.workspace}
          <Icon name="chevronUpDown" />
        </MenuTrigger>
        {menu.open ? (
          <Menu
            ref={menu.menuRef}
            id={menu.menuId}
            label={text.label}
            onKeyDown={menu.onMenuKeyDown}
          >
            <MenuEntries entries={menuEntries(locale)} onChosen={() => menu.closeMenu(true)} />
          </Menu>
        ) : null}
      </MenuAnchor>
    </div>
  );
}
