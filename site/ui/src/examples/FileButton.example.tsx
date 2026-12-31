import { useState } from "react";
import { FileButton } from "../../../../ui/src/components/FileButton";
import { Hint } from "../../../../ui/src/components/Hint";
import { FILE_BUTTON_TEXT } from "./FileButton.spec";
import type { ExampleProps } from "./types";

/** The page FileButton: a button that opens the browser's file picker, and the chosen name. */
export default function FileButtonExample({ locale, values }: ExampleProps) {
  const text = FILE_BUTTON_TEXT[locale];
  const [name, setName] = useState<string | null>(null);
  return (
    <>
      <FileButton
        accept=".json"
        icon="upload"
        size={values.size === "small" ? "small" : "medium"}
        loading={values.state === "loading"}
        disabled={values.state === "disabled"}
        onFile={(file) => setName(file.name)}
      >
        {text.choose}
      </FileButton>
      <Hint>{name ?? text.none}</Hint>
    </>
  );
}
