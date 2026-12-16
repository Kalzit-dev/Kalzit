#!/usr/bin/env node
/**
 * Updates a list of known violations (`e2e/<spec>.known.json`) from a Playwright run of its spec:
 * the ratchet's messages ("new: ..." and "fixed, remove it from ...", support/layout-rules.ts)
 * are read from the run's JSON report, new entries are added with a reason, fixed ones removed,
 * and the list is written sorted. Used to seed a list when a rule comes and after a fix; the
 * review decides whether an added entry may stay (README.md, "The ratchet").
 *
 *   PLAYWRIGHT_JSON_OUTPUT_NAME=run.json npx playwright test -c e2e/playwright.config.ts \
 *     --reporter=list,json e2e/focus-rings.spec.ts
 *   node e2e/tools/reseed-known.mjs run.json e2e/focus-rings.known.json "seed 2026-12-15 (TG-1)"
 *
 * Only the entries of tests that ran are touched; a test that did not run keeps its entries.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [report, list, prefix] = process.argv.slice(2);
if (report === undefined || list === undefined || prefix === undefined) {
  process.stderr.write("usage: reseed-known.mjs <report.json> <list.json> <reason prefix>\n");
  process.exit(2);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour codes of the terminal
const ansi = /\u001b\[[0-9;]*m/g;
/** nameOf in the rules: `tag.class` or `parent > tag.class`, never a space inside a part. */
const NEW = /^new: (.+) @(\d+) ([a-z-]+) (\S+(?: > \S+)?) \((.*?)\): (.*)$/;
const FIXED = /^fixed, remove it from \S+: (.+) @(\d+) ([a-z-]+) (\S+(?: > \S+)?)$/;

const messages = [];
const walk = (node) => {
  if (Array.isArray(node)) {
    for (const one of node) walk(one);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "message" && typeof value === "string") messages.push(value);
      else walk(value);
    }
  }
};
walk(JSON.parse(readFileSync(report, "utf8")));

const keyOf = (one) => `${one.page} @${one.width} ${one.rule} ${one.element}`;
const known = JSON.parse(readFileSync(list, "utf8"));
const byKey = new Map(known.map((entry) => [keyOf(entry), entry]));
let added = 0;
let removed = 0;
for (const message of messages) {
  for (const raw of message.replace(ansi, "").split("\n")) {
    // The first line of a failure carries the error's name.
    const line = raw.trim().replace(/^Error: /, "");
    const fresh = NEW.exec(line);
    if (fresh !== null) {
      const [, page, width, rule, element, where, detail] = fresh;
      const entry = {
        page,
        width: Number(width),
        rule,
        element,
        reason: `${prefix}; ${detail} (${where})`,
      };
      if (!byKey.has(keyOf(entry))) {
        byKey.set(keyOf(entry), entry);
        added += 1;
      }
      continue;
    }
    const gone = FIXED.exec(line);
    if (gone !== null) {
      const [, page, width, rule, element] = gone;
      if (byKey.delete(keyOf({ page, width: Number(width), rule, element }))) removed += 1;
    }
  }
}
const sorted = [...byKey.values()].sort((a, b) =>
  keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0,
);
writeFileSync(list, `${JSON.stringify(sorted, null, 2)}\n`);
process.stdout.write(`${list}: ${added} added, ${removed} removed, ${sorted.length} entries\n`);
