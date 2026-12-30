import {
  ContextMenu,
  useContextMenu,
  withTrigger,
} from "../../../../ui/src/components/ContextMenu";
import { List, Row } from "../../../../ui/src/components/List";
import { CONTEXT_TEXT } from "./ContextMenu.spec";
import { menuEntries } from "./menuEntries";
import type { ExampleProps } from "./types";

/** The page ContextMenu: a row of a list that opens its menu where it is asked for. */
export default function ContextMenuExample({ locale }: ExampleProps) {
  const text = CONTEXT_TEXT[locale];
  const menu = useContextMenu({ title: text.title, entries: menuEntries(locale) });
  return (
    <>
      <List label={text.list}>
        <Row title={text.title} meta={text.meta} interactive {...withTrigger({}, menu.trigger)} />
      </List>
      <ContextMenu {...menu.props} />
    </>
  );
}
