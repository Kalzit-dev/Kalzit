import { useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { Composer } from "../../../../ui/src/components/Composer";
import { COMPOSER_TEXT } from "./Composer.spec";
import type { ExampleProps } from "./types";

/** The page Composer: a question to the data; sending only empties the field here. */
export default function ComposerExample({ locale, values }: ExampleProps) {
  const text = COMPOSER_TEXT[locale];
  const [question, setQuestion] = useState("");
  return (
    <Composer
      label={text.label}
      value={question}
      onChange={setQuestion}
      onSubmit={() => setQuestion("")}
      onStop={() => undefined}
      placeholder={text.placeholder}
      submitLabel={text.send}
      stopLabel={text.stop}
      note={values.state === "blocked" ? undefined : text.note}
      busy={values.state === "busy"}
      disabledReason={values.state === "blocked" ? text.limit : undefined}
      controls={
        <Button variant="ghost" size="small" icon="dataSources">
          {text.source}
        </Button>
      }
      footerStart={text.footer}
    />
  );
}
