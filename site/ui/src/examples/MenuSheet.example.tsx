import { MenuSheet } from "../../../../ui/src/components/MenuSheet";
import { MENU_SHEET_TEXT } from "./MenuSheet.spec";
import { menuEntries } from "./menuEntries";
import type { ExampleProps } from "./types";

/** The page MenuSheet: the button that opens a menu as a sheet from below. */
export default function MenuSheetExample({ locale }: ExampleProps) {
  return (
    <MenuSheet
      label={MENU_SHEET_TEXT[locale].label}
      icon="more"
      entries={menuEntries(locale)}
    />
  );
}
