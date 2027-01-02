import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { de, en } from "../../i18n/catalogs";
import { type Language, translate } from "../../i18n/i18n";
import { auditDetails } from "./components/auditDetails";

const SERVER = resolve(import.meta.dirname, "../../../../server/src");

function rustFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? rustFiles(path) : name.endsWith(".rs") ? [path] : [];
  });
}

/** The end of the bracket opened at `start`, past the strings inside it. */
function closing(text: string, start: number): number {
  let depth = 0;
  for (const match of text.slice(start).matchAll(/"(?:[^"\\]|\\.)*"|[([{]|[)\]}]/g)) {
    if (/^[([{]/.test(match[0])) {
      depth += 1;
    } else if (/^[)\]}]/.test(match[0])) {
      depth -= 1;
      if (depth === 0) {
        return start + match.index + 1;
      }
    }
  }
  return text.length;
}

/** The keys of the object in `json!({ ... })`, without the ones of objects inside it. */
function objectKeys(json: string): string[] {
  const keys: string[] = [];
  let depth = 0;
  for (const match of json.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:(?!:))?|[([{]|[)\]}]/g)) {
    if (/^[([{]/.test(match[0])) {
      depth += 1;
    } else if (/^[)\]}]/.test(match[0])) {
      depth -= 1;
    } else if (match[2] !== undefined && depth === 2 && match[1] !== undefined) {
      keys.push(match[1]);
    }
  }
  return keys;
}

/**
 * What the server writes to the audit log as literals: the actions, the kinds of resource and the
 * recorded fields, from the `audit(...)` calls, the `action:` and `summary` of an event and the
 * lists of changed fields. What it builds at run time (`format!("{kind}.saved")`) is not found
 * here; those areas have texts of their own.
 */
