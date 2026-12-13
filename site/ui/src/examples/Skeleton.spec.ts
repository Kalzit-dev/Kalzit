import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [
    {
      id: "variant",
      label: { en: "Variant", de: "Variante" },
      values: [{ value: "lines" }, { value: "panel" }],
      default: "lines",
    },
  ],
  imports: { Skeleton: ["Skeleton"] },
  code: (values) =>
    [
      "<div aria-busy={loading}>",
      `  {loading ? <Skeleton${attrs({ variant: values.variant === "panel" ? "panel" : null })} /> : content}`,
      "</div>",
    ].join("\n"),
};
