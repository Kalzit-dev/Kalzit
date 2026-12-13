import { Kbd } from "../../../../ui/src/components/Kbd";
import { KBD_TEXT } from "./Kbd.spec";
import type { ExampleProps } from "./types";

/** The page Kbd: one key named in running text. */
export default function KbdExample({ locale }: ExampleProps) {
  const text = KBD_TEXT[locale];
  const space = locale === "de" ? "" : " ";
  return (
    <p>
      {text.before} <Kbd>Esc</Kbd>
      {space}
      {text.after}
    </p>
  );
}
