import { BlockGrid } from "../../../../ui/src/components/BlockGrid";
import { StartBlock } from "../../../../ui/src/components/StartBlock";
import { GRID_TEXT, LAYOUTS } from "./BlockGrid.spec";
import type { ExampleProps } from "./types";

const IDS = ["favorites", "recents", "actions"] as const;

/** The page BlockGrid: three blocks in their cells, one column on a phone. */
export default function BlockGridExample({ locale, values }: ExampleProps) {
  const places = values.layout === "wide" ? LAYOUTS.wide : LAYOUTS.row;
  return (
    <BlockGrid items={IDS.map((id) => ({ id, grid: places[id] }))}>
      {({ id, grid }) => (
        <StartBlock title={GRID_TEXT[locale][id]} padded>
          {grid.w} × {grid.h}
        </StartBlock>
      )}
    </BlockGrid>
  );
}
