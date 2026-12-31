import { useState } from "react";
import { Icon } from "../../../../ui/src/components/Icon";
import { RowButton } from "../../../../ui/src/components/RowButton";
import { ROW_BUTTON_TEXT } from "./RowButton.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page RowButton: earlier queries, each a button over the whole row. */
export default function RowButtonExample({ locale, values }: ExampleProps) {
  const text = ROW_BUTTON_TEXT[locale];
  const [chosen, setChosen] = useState("second");
  const off = values.disabled === "on";
  if (values.layout === "entry") {
    return (
      <>
        {(["first", "second"] as const).map((key) => (
          <RowButton
            key={key}
            layout="entry"
            detail={text.count[key]}
            disabled={off && key === "first"}
            pressed={chosen === key}
            onClick={() => setChosen(key)}
          >
            {text[key]}
          </RowButton>
        ))}
        <RowButton layout="entry" tone="danger" onClick={none}>
          <Icon name="trash" />
          <span>{text.remove}</span>
        </RowButton>
      </>
    );
  }
  const layout = values.layout === "stack" ? "stack" : "line";
  return (["first", "second"] as const).map((key) => (
    <RowButton
      key={key}
      layout={layout}
      disabled={off && key === "first"}
      pressed={chosen === key}
      onClick={() => setChosen(key)}
    >
      <span>{text[key]}</span> <span>{text.meta}</span>
    </RowButton>
  ));
}
