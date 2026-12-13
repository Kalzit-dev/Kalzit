import { ToolbarMenu } from "../../../../ui/src/components/ToolbarMenu";
import { menuEntries } from "./menuEntries";
import { TOOLBAR_TEXT } from "./ToolbarMenu.spec";
import type { ExampleProps } from "./types";

/** The page ToolbarMenu: a quiet button that opens a menu of actions. */
export default function ToolbarMenuExample({ locale, values }: ExampleProps) {
  const text = TOOLBAR_TEXT[locale];
  return values.appearance === "button" ? (
    <ToolbarMenu
      label={text.create}
      icon="plus"
      text={text.create}
      appearance="button"
      entries={menuEntries(locale)}
    />
  ) : (
    <ToolbarMenu label={text.actions} icon="more" entries={menuEntries(locale)} />
  );
}
