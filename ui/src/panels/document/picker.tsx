import { isRecord } from "../../api/client";
import { TextRows } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";

const ROWS = 6;

function mini({ sample }: MiniInput) {
  const first = sample.documents[0];
  if (!isRecord(first)) return null;
  const rows = Object.entries(first).slice(0, ROWS);
  return (
    <TextRows
      rows={rows.map(([key, value]) => ({
        depth: 0,
        name: key.length,
        value: typeof value === "string" ? value.length : 5,
      }))}
    />
  );
}

export const documentCardEntry: PickerEntry = {
  type: "document",
  group: "documents",
  needs: { documents: true },
  words: "dokumentkarte document card karteikarte steckbrief einzeln record",
  mini,
};
