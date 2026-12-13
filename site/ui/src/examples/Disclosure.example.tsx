import { Disclosure } from "../../../../ui/src/components/Disclosure";
import { Field, Input } from "../../../../ui/src/components/Field";
import { DISCLOSURE_TEXT } from "./Disclosure.spec";
import type { ExampleProps } from "./types";

/** The page Disclosure: rarely needed settings of a data source, open on demand. */
export default function DisclosureExample({ locale, values }: ExampleProps) {
  const text = DISCLOSURE_TEXT[locale];
  return (
    // A new key per option value, so "Open" shows it as it first appears.
    <Disclosure key={values.open} summary={text.summary} defaultOpen={values.open === "on"}>
      <Field label={text.timeout}>
        <Input defaultValue="30s" />
      </Field>
      <Field label={text.rows}>
        <Input inputMode="numeric" defaultValue="10000" />
      </Field>
    </Disclosure>
  );
}
