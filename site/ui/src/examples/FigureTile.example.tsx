import { FigureTile, FigureTiles } from "../../../../ui/src/components/FigureTile";
import { FIGURE_TEXT } from "./FigureTile.spec";
import type { ExampleProps } from "./types";

/** The page FigureTile: a few numbers that sum up the shares above their list. */
export default function FigureTileExample({ locale, values }: ExampleProps) {
  const text = FIGURE_TEXT[locale];
  return (
    <FigureTiles label={text.label}>
      {text.tiles.map((tile) => (
        <FigureTile
          key={tile.label}
          label={tile.label}
          value={tile.value}
          note={values.notes === "on" && tile.note !== "" ? tile.note : undefined}
        />
      ))}
    </FigureTiles>
  );
}
