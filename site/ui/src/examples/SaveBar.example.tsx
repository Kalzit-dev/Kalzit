import { SaveBar } from "../../../../ui/src/components/SaveBar";
import { changed } from "./SaveBar.spec";
import type { ExampleProps } from "./types";

/** The page SaveBar: the bar of an editor with changed fields; without any it stands with `always`. */
export default function SaveBarExample({ locale, values }: ExampleProps) {
  return (
    <SaveBar
      placement="inline"
      always
      changes={changed(values.changes, locale)}
      saving={values.saving === "on"}
      onSave={() => undefined}
      onDiscard={() => undefined}
    />
  );
}
