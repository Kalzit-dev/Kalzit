import { useEffect, useState } from "react";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../../../ui/src/components/ToolbarMenu";
import { KitReady } from "./kit";
import { type Choice, DARK, LIGHT, readChoice, writeChoice } from "./themeChoice";

export interface ThemeMenuText {
  label: string;
  lightGroup: string;
  darkGroup: string;
  names: Readonly<Record<Choice, string>>;
}

/**
 * The theme menu of the header (board UiSite, frame 9): the names from Kalzit, three light
 * variants, three dark ones, high contrast and System, as radio entries of the kit's menu. The
 * choice applies to every live example and to the page's ground, and stays in the browser's
 * storage (no cookie). Without a stored choice, System applies.
 */
export function ThemeMenu({ text }: { text: ThemeMenuText }) {
  const [choice, setChoice] = useState<Choice>(readChoice);

  useEffect(() => {
    const onStorage = () => setChoice(readChoice());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const radio = (value: Choice): ToolbarMenuEntry => ({
    kind: "radio",
    key: value,
    label: text.names[value],
    checked: choice === value,
    onSelect: () => {
      writeChoice(value);
      setChoice(value);
    },
  });

  const entries: ToolbarMenuEntry[] = [
    { kind: "group", key: "light", label: text.lightGroup, entries: LIGHT.map(radio) },
    { kind: "group", key: "dark", label: text.darkGroup, entries: DARK.map(radio) },
    { kind: "separator", key: "separator" },
    radio("contrast"),
    radio("system"),
  ];

  return (
    <KitReady>
      <ToolbarMenu
        appearance="button"
        icon="contrast"
        label={`${text.label}: ${text.names[choice]}`}
        text={text.names[choice]}
        entries={entries}
      />
    </KitReady>
  );
}
