import { useRef, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { FilterChip, FilterChipPart, FilterChips } from "../../../../ui/src/components/FilterChip";
import { Hint } from "../../../../ui/src/components/Hint";
import { Popover } from "../../../../ui/src/components/Popover";
import { FILTER_CHIP_TEXT } from "./FilterChip.spec";
import type { ExampleProps } from "./types";

const REGION = ["region", "=", "eu"] as const;
const STATUS = ["status", ">=", "500"] as const;
const TONES = ["plain", "sign", "value"] as const;

/** The page FilterChip: two filters, each part a button that opens the popup. */
export default function FilterChipExample({ locale, values }: ExampleProps) {
  const text = FILTER_CHIP_TEXT[locale];
  const add = useRef<HTMLButtonElement>(null);
  const [filters, setFilters] = useState([REGION, STATUS] as (typeof REGION | typeof STATUS)[]);
  return (
    <>
      <FilterChips label={text.label} afterLast={add}>
        {filters.map((filter) => (
          <Filter
            key={filter[0]}
            filter={filter}
            text={text}
            resting={values.resting === "on" && filter[0] === "region"}
            onRemove={() => setFilters(filters.filter((entry) => entry !== filter))}
          />
        ))}
      </FilterChips>
      <Button
        ref={add}
        variant="ghost"
        size="small"
        icon="plus"
        onClick={() => setFilters([REGION, STATUS])}
      >
        {text.add}
      </Button>
    </>
  );
}

function Filter({
  filter,
  text,
  resting,
  onRemove,
}: {
  filter: readonly [string, string, string];
  text: (typeof FILTER_CHIP_TEXT)["en"];
  resting: boolean;
  onRemove: () => void;
}) {
  const [part, setPart] = useState<number | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <FilterChip removeLabel={text.remove(filter.join(" "))} resting={resting} onRemove={onRemove}>
      {filter.map((word, index) => (
        <FilterChipPart
          key={word}
          ref={part === index ? anchor : undefined}
          tone={TONES[index] ?? "plain"}
          open={part === index}
          onClick={() => setPart(part === index ? null : index)}
        >
          {word}
        </FilterChipPart>
      ))}
      <Popover
        open={part !== null}
        onClose={() => setPart(null)}
        anchorRef={anchor}
        title={text.popup}
        hideTitle
        align="start"
      >
        <Hint>{text.hint}</Hint>
      </Popover>
    </FilterChip>
  );
}
