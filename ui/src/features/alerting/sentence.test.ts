import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { checkSentence, conditionWords, ruleSentence, whatText } from "./sentence";

const en = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});
const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("de", key, params ?? {});

describe("a rule as a sentence", () => {
  it("says when it fires, with the duration it must hold", () => {
    expect(
      ruleSentence(de, "de", {
        reduce: { shape: "frame", function: "mean" },
        condition: { op: "gt", value: 400 },
        forSecs: 300,
      }),
    ).toBe("Feuert, wenn der Mittelwert je Reihe größer als 400 ist und das 5 Minuten anhält.");
    expect(
      ruleSentence(en, "en", {
        reduce: { shape: "frame", function: "last" },
        condition: { op: "gt", value: 350 },
        forSecs: 0,
      }),
    ).toBe("Fires when the last value per series is greater than 350.");
  });

  it("names what each shape looks at", () => {
    expect(whatText(de, { shape: "documents", mode: "count" }, "de")).toBe(
      "die Anzahl der Dokumente",
    );
    expect(
      whatText(
        de,
        { shape: "documents", mode: "field", path: "$.queue.depth", function: "max" },
        "de",
      ),
    ).toBe("der größte Wert von $.queue.depth");
    expect(whatText(en, { shape: "graph", count: "paths" }, "en")).toBe(
      `the value “${en("alerting.reduce.graphText", { what: en("alerting.reduce.graph.paths") })}”`,
    );
  });

  it("writes every condition in words, numbers in the language's format", () => {
    expect(conditionWords(de, { op: "lte", value: 1.5 }, "de")).toBe("höchstens 1,5");
    expect(conditionWords(de, { op: "outside", low: 10, high: 20 }, "de")).toBe(
      "außerhalb von 10 bis 20",
    );
    expect(conditionWords(en, { op: "inside", low: 10, high: 20 }, "en")).toBe("between 10 and 20");
  });

  it("says how often it is checked and when it notifies", () => {
    expect(
      checkSentence(de, { intervalSecs: 30, rangeSecs: 600, source: "Sales (SQLite)", forSecs: 0 }),
    ).toBe(
      "Geprüft alle 30 Sekunden über einen Zeitraum von 10 Minuten aus Sales (SQLite); gemeldet wird sofort.",
    );
    expect(
      checkSentence(en, { intervalSecs: 60, rangeSecs: 3600, source: "Sales", forSecs: 300 }),
    ).toContain("notified after 5 minutes.");
  });
});
