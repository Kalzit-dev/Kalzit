import { useState } from "react";
import { LegendKey } from "../../../../ui/src/components/LegendKey";
import { LEGEND_TEXT } from "./LegendKey.spec";
import type { ExampleProps } from "./types";

const COUNTS = [12, 3];

/** The page LegendKey: the labels of a graph, the second one hidden at first. */
export default function LegendKeyExample({ locale, values }: ExampleProps) {
  const text = LEGEND_TEXT[locale];
  const [hidden, setHidden] = useState<readonly string[]>(text.names.slice(1));
  return text.names.map((name, index) => {
    const swatch = <span className={`s-mark s-shade-${index + 1}`} />;
    const shared = { swatch, count: COUNTS[index] };
    if (values.kind === "plain") {
      return (
        <LegendKey key={name} {...shared}>
          {name}
        </LegendKey>
      );
    }
    if (values.kind === "select") {
      return (
        <LegendKey key={name} {...shared} onClick={() => undefined}>
          {name}
        </LegendKey>
      );
    }
    const shown = !hidden.includes(name);
    return (
      <LegendKey
        key={name}
        {...shared}
        shown={shown}
        title={text.hide}
        onClick={() =>
          setHidden(shown ? [...hidden, name] : hidden.filter((entry) => entry !== name))
        }
      >
        {name}
      </LegendKey>
    );
  });
}
