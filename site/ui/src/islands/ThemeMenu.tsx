import { useEffect, useState } from "react";
import type { IconName } from "../../../../ui/src/components/Icon";
import { ToolbarMenu } from "../../../../ui/src/components/ToolbarMenu";
import { KitReady } from "./kit";
import { CHOICES, type Choice, readChoice, writeChoice } from "./themeChoice";

export interface ThemeMenuText {
  label: string;
  names: Readonly<Record<Choice, string>>;
}

/** The button shows the choice, not the theme it leads to. */
const ICONS: Readonly<Record<Choice, IconName>> = {
  system: "contrast",
  light: "sun",
  dark: "moon",
  contrast: "contrast",
};

/**
 * The theme menu of the header: System, Light, Dark and High contrast as radio entries of the
 * kit's menu. The choice applies to the page and to every live example without a theme of its own,
 * and stays in the browser's storage (no cookie). Without a stored choice, System applies.
 */
export function ThemeMenu({ text }: { text: ThemeMenuText }) {
  const [choice, setChoice] = useState<Choice>(readChoice);

  useEffect(() => {
    const onStorage = () => setChoice(readChoice());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <KitReady>
      <ToolbarMenu
        icon={ICONS[choice]}
        label={`${text.label}: ${text.names[choice]}`}
        entries={CHOICES.map((value) => ({
          kind: "radio" as const,
          key: value,
          label: text.names[value],
          checked: choice === value,
          onSelect: () => {
            writeChoice(value);
            setChoice(value);
          },
        }))}
      />
    </KitReady>
  );
}
