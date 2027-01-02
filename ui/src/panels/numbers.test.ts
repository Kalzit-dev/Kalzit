import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import type { FieldType } from "../api/generated/shapes";
import { formatValue } from "./frame";

/**
 * The cases the server's report PDFs pass too (`server/src/reports/numbers.json`), so a panel and
 * its picture in a report write the same number.
 */
const cases = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../server/src/reports/numbers.json"), "utf8"),
) as { type: FieldType; value: unknown; en: string; de: string }[];

it.each(cases)("writes the $type $value as $en and $de", ({ type, value, en, de }) => {
  expect(formatValue(type, value, "en")).toBe(en);
  expect(formatValue(type, value, "de")).toBe(de);
});
