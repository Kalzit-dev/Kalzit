import type { ExampleSpec } from "./types";

export const MENU_ANCHOR_TEXT = {
  en: { workspace: "Production", label: "Workspaces" },
  de: { workspace: "Produktion", label: "Arbeitsbereiche" },
};

/** The kit draws the menu over its button, on a phone under it; the room holds both. */
export const spec: ExampleSpec = {
  height: 400,
  align: "start",
  imports: {
    MenuAnchor: ["MenuAnchor", "MenuTrigger"],
    Menu: ["Menu", "MenuEntries"],
  },
  code: (_values, locale) => {
    const text = MENU_ANCHOR_TEXT[locale];
    return [
      "const menu = useMenuButton();",
      "",
      "<MenuAnchor ref={menu.anchorRef}>",
      `  <MenuTrigger menu={menu} className="workspace-card">${text.workspace}</MenuTrigger>`,
      "  {menu.open ? (",
      `    <Menu ref={menu.menuRef} id={menu.menuId} label="${text.label}" onKeyDown={menu.onMenuKeyDown}>`,
      "      <MenuEntries entries={entries} onChosen={() => menu.closeMenu(true)} />",
      "    </Menu>",
      "  ) : null}",
      "</MenuAnchor>",
    ].join("\n");
  },
};
