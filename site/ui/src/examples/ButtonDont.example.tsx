import { Button } from "../../../../ui/src/components/Button";
import type { ExampleProps } from "./types";

const TEXT = {
  en: { ok: "OK", save: "Save", test: "Test" },
  de: { ok: "OK", save: "Speichern", test: "Testen" },
};

/** Button, “Don’t”: several primary buttons side by side, and a word that says nothing. */
export default function ButtonDont({ locale }: ExampleProps) {
  const text = TEXT[locale];
  return (
    <>
      <Button variant="primary">{text.ok}</Button>
      <Button variant="primary">{text.save}</Button>
      <Button variant="primary">{text.test}</Button>
    </>
  );
}
