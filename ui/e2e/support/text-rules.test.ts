import { describe, expect, it } from "vitest";
import { catalogs, type Language } from "./i18n";
import {
  type AllowedText,
  checkTexts,
  type PageText,
  textProblems,
  withoutNames,
} from "./text-rules";

const rules = (text: string, language: Language = "en", mono = false) =>
  textProblems({ text, mono }, language).map((one) => one.rule);

describe("text rules", () => {
  it("finds a message key and a placeholder nobody filled", () => {
    expect(rules("common.undo")).toEqual(["raw-key"]);
    expect(rules("Open {name} now")).toEqual(["placeholder"]);
    // Label names in templates and variables are what the text is about.
    const dollar = "$";
    expect(rules(`Such as {{job}} on ${dollar}{name}`)).toEqual([]);
  });

  it("finds values that are none, in code too", () => {
    expect(rules("Last run: Invalid Date")).toEqual(["bad-value"]);
    expect(rules("NaN %")).toEqual(["bad-value"]);
    expect(rules("Owner: null")).toEqual(["bad-value"]);
    expect(rules("undefined", "en", true)).toEqual(["bad-value"]);
    // JSON has null.
    expect(rules("null", "en", true)).toEqual([]);
    expect(rules("Nullable columns")).toEqual([]);
    expect(rules("Nahe null linear", "de")).toEqual([]);
  });

  it("finds wrong number forms and leaves right ones alone", () => {
    expect(rules("1 rows")).toEqual(["plural"]);
    expect(rules("1 members")).toEqual(["plural"]);
    expect(rules("3 member")).toEqual(["plural"]);
    expect(rules("1 Mitglieder", "de")).toEqual(["plural"]);
    expect(rules("1 Dashboards", "de")).toEqual(["plural"]);
    const right = ["1 row", "11 rows", "1.5 members", "10:01 rows", "1 is enough", "3 rows"];
    expect(right.filter((text) => rules(text).length > 0)).toEqual([]);
    expect(rules("2 Dashboards", "de")).toEqual([]);
  });

  it("finds texts of the other language", () => {
    expect(rules(catalogs.en["common.undo"] ?? "", "de")).toEqual(["language"]);
    expect(rules(catalogs.de["common.undo"] ?? "", "en")).toEqual(["language"]);
    expect(rules("The rows of the last run are gone", "de")).toEqual(["language"]);
    expect(rules("Die Zeilen sind nicht mehr da und das bleibt so", "en")).toEqual(["language"]);
    // A name in the other language inside a sentence of its own is none.
    expect(rules("Das Dashboard The State of the Shop ist offen", "de")).toEqual([]);
  });

  it("leaves out the names people gave their things", () => {
    const names = ["Stand für die Filialen im Norden"];
    const text = withoutNames("Select “Stand für die Filialen im Norden mxxzctktlv3o”", names);
    expect(text).toBe("Select “#”");
    expect(rules(text)).toEqual([]);
    expect(withoutNames("Stand für die Filialen im Norden mxygpyuqsomp – Kalzit", names)).toBe(
      "# – Kalzit",
    );
    const own = "Stand für die Filialen im Norden bearbeiten";
    expect(withoutNames(own, names)).toBe(own);
  });

  it("finds raw codes and server errors outside code", () => {
    expect(rules("State: pending_approval")).toEqual(["raw-code"]);
    expect(rules("State: pendingApproval")).toEqual(["raw-code"]);
    expect(rules("pending_approval", "en", true)).toEqual([]);
    expect(rules("Internal Server Error")).toEqual(["server-error"]);
    // The app's own messages name it.
    expect(rules("Set refId on each query")).toEqual([]);
  });

  it("passes the app's own messages, but for the ones that show braces", () => {
    for (const language of ["en", "de"] as const) {
      const wrong = Object.values(catalogs[language]).filter(
        (text) => !/[{}]/.test(text) && rules(text, language).length > 0,
      );
      expect(wrong).toEqual([]);
    }
  });
});

describe("the allowlist", () => {
  const text: PageText = {
    text: "State: pending_approval",
    mono: false,
    source: "text",
    element: "td",
    ref: 0,
    selectors: [0],
  };
  const allowed: AllowedText[] = [
    { rule: "raw-code", selector: "td", page: /^data$/, reason: "the data's own values" },
  ];

  it("keeps an allowed finding with its reason, and only there", () => {
    expect(checkTexts([text], "data", "en", allowed)[0]?.allowed).toBe("the data's own values");
    expect(checkTexts([text], "home", "en", allowed)[0]?.allowed).toBeUndefined();
    const elsewhere = { ...text, selectors: [] };
    expect(checkTexts([elsewhere], "data", "en", allowed)[0]?.allowed).toBeUndefined();
  });

  it("names the same fault once per page", () => {
    expect(checkTexts([text, text], "home", "en", [])).toHaveLength(1);
  });
});
