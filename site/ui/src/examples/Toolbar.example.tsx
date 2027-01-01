import { Button } from "../../../../ui/src/components/Button";
import { Hint } from "../../../../ui/src/components/Hint";
import { IconButton } from "../../../../ui/src/components/IconButton";
import {
  Toolbar,
  ToolbarDivider,
  ToolbarGroup,
  ToolbarItem,
} from "../../../../ui/src/components/Toolbar";
import { TOOLBAR_ROW_TEXT } from "./Toolbar.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page Toolbar: the row over a query; make the frame narrower and it folds step by step. */
export default function ToolbarExample({ locale }: ExampleProps) {
  const text = TOOLBAR_ROW_TEXT[locale];
  return (
    <Toolbar label={text.label} moreLabel={text.more}>
      <ToolbarGroup>
        <ToolbarItem shrink>
          <Button icon="dataSources">{text.source}</Button>
        </ToolbarItem>
        <ToolbarItem fold={1}>
          <Hint>{text.saved}</Hint>
        </ToolbarItem>
      </ToolbarGroup>
      <ToolbarGroup align="end">
        <ToolbarItem
          fold={2}
          menuEntry={{ key: "history", label: text.history, icon: "history", onSelect: none }}
        >
          <IconButton icon="history" label={text.history} />
        </ToolbarItem>
        <ToolbarItem
          fold={2}
          menuEntry={{ key: "copy", label: text.copy, icon: "copy", onSelect: none }}
        >
          <IconButton icon="copy" label={text.copy} />
        </ToolbarItem>
        <ToolbarDivider />
        <ToolbarItem shortFrom={3}>
          {(short) => <Button>{short ? text.saveShort : text.save}</Button>}
        </ToolbarItem>
        <ToolbarItem>
          <Button variant="primary">{text.run}</Button>
        </ToolbarItem>
      </ToolbarGroup>
    </Toolbar>
  );
}
