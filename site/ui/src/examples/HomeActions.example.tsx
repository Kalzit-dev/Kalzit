import { Button } from "../../../../ui/src/components/Button";
import { IconButton } from "../../../../ui/src/components/IconButton";
import { ToolbarMenu } from "../../../../ui/src/components/ToolbarMenu";
import type { ExampleProps } from "./types";

const TEXT = {
  en: { save: "Save", cancel: "Cancel", more: "More", duplicate: "Duplicate", remove: "Delete" },
  de: {
    save: "Speichern",
    cancel: "Abbrechen",
    more: "Mehr",
    duplicate: "Duplizieren",
    remove: "Löschen",
  },
};

/** The start page's card "Actions": Button, IconButton and ToolbarMenu. */
export default function HomeActions({ locale }: ExampleProps) {
  const text = TEXT[locale];
  return (
    <>
      <Button variant="primary">{text.save}</Button>
      <Button>{text.cancel}</Button>
      <ToolbarMenu
        appearance="button"
        icon="more"
        label={text.more}
        text={text.more}
        entries={[
          { key: "duplicate", label: text.duplicate, icon: "copy", onSelect: () => {} },
          { key: "delete", label: text.remove, icon: "trash", danger: true, onSelect: () => {} },
        ]}
      />
      <IconButton icon="trash" label={text.remove} />
    </>
  );
}
