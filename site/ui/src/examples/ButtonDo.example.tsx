import { Button } from "../../../../ui/src/components/Button";
import type { ExampleProps } from "./types";

const TEXT = {
  en: { cancel: "Cancel", save: "Save source" },
  de: { cancel: "Abbrechen", save: "Quelle speichern" },
};

/** Button, “Do”: one main action, its word says what happens. */
export default function ButtonDo({ locale }: ExampleProps) {
  const text = TEXT[locale];
  return (
    <>
      <Button>{text.cancel}</Button>
      <Button variant="primary">{text.save}</Button>
    </>
  );
}
