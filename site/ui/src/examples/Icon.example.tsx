import { Icon } from "../../../../ui/src/components/Icon";
import { ICON_SAMPLES } from "./Icon.spec";
import type { ExampleProps } from "./types";

/** The page Icon: a few of the kit's icons in the text color, at the chosen size. */
export default function IconExample({ values }: ExampleProps) {
  return (
    <div className="s-row">
      {ICON_SAMPLES.map((name) =>
        values.size === "xl" ? (
          <Icon key={name} name={name} size="xl" />
        ) : (
          <Icon key={name} name={name} />
        ),
      )}
    </div>
  );
}