function serverAudit() {
  const actions = new Set<string>();
  const resources = new Set<string>();
  const fields = new Set<string>();
  const add = (set: Set<string>, text: string, pattern: RegExp) => {
    for (const match of text.matchAll(pattern)) {
      if (match[1] !== undefined) {
        set.add(match[1]);
      }
    }
  };
  const addKeys = (text: string, pattern: RegExp) => {
    for (const match of text.matchAll(pattern)) {
      const open = match.index + match[0].length - 1;
      for (const key of objectKeys(text.slice(open, closing(text, open)))) {
        fields.add(key);
      }
    }
  };
  for (const file of rustFiles(SERVER)) {
    // Tests write nothing to the log; the recorded answers of the contract tests only look like it.
    if (file.endsWith("_tests.rs") || /[\\/]datasources[\\/]contract[\\/]/.test(file)) {
      continue;
    }
    const text = readFileSync(file, "utf8").split(/#\[cfg\(test\)\]\s*mod \w+ \{/)[0] ?? "";
    add(actions, text, /\baction:\s*"([a-z_]+(?:\.[a-z_]+)+)"/g);
    addKeys(text, /\bsummary\w*\s*=\s*summary\([^;]*?json!\(/g);
    addKeys(text, /\bsummary\w*(?::[^=;{}]*?=|:|\s*=)\s*(?:Some\()?(?:serde_json::)?json!\(/g);
    // A function that builds a summary may work something out before its `json!`.
    for (const fn of text.matchAll(/\bfn \w*summary\w*\([^{]*->\s*(?:serde_json::)?Value\s*\{/g)) {
      const open = fn.index + fn[0].length - 1;
      addKeys(text.slice(open, closing(text, open)), /(?<=^ {4}|= )(?:serde_json::)?json!\(/gm);
    }
    add(fields, text, /\bsummary\w*(?:\.insert\(\s*"|\[\s*")(\w+)"/g);
    add(fields, text, /\b(?:fields|changed|keys)\.push\(\s*"(\w+)"/g);
    for (const call of text.matchAll(/(?<!fn )\b\w*audit\w*\s*\(/g)) {
      const open = call.index + call[0].length - 1;
      const args = text.slice(open, closing(text, open));
      add(actions, args, /"([a-z_]+(?:\.[a-z_]+)+)"/g);
      add(resources, args, /\(\s*"([a-z_]+)"\s*,/g);
      addKeys(args, /json!\(/g);
    }
  }
  // The settings a change names as its resource, not actions.
  actions.delete("signin.unmapped");
  actions.delete("signin.local_password");
  return { actions, resources, fields };
}

describe("audit texts", () => {
  const catalogs: Record<string, Record<string, string>> = { en, de };
  const audit = serverAudit();
  const missing = (prefix: string, names: Iterable<string>) =>
    Object.entries(catalogs).flatMap(([language, catalog]) =>
      [...names]
        .sort()
        .filter((name) => catalog[`${prefix}.${name}`] === undefined)
        .map((name) => `${language}: ${prefix}.${name}`),
    );

  it("name every audit action the server writes, in both languages (UIP-5)", () => {
    // The scan must find the server's actions at all, or this test checks nothing.
    expect(audit.actions.size).toBeGreaterThan(150);
    expect(audit.actions).toContain("datasource.ai_access_changed");
    expect(audit.actions).toContain("user.preferences_updated");
    // The sign-in page's actions, only ever in the server's log, have their texts in its area.
    const own = [...audit.actions].filter((name) => `signInPage.audit.${name}` in en);
    expect(own.length).toBe(8);
    expect(missing("signInPage.audit", own)).toEqual([]);
    expect(
      missing(
        "admin.auditAction",
        [...audit.actions].filter((name) => !own.includes(name)),
      ),
    ).toEqual([]);
  });

  it("name every kind of resource and every recorded field, in both languages (SW-9)", () => {
    expect(audit.fields.size).toBeGreaterThan(200);
    const known = [
      "seenTips",
      "contactPoints",
      "routing",
      "isServerAdmin",
      "resolveByProxy",
      "passwordChanged",
      "escalations",
    ];
    for (const field of known) {
      expect(audit.fields).toContain(field);
    }
    expect(missing("serverAdmin.auditResource", audit.resources)).toEqual([]);
    // Ids, hashes and the browser's name stay in the folded raw list, under their own names.
    const read = [...audit.fields].filter((name) => !/(^id|Ids?|Hash)$|^userAgent$/.test(name));
    expect(missing("serverAdmin.auditField", read)).toEqual([]);
  });
});

describe("audit details", () => {
  const t = (language: Language) => (key: string, params?: Record<string, string | number>) =>
    translate(language, key as never, params);

  it("names the resource and leaves ids, nulls and empty values out of the line (UIP-6)", () => {
    const details = auditDetails(
      t("de"),
      {
        resourceType: "dashboard",
        resourceId: "01a24f53-3885-4a7e-9a52-6f0e1d2c3b4a",
        resourceName: "Umsatz",
        summary: { folderId: null, version: 1, note: "", tags: [] },
      },
      "de",
      "UTC",
    );
    expect(details.about).toBe("Dashboard „Umsatz“");
    expect(details.facts).toEqual(["Version: 1"]);
    expect(details.raw).toEqual(["dashboard 01a24f53-3885-4a7e-9a52-6f0e1d2c3b4a"]);
  });

  it("writes changed keys and roles in words and keeps ids apart", () => {
    const details = auditDetails(
      t("de"),
      {
        resourceType: "datasource",
        resourceId: "ds1",
        summary: {
          kind: "sqlite",
          secrets: [],
          fields: ["path"],
          groups: ["name", "ops"],
          role: "viewer",
          teamId: "t1",
          userId: "01a24f53-3885-4a7e-9a52-6f0e1d2c3b4a",
          readable: true,
          limits: { rows: 10 },
        },
      },
      "de",
      "UTC",
    );
    // A resource the viewer may not see, or one gone since, is named by its kind only.
    expect(details.about).toBe("Datenquelle");
    expect(details.facts).toEqual([
      "Art: sqlite",
      "Felder: Pfad",
      // A list of values stays as recorded, even an item that reads like a field ("name").
      "Gruppen: name, ops",
      "Rolle: Betrachter",
      "KI darf lesen: ja",
    ]);
    expect(details.raw).toEqual([
      "datasource ds1",
      "teamId: t1",
      "userId: 01a24f53-3885-4a7e-9a52-6f0e1d2c3b4a",
      'limits: {"rows":10}',
    ]);
  });

  it("shows times as dates and keeps unknown fields as recorded", () => {
    const details = auditDetails(
      t("en"),
      {
        resourceType: "future_thing",
        resourceId: null,
        summary: { expiresAt: Date.UTC(2026, 11, 7, 9, 30), shiny: "yes" },
      },
      "en",
      "UTC",
    );
    expect(details.about).toBe("future_thing");
    expect(details.facts).toEqual(["Expires: Dec 7, 2026, 9:30 AM", "shiny: yes"]);
    expect(details.raw).toEqual([]);
  });

  it("writes sizes, durations and known fields in words; the browser's name apart", () => {
    const details = auditDetails(
      t("en"),
      {
        resourceType: "alert_silence",
        resourceId: null,
        summary: {
          maxWindowMs: 315_360_000_000,
          sizeBytes: 769,
          externalRecipients: 2,
          importedFrom: "grafana",
          userAgent: "Mozilla/5.0",
        },
      },
      "en",
      "UTC",
    );
    expect(details.about).toBe("Silence");
    expect(details.facts).toEqual([
      "Longest time range: 3,650 days",
      "Size: 769 bytes",
      "External recipients: 2",
      "Imported from: grafana",
    ]);
    expect(details.raw).toEqual(["userAgent: Mozilla/5.0"]);
  });
});
