import { Menu, MenuEntries } from "../../../../ui/src/components/Menu";
import { MENU_TEXT } from "./Menu.spec";
import { menuEntries } from "./menuEntries";
import type { ExampleProps } from "./types";

/** The page Menu: the menu itself, standing open, with actions, a choice and a danger. */
export default function MenuExample({ locale }: ExampleProps) {
  return (
    <div className="s-menu-room">
      <div className="s-menu-anchor">
        <Menu label={MENU_TEXT[locale].label}>
          <MenuEntries entries={menuEntries(locale)} onChosen={() => undefined} />
        </Menu>
      </div>
    </div>
  );
}
