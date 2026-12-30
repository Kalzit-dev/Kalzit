import { Button, type ButtonVariant } from "../../../../ui/src/components/Button";
import { BUTTON_WORDS } from "./Button.spec";
import { Case, Cases } from "./Cases";
import type { ExampleProps } from "./types";

const VARIANTS: readonly ButtonVariant[] = [
  "primary",
  "secondary",
  "ghost",
  "danger",
  "ghost-danger",
  "link",
];

const TEXT = { en: { small: "Small" }, de: { small: "Klein" } };

/** The variants of Button side by side, each named by its prop (board UiSite, frame 4). */
export default function ButtonVariants({ locale }: ExampleProps) {
  return (
    <Cases>
      {VARIANTS.map((variant) => (
        <Case key={variant} name={variant}>
          <Button variant={variant}>{BUTTON_WORDS[variant]?.[locale]}</Button>
        </Case>
      ))}
      <Case name='size="small"'>
        <Button size="small">{TEXT[locale].small}</Button>
      </Case>
      <Case name="loading">
        <Button variant="primary" loading>
          {BUTTON_WORDS.primary?.[locale]}
        </Button>
      </Case>
    </Cases>
  );
}
