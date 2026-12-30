import { useState } from "react";
import { ChoiceCard, PictureTile } from "../../../../ui/src/components/ChoiceCard";
import { Icon } from "../../../../ui/src/components/Icon";
import { RadioGroup } from "../../../../ui/src/components/Radio";
import { CHOICE_CARD_TEXT } from "./ChoiceCard.spec";
import type { ExampleProps } from "./types";

/** The page ChoiceCard: two ways with a sentence each, or themes chosen by their look. */
export default function ChoiceCardExample({ locale, values }: ExampleProps) {
  const text = CHOICE_CARD_TEXT[locale];
  const [way, setWay] = useState<"passkey" | "app">("passkey");
  const [theme, setTheme] = useState(0);
  if (values.kind === "picture") {
    return (
      <RadioGroup
        label={text.theme}
        columns={3}
        value={String(theme)}
        onChange={(value) => setTheme(Number(value))}
      >
        {text.themes.map((name, index) => (
          <PictureTile
            key={name}
            value={String(index)}
            label={name}
            picture={<span className={`s-picture s-shade-${index + 1}`} />}
          />
        ))}
      </RadioGroup>
    );
  }
  const marked = values.kind === "mark";
  return (
    <RadioGroup label={text.label} value={way} onChange={setWay}>
      <ChoiceCard
        value="passkey"
        label={text.passkey}
        note={text.recommended}
        description={text.passkeyText}
        mark={marked ? <Icon name="passkey" /> : undefined}
      />
      <ChoiceCard
        value="app"
        label={text.app}
        description={text.appText}
        mark={marked ? <Icon name="phone" /> : undefined}
      />
    </RadioGroup>
  );
}
