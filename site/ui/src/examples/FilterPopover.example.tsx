import { useState } from "react";
import { FilterPopover } from "../../../../ui/src/components/FilterPopover";
import { Radio, RadioGroup } from "../../../../ui/src/components/Radio";
import { FILTER_POPOVER_TEXT } from "./FilterPopover.spec";
import type { ExampleProps } from "./types";

/** The page FilterPopover: the time range of a list, with what is set in the button. */
export default function FilterPopoverExample({ locale, values }: ExampleProps) {
  const text = FILTER_POPOVER_TEXT[locale];
  const [days, setDays] = useState<"all" | "week" | "month">("week");
  return (
    <FilterPopover label={text.label} value={values.value === "on" ? text[days] : undefined}>
      <RadioGroup label={text.label} hideLabel value={days} onChange={setDays}>
        <Radio value="all" label={text.all} />
        <Radio value="week" label={text.week} />
        <Radio value="month" label={text.month} />
      </RadioGroup>
    </FilterPopover>
  );
}
