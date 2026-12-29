import { describe, expect, it } from "vitest";
import { type Language, type Translate, translate } from "../../../i18n/i18n";
import type { ChatError } from "./api";
import { toolErrorText } from "./toolError";

const words =
  (language: Language): Translate =>
  (key, params) =>
    translate(language, key, params);

/** An error without its details, as the server sends it (docs/api/ai.md). */
function without(
  cause: string,
  code = "datasource_error",
  reason = "ai.error_withheld",
  params: Record<string, string> = {},
): ChatError {
  return { code, message: "server text", reason, params: { cause, ...params } };
}

describe("the text of a failed tool call", () => {
  it.each([
    ["de", "Die Datenquelle hat einen Fehler gemeldet. ", "ausgenommen"],
    ["en", "The data source reported an error. ", "excluded from AI"],
  ] as const)("says it in plain words and keeps the codes apart (%s)", (language, plain, why) => {
    const { text, codes } = toolErrorText(words(language), without("postgres.query_failed"));
    expect(text.startsWith(plain)).toBe(true);
    expect(text).toContain(why);
    expect(text).not.toContain("query_failed");
    expect(text).not.toContain("server text");
    expect(codes).toBe("postgres.query_failed · datasource_error");
  });

  it.each([
    ["de", "Kalzit konnte die Abfrage nicht lesen."],
    ["en", "Kalzit could not read the query."],
  ] as const)("uses the panel's sentence for the cause (%s)", (language, plain) => {
    const { text } = toolErrorText(words(language), without("sql.syntax", "query_rejected"));
    expect(text.startsWith(plain)).toBe(true);
  });

  it.each([
    [
      "de",
      "Die Variable region hat keinen Wert: Für sie gibt es nichts zur Auswahl. ",
      "Die Auswahl der Variable region konnte nicht gelesen werden: Die Datenquelle hat einen Fehler gemeldet. ",
    ],
    [
      "en",
      "The variable region has no value: there is nothing to choose from. ",
      "The options of the variable region could not be read: The data source reported an error. ",
    ],
  ] as const)("names the variable that has no value (%s)", (language, none, failed) => {
    const about = (reason: string, code: string) =>
      toolErrorText(
        words(language),
        without(`${reason}, region`, code, "ai.error_withheld", { name: "region" }),
      ).text;
    expect(about("variables.no_options", "validation").startsWith(none)).toBe(true);
    expect(about("variables.options_failed", "datasource_error").startsWith(failed)).toBe(true);
  });

  it("names a code without a reason once", () => {
    const { text, codes } = toolErrorText(
      words("en"),
      without("query_timeout", "query_timeout", "ai.error_withheld"),
    );
    expect(text).toContain("took too long");
    expect(codes).toBe("query_timeout");
  });

  it("speaks of excluded fields only when some are", () => {
    for (const language of ["de", "en"] as const) {
      const { text } = toolErrorText(
        words(language),
        without("postgres.query_failed", "datasource_error", "ai.error_details_left_out"),
      );
      expect(text).not.toMatch(/ausgenommen|excluded/);
      expect(text).not.toContain("{");
    }
  });

  it("keeps the line Kalzit counted and leaves no gap for what is missing", () => {
    const { text, codes } = toolErrorText(
      words("en"),
      without("file.ndjson_line_invalid", "validation", "ai.error_withheld_at_line", { line: "7" }),
    );
    expect(text).toContain("line 7");
    expect(text).not.toContain("{");
    expect(codes).toBe("file.ndjson_line_invalid · validation");
  });

  it("leaves other errors as they were", () => {
    const t = words("en");
    expect(toolErrorText(t, undefined).text).toBe(t("ai.call.error.generic"));
    expect(toolErrorText(t, { code: "not_found", message: "no panel" })).toEqual({
      text: "no panel",
    });
    expect(
      toolErrorText(t, { code: "x", message: "the text", reason: "nobody.knows_this" }),
    ).toEqual({ text: "the text" });
  });
});
