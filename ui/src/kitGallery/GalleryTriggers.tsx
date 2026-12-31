import { useState } from "react";
import { DialogSearchField, DialogSearchHead } from "../components/DialogSearchHead";
import { DialogTrigger } from "../components/DialogTrigger";
import { DisclosureButton } from "../components/Disclosure";
import { Icon } from "../components/Icon";
import { Menu, MenuEntries, type MenuEntry } from "../components/Menu";
import { MenuAnchor, MenuTrigger } from "../components/MenuAnchor";
import { NavToggle } from "../components/NavToggle";
import { useI18n } from "../i18n/i18n";
import { useMenuButton } from "../shell/useMenuButton";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The tenth part of the gallery: the buttons that bring no look, for a menu and for navigation.
 * Their frame here is the gallery's own, as every place gives its own.
 */

export function Triggers() {
  const g = useGalleryText();
  const { t } = useI18n();
  const menu = useMenuButton();
  const [shown, setShown] = useState(true);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const entries: readonly MenuEntry[] = [
    { key: "alpha", label: g("kitGallery.alpha"), onSelect: () => undefined },
    { key: "beta", label: g("kitGallery.beta"), onSelect: () => undefined },
  ];
  return (
    <Group id="kit-triggers" title={g("kitGallery.triggers")}>
      <Case name="MenuAnchor with MenuTrigger">
        <MenuAnchor ref={menu.anchorRef}>
          <MenuTrigger menu={menu} className="kit-gallery__trigger">
            {g("kitGallery.production")}
            <Icon name="chevronUpDown" />
          </MenuTrigger>
          {menu.open ? (
            <Menu
              ref={menu.menuRef}
              id={menu.menuId}
              label={g("kitGallery.entries")}
              onKeyDown={menu.onMenuKeyDown}
            >
              <MenuEntries entries={entries} onChosen={menu.closeMenu} />
            </Menu>
          ) : null}
        </MenuAnchor>
      </Case>
      <Case name="NavToggle: shown and hidden">
        <NavToggle
          label={g("kitGallery.navigation")}
          expanded={shown}
          className="kit-gallery__trigger"
          onClick={() => setShown(!shown)}
        >
          <Icon name="sidebar" />
        </NavToggle>
      </Case>
      <Case name="DialogTrigger">
        <DialogTrigger className="kit-gallery__trigger" onOpen={() => undefined}>
          <Icon name="search" />
          {g("kitGallery.entries")}
        </DialogTrigger>
      </Case>
      <Case name="DialogSearchHead">
        <div className="kit-gallery__fill">
          <DialogSearchHead
            title={g("kitGallery.entries")}
            titleId="kit-search-head"
            closeLabel={t("common.dialog.close")}
            onClose={() => undefined}
          >
            <DialogSearchField
              label={g("kitGallery.row")}
              value={query}
              onValueChange={setQuery}
              count={query === "" ? undefined : "2"}
            />
          </DialogSearchHead>
        </div>
      </Case>
      <Case name="DisclosureButton: bar">
        <div className="kit-gallery__fill">
          <DisclosureButton
            look="bar"
            title={g("kitGallery.entries")}
            count={2}
            open={open}
            onToggle={setOpen}
          />
        </div>
      </Case>
    </Group>
  );
}
