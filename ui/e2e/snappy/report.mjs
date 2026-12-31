/**
 * Tables from the lines the measurements keep: `node e2e/snappy/report.mjs <folder>` reads every
 * `.jsonl` below the folder and writes Markdown to the standard output: per action and profile the
 * median and the 95th percentile (nearest rank; with fewer than 20 samples that is the largest),
 * then flashing busy marks, layout shifts, requests in series, and what was not measured.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2] ?? "e2e/.output/snappy";
const lines = readdirSync(folder, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".jsonl"))
  .flatMap((name) => readFileSync(join(folder, name), "utf8").trim().split("\n"))
  .filter((line) => line !== "")
  .map((line) => JSON.parse(line));

const rank = (values, share) => {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  return sorted.length === 0 ? null : sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)];
};
const both = (rows, key) => {
  const values = rows.map((row) => row[key] ?? null);
  const middle = rank(values, 0.5);
  return middle === null ? "-" : `${Math.round(middle)} / ${Math.round(rank(values, 0.95))}`;
};
const groups = new Map();
for (const line of lines.filter((line) => line.settled !== undefined)) {
  // What the person waits for: the condition is met and nothing changes any more.
  line.final = line.ready === null ? null : Math.max(line.ready, line.settled ?? 0);
  // Options carry the option's name as their variant; they count together.
  const variant = /^(cold|hovered|warm|first|again)$/.test(line.variant) ? line.variant : "each";
  const key = [line.name, variant, line.profile].join("\u0000");
  groups.set(key, [...(groups.get(key) ?? []), line]);
}
const print = (text) => process.stdout.write(`${text}\n`);

print(
  "| Action | Case | Profile | n | first | ready | final | INP | longest task | shift | series |",
);
print("|---|---|---|---|---|---|---|---|---|---|---|");
for (const [key, rows] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
  const [name, variant, profile] = key.split("\u0000");
  const shift =
    rank(
      rows.map((row) => row.shift),
      0.5,
    ) ?? 0;
  print(
    `| ${name} | ${variant} | ${profile} | ${rows.length} | ${both(rows, "first")} | ${both(rows, "ready")} | ${both(rows, "final")} | ${both(rows, "inp")} | ${both(rows, "longest")} | ${shift.toFixed(3)} | ${rank(
      rows.map((row) => row.series),
      0.5,
    )} |`,
  );
}

print("\n## Busy marks that showed for under 200 ms\n");
const flashes = new Map();
for (const [key, rows] of groups) {
  for (const row of rows) {
    for (const mark of row.busy.filter((one) => one.ms < 200)) {
      const place = [...key.split("\u0000"), mark.what].join(" | ");
      flashes.set(place, [...(flashes.get(place) ?? []), mark.ms]);
    }
  }
}
for (const [place, times] of [...flashes].sort((a, b) => b[1].length - a[1].length)) {
  print(`- ${place}: ${times.length} times, median ${rank(times, 0.5)} ms`);
}

print("\n## Layout shifts over 0.01 (median)\n");
for (const [key, rows] of groups) {
  const shift =
    rank(
      rows.map((row) => row.shift),
      0.5,
    ) ?? 0;
  if (shift > 0.01) {
    const what = [...new Set(rows.flatMap((row) => row.shifted))].slice(0, 6).join("; ");
    print(`- ${key.replaceAll("\u0000", " | ")}: ${shift.toFixed(3)}: ${what}`);
  }
}

print("\n## Requests of one run in the middle (from - to, ms)\n");
for (const [key, rows] of groups) {
  const row = rows[Math.floor(rows.length / 2)];
  if (row.requests.length === 0) continue;
  const list = row.requests.sort((a, b) => a.from - b.from).slice(0, 60);
  print(
    `- ${key.replaceAll("\u0000", " | ")}: ${list.map((one) => `${one.url} ${one.from}-${one.to}`).join(", ")}`,
  );
}

print("\n## Frames while dragging\n");
for (const line of lines.filter((line) => line.frames !== undefined)) {
  print(
    `- ${line.name} ${line.variant} ${line.profile}: p50 ${line.p50.toFixed(0)}, p95 ${line.p95.toFixed(0)}, max ${line.max.toFixed(0)}, over 34 ms ${line.slow} of ${line.frames}, longest task ${line.longest}`,
  );
}

print("\n## Not measured\n");
const failed = new Map();
for (const line of lines.filter((line) => line.failed !== undefined)) {
  const key = `${line.name} | ${line.profile}: ${line.failed}`;
  failed.set(key, (failed.get(key) ?? 0) + 1);
}
for (const [key, count] of failed) print(`- ${key} (${count})`);
