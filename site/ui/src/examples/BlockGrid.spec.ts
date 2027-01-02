import { oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const GRID_TEXT = {
  en: { favorites: "Favorites", recents: "Recently used", actions: "Quick actions" },
  de: { favorites: "Favoriten", recents: "Zuletzt verwendet", actions: "Schnellaktionen" },
};

/** Two ways to set out the same three blocks. */
export const LAYOUTS = {
  row: {
    favorites: { x: 0, y: 0, w: 8, h: 4 },
    recents: { x: 8, y: 0, w: 8, h: 4 },
    actions: { x: 16, y: 0, w: 8, h: 4 },
  },
  wide: {
    favorites: { x: 0, y: 0, w: 16, h: 6 },
    recents: { x: 16, y: 0, w: 8, h: 3 },
    actions: { x: 16, y: 3, w: 8, h: 3 },
  },
} as const;

export const spec: ExampleSpec = {
  height: 320,
  align: "stretch",
  options: [
    oneOf(
      "layout",
      { en: "Arrangement", de: "Anordnung" },
      ["row", "side by side", "nebeneinander"],
      ["wide", "one wide", "einer breit"],
    ),
  ],
  imports: { BlockGrid: ["BlockGrid"], StartBlock: ["StartBlock"] },
  code: () =>
    [
      "<BlockGrid items={blocks}>",
      "  {(block) => <StartBlock title={block.title}>…</StartBlock>}",
      "</BlockGrid>",
    ].join("\n"),
};
