import { ActionTile } from "../../../../ui/src/components/ActionTile";
import { ACTION_TILE_TEXT } from "./ActionTile.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page ActionTile: the visualizations a new panel can start with. */
export default function ActionTileExample({ locale, values }: ExampleProps) {
  const text = ACTION_TILE_TEXT[locale];
  return (
    <div className="s-tiles">
      <ActionTile icon="table" label={text.table} onClick={none} />
      <ActionTile icon="barChart" label={text.bars} onClick={none} />
      <ActionTile
        icon="gauge"
        label={text.gauge}
        disabled={values.disabled === "on"}
        onClick={none}
      />
    </div>
  );
}
