import { BackLink } from "../../../../ui/src/components/BackLink";
import { BACK_TEXT } from "./BackLink.spec";
import type { ExampleProps } from "./types";

/** The page BackLink. The example has no other pages, so the link leads to its own start. */
export default function BackLinkExample({ locale }: ExampleProps) {
  return <BackLink link={{ to: "/" }}>{BACK_TEXT[locale].back}</BackLink>;
}
