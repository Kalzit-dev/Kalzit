import { Badge } from "../../../../ui/src/components/Badge";
import { Card } from "../../../../ui/src/components/Card";
import { CARD_TEXT } from "./Card.spec";
import type { ExampleProps } from "./types";

/** The page Card: a group of settings with its title and state. */
export default function CardExample({ locale, values }: ExampleProps) {
  const text = CARD_TEXT[locale];
  return (
    <Card
      title={text.title}
      headerEnd={values.headerEnd === "on" ? <Badge tone="quiet">{text.state}</Badge> : undefined}
      padded
    >
      <p>{text.text}</p>
    </Card>
  );
}
