import { isRecord } from "../../api/client";
import { TextRows } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";

const ROWS = 7;

/** The first documents as the explorer lists them: a line per field, nested ones moved in. */
function mini({ sample }: MiniInput) {
  const rows: { depth: number; name: number; value: number }[] = [];
  const walk = (value: Record<string, unknown>, depth: number) => {
    for (const [key, own] of Object.entries(value)) {
      if (rows.length >= ROWS) return;
      const inner = isRecord(own) && own.$type === undefined ? own : undefined;
      rows.push({
        depth,
        name: key.length,
        value: inner !== undefined ? 0 : typeof own === "string" ? own.length : 4,
      });
      if (inner !== undefined && depth < 2) walk(inner, depth + 1);
    }
  };
  for (const document of sample.documents.slice(0, 3)) {
    if (isRecord(document)) walk(document, 0);
  }
  return rows.length === 0 ? null : <TextRows rows={rows} />;
}

export const documentsEntry: PickerEntry = {
  type: "documents",
  group: "documents",
  needs: { documents: true },
  words: "dokument explorer document json baum tree verschachtelt nested",
  mini,
};
