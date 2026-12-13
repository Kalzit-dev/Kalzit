import { FormAlert } from "../../../../ui/src/components/FormAlert";
import { FORM_ALERT_TEXT } from "./FormAlert.spec";
import type { ExampleProps } from "./types";

/** The page FormAlert: the region stays; the message shows in it when there is one. */
export default function FormAlertExample({ locale, values }: ExampleProps) {
  return <FormAlert>{values.message === "on" ? FORM_ALERT_TEXT[locale] : null}</FormAlert>;
}
