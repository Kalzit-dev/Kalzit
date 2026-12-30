import { SplitButton } from "../../../../ui/src/components/SplitButton";
import { SPLIT_TEXT } from "./SplitButton.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page SplitButton: Save, with its variants in the menu beside it. */
export default function SplitButtonExample({ locale, values }: ExampleProps) {
  const text = SPLIT_TEXT[locale];
  return (
    <SplitButton
      variant={values.variant === "ghost" ? "ghost" : "secondary"}
      size={values.size === "small" ? "small" : "medium"}
      loading={values.state === "loading"}
      disabled={values.state === "disabled"}
      menuLabel={text.more}
      header={values.header === "on" ? text.header : undefined}
      entries={[
        { key: "as", label: text.saveAs, icon: "copy", onSelect: none },
        { key: "close", label: text.saveClose, icon: "check", onSelect: none },
      ]}
      onClick={none}
    >
      {text.save}
    </SplitButton>
  );
}
