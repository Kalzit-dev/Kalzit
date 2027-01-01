import type { PickerEntry } from "../picker/entry";

/** Text draws no result, so its picture is always the fixed drawing. */
export const textEntry: PickerEntry = {
  type: "text",
  group: "table",
  needs: {},
  words: "text markdown notiz note überschrift heading beschreibung",
};
