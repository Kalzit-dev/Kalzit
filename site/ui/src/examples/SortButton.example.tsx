import { useEffect, useState } from "react";
import { SortButton, type TableSort } from "../../../../ui/src/components/SortButton";
import { SORT_TEXT } from "./SortButton.spec";
import type { ExampleProps } from "./types";

const NEXT = { none: "ascending", ascending: "descending", descending: "none" } as const;

/** The page SortButton: a column's name that sorts by it; each press goes one further. */
export default function SortButtonExample({ locale, values }: ExampleProps) {
  const chosen = (values.sort ?? "none") as TableSort;
  const [sort, setSort] = useState(chosen);
  useEffect(() => setSort(chosen), [chosen]);
  return (
    <SortButton
      sort={sort}
      mark={values.mark === "chevron" ? "chevron" : "arrow"}
      target="pad"
      onClick={() => setSort(NEXT[sort])}
    >
      {SORT_TEXT[locale].column}
    </SortButton>
  );
}
