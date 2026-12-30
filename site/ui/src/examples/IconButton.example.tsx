import type { IconName } from "../../../../ui/src/components/Icon";
import { IconButton } from "../../../../ui/src/components/IconButton";
import { ICON_WORDS } from "./IconButton.spec";
import { type ExampleProps, HOLD } from "./types";

/** The page IconButton: one quiet button with an icon, its tooltip on hover and focus. */
export default function IconButtonExample({ locale, values }: ExampleProps) {
  const icon = (values.icon ?? "edit") as IconName;
  const word = ICON_WORDS[icon]?.[locale] ?? "";
  const state = values.state ?? "default";
  return (
    <IconButton
      icon={icon}
      label={word}
      text={values.text === "on" ? word : undefined}
      disabled={state === "disabled"}
      className={state === "hover" ? HOLD.hover : state === "focus" ? HOLD.focus : undefined}
    />
  );
}
