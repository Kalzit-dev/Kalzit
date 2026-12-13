import { Button, type ButtonVariant } from "../../../../ui/src/components/Button";
import type { IconName } from "../../../../ui/src/components/Icon";
import { BUTTON_ICONS, BUTTON_WORDS } from "./Button.spec";
import { type ExampleProps, HOLD } from "./types";

/** The page Button: one button, its props set by the options above the code line. */
export default function ButtonExample({ locale, values }: ExampleProps) {
  const variant = (values.variant ?? "primary") as ButtonVariant;
  const icon = BUTTON_ICONS[variant] as IconName;
  const state = values.state ?? "default";
  return (
    <Button
      variant={variant}
      size={values.size === "small" ? "small" : "medium"}
      icon={values.icon === "start" ? icon : undefined}
      iconEnd={values.icon === "end" ? icon : undefined}
      loading={state === "loading"}
      disabled={state === "disabled"}
      className={state === "hover" ? HOLD.hover : state === "focus" ? HOLD.focus : undefined}
    >
      {BUTTON_WORDS[variant]?.[locale]}
    </Button>
  );
}
