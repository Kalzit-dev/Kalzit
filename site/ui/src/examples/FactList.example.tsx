import { FactList } from "../../../../ui/src/components/FactList";
import { FACTS } from "./FactList.spec";
import type { ExampleProps } from "./types";

/** The page FactList: what a query read. */
export default function FactListExample({ locale, values }: ExampleProps) {
  return (
    <FactList
      items={FACTS[locale]}
      columns={values.columns === "stacked" ? "stacked" : "aligned"}
      size={values.size === "medium" ? "medium" : "small"}
    />
  );
}
