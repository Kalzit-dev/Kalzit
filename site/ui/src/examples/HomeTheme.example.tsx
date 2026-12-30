import { type ChangeEvent, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { Switch } from "../../../../ui/src/components/Switch";
import type { ExampleProps } from "./types";

const TEXT = {
  en: { save: "Save", on: "On" },
  de: { save: "Speichern", on: "An" },
};

/** The start page's card "Themes": the same two components, one frame per theme. */
export default function HomeTheme({ locale }: ExampleProps) {
  const text = TEXT[locale];
  const [on, setOn] = useState(true);
  return (
    <>
      <Button variant="primary" size="small">
        {text.save}
      </Button>
      <Switch
        checked={on}
        onChange={(event: ChangeEvent<HTMLInputElement>) => setOn(event.target.checked)}
        aria-label={text.on}
      />
    </>
  );
}
