import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Check, Finding, Severity } from "../support/audit";
import { SWEEP_STATES } from "../support/glitch-states";
import type { NotOpenedState } from "../support/glitches";
import { type Known, PHONE_WIDTHS, type Seen } from "../support/layout-rules";
import { LAYOUT_PAGES } from "../support/pages";
import { appRoutes, matchesRoute } from "../support/routes";
import { limitsOf } from "../support/sweep-limits";
import {
  absent,
  type GuardList,
  guardGaps,
  type Line,
  type Retry,
  retryLines,
} from "../support/sweep-seen";
import { ALL_PAGES, asked, HANDBOOK, pagesByAddress } from "./more-pages";

/** Where the sweep writes: results per run, the screenshots and the report. */
export const SWEEP_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  ".output",
  "ui-sweep",
);

export interface Variant {
  theme: "light" | "dark";
  language: "de" | "en";
  width: number;
  height: number;
}

export const variantName = (v: Variant) => `${v.theme}-${v.language}-${v.width}`;

/** Something the sweep should have looked at and did not. */
export interface Unseen {
  what: string;
  reason: string;
}

export interface PageResult {
  page: string;
  /** The address the page was opened at and the one it ended on, without the server. */
  path: string;
  url: string;
  /** The screenshot, relative to the report. */
  shot?: string;
  /** The picture ends before the page does; the checks read the whole page. */
  cut?: boolean;
  /** What of the page was not looked at; the report fails on it. */
  unseen?: Unseen[];
  /** The looks before this one that did not work out. */
  retried?: Retry[];
  ms: number;
  findings: Finding[];
}

export interface VariantResult {
  variant: Variant;
  started: number;
  ended: number;
  /** The sign-ins that took more than one look. */
  signIns: readonly Retry[];
  pages: PageResult[];
}

/** A walk over the pages as someone else or under other server answers (answers.sweep.ts). */
export interface WalkResult {
  run: string;
  started: number;
  ended: number;
  signIns: readonly Retry[];
  pages: PageResult[];
}

/** Which engine looked; what it cannot tell is in support/sweep-limits.ts. */
export interface EngineFile {
  browser: string;
  version: string;
}

/** What a page guard wrote down in the sweep (`guardVerdict`, support/guard-pages.ts). */
interface GuardFile {
  guard: string;
  run: string;
  page: string;
  widths: number[];
  language: string;
  unexpected: Seen[];
  fixed: Known[];
  notOpened: NotOpenedState[];
}

const RANK: Record<Severity, number> = { broken: 0, off: 1, polish: 2 };
const TITLE: Record<Severity, string> = {
  broken: "Broken",
  off: "Clearly off",
  polish: "Polish",
};

/** One finding of a page, joined across the variants it shows in. */
interface Joined {
  page: string;
  check: Check;
  severity: Severity;
  element: string;
  kind: string;
  label: string;
  allowed?: string;
  /** Per variant: the measured values and where the element is in that variant's screenshot. */
  seen: { variant: string; detail: string; shot?: string; rect?: Finding["rect"] }[];
}

/** Every JSON file of a folder of the sweep; none when the folder is not there. */
function readFolder<T>(folder: string, root = SWEEP_DIR): T[] {
  const dir = join(root, folder);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as T);
}

function readResults(): VariantResult[] {
  return readFolder<VariantResult>("results").sort((a, b) =>
    variantName(a.variant).localeCompare(variantName(b.variant)),
  );
}

function join_(results: VariantResult[]): Joined[] {
  const joined = new Map<string, Joined>();
  for (const result of results) {
    for (const page of result.pages) {
      for (const finding of page.findings) {
        const key = [page.page, finding.check, finding.element, finding.kind].join("|");
        let entry = joined.get(key);
        if (entry === undefined) {
          entry = {
            page: page.page,
            check: finding.check,
            severity: finding.severity,
            element: finding.element,
            kind: finding.kind,
            label: finding.label,
            seen: [],
          };
          if (finding.allowed !== undefined) {
            entry.allowed = finding.allowed;
          }
          joined.set(key, entry);
        }
        if (RANK[finding.severity] < RANK[entry.severity]) {
          entry.severity = finding.severity;
        }
        const variant = variantName(result.variant);
        // One line per variant: a list of twenty cut cells is one finding.
        if (!entry.seen.some((seen) => seen.variant === variant)) {
          entry.seen.push({
            variant,
            detail: finding.detail,
            ...(page.shot === undefined ? {} : { shot: page.shot }),
            ...(finding.rect === undefined ? {} : { rect: finding.rect }),
          });
        }
      }
    }
  }
  return shared([...joined.values()]).sort(
    (a, b) =>
      a.page.localeCompare(b.page) ||
      RANK[a.severity] - RANK[b.severity] ||
      a.check.localeCompare(b.check) ||
      a.element.localeCompare(b.element),
  );
}

/** Where findings of the shell and of shared components go: one entry instead of one per page. */
export const SHARED = "(shared) shell and components on many pages";
const SHARED_FROM = 6;

/**
 * The same element with the same fault on many pages is one finding of the shell or of a shared
 * component: it moves to SHARED, with the number of pages in its label.
 */
function shared(findings: Joined[]): Joined[] {
  const groups = new Map<string, Joined[]>();
  for (const finding of findings) {
    const key = [finding.check, finding.element, finding.kind].join("|");
    groups.set(key, [...(groups.get(key) ?? []), finding]);
  }
  return [...groups.values()].flatMap((group) => {
    const first = group[0];
    if (first === undefined || group.length < SHARED_FROM) {
      return group;
    }
    const seen: Joined["seen"] = [];
    for (const finding of group) {
      for (const entry of finding.seen) {
        if (!seen.some((other) => other.variant === entry.variant)) {
          seen.push(entry);
        }
      }
    }
    const severity = group.map((finding) => finding.severity).sort((a, b) => RANK[a] - RANK[b])[0];
    return [
      {
        ...first,
        page: SHARED,
        severity: severity ?? first.severity,
        label: `${first.label} (on ${group.length} pages, such as ${group
          .slice(0, 3)
          .map((finding) => finding.page)
          .join(", ")})`,
        seen,
      },
    ];
  });
}

/** "all" or the variants in short, such as "dark, 390 px" when both languages show it. */
function where(seen: Joined["seen"], all: string[]): string {
  const names = seen.map((s) => s.variant);
  if (names.length === all.length) {
    return "all";
  }
  const parts = names.map((name) => name.split("-") as [string, string, string]);
  const axis = (index: 0 | 1 | 2) => [...new Set(parts.map((p) => p[index]))];
  const total = (index: 0 | 1 | 2) => new Set(all.map((name) => name.split("-")[index])).size;
  const themes = axis(0);
  const languages = axis(1);
  const widths = axis(2);
  // Only a full product of its axes reads as "dark, 390 px"; anything else is listed.
  if (themes.length * languages.length * widths.length !== names.length) {
    return names.join(", ");
  }
  const said = [
    themes.length === total(0) ? "" : themes.join("/"),
    languages.length === total(1) ? "" : languages.join("/"),
    widths.length === total(2) ? "" : `${widths.join("/")} px`,
  ].filter((part) => part !== "");
  return said.join(", ");
}

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/**
 * The routes that were seen: a page was looked at and ended there, or its address led on to the
 * page that was. A page that hung, or stood for another one, reaches nothing.
 */
function coverage(results: VariantResult[]) {
  const seen = results.flatMap((one) => one.pages).filter((page) => page.unseen === undefined);
  const visited = [...new Set(seen.flatMap((page) => [page.path, page.url]))];
  const routes = appRoutes().filter((route) => !route.redirectOnly);
  const patterns = [...new Set(routes.map((route) => route.pattern))];
  const reached = patterns.filter((pattern) => visited.some((url) => matchesRoute(pattern, url)));
  const missed = patterns.filter((pattern) => !reached.includes(pattern));
  return { patterns, reached, missed };
}

function markdown(results: VariantResult[], findings: Joined[], wallMs: number): string {
  const all = results.map((r) => variantName(r.variant));
  const open = findings.filter((f) => f.allowed === undefined);
  const pages = [...new Set(results.flatMap((r) => r.pages.map((p) => p.page)))];
  const cover = coverage(results);
  const lines: string[] = [
    "# UI sweep",
    "",
    `${pages.length} pages x ${all.length} variants (${all.join(", ")}), ${results.reduce((n, r) => n + r.pages.length, 0)} page views in ${(wallMs / 60_000).toFixed(1)} min.`,
    `Routes: ${cover.reached.length} of ${cover.patterns.length} reached${cover.missed.length === 0 ? "" : `; not reached: ${cover.missed.map((m) => `\`${m}\``).join(", ")}`}.`,
    "",
    "| Check | Broken | Clearly off | Polish | Allowed |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const check of [...new Set(findings.map((f) => f.check))].sort()) {
    const of = (severity: Severity) =>
      open.filter((f) => f.check === check && f.severity === severity).length;
    const allowed = findings.filter((f) => f.check === check && f.allowed !== undefined).length;
    lines.push(`| ${check} | ${of("broken")} | ${of("off")} | ${of("polish")} | ${allowed} |`);
  }
  lines.push("");
  for (const page of [...new Set(open.map((f) => f.page))]) {
    lines.push(`## ${page}`, "");
    for (const severity of ["broken", "off", "polish"] as const) {
      const list = open.filter((f) => f.page === page && f.severity === severity);
      if (list.length === 0) {
        continue;
      }
      lines.push(`**${TITLE[severity]}**`, "");
      for (const f of list) {
        const label = f.label === "" ? "" : ` "${cell(f.label)}"`;
        lines.push(
          `- ${f.check}: \`${cell(f.element)}\`${label}: ${cell(f.kind)} (${cell(f.seen[0]?.detail ?? "")}) [${where(f.seen, all)}]`,
        );
      }
      lines.push("");
    }
  }
  const allowed = findings.filter((f) => f.allowed !== undefined);
  if (allowed.length > 0) {
    lines.push("## Allowed", "");
    const reasons = new Map<string, Joined[]>();
    for (const f of allowed) {
      reasons.set(f.allowed ?? "", [...(reasons.get(f.allowed ?? "") ?? []), f]);
    }
    for (const [reason, list] of reasons) {
      lines.push(
        `- ${list[0]?.check}: ${list.length} findings on ${new Set(list.map((f) => f.page)).size} pages: ${reason}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

const STYLE = `
:root { color-scheme: light dark; font: 14px/1.5 system-ui, sans-serif; }
body { margin: 0 auto; max-width: 1100px; padding: 24px; }
h1 { font-size: 22px; } h2 { font-size: 17px; margin-top: 40px; border-top: 1px solid #8884; padding-top: 16px; }
h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; opacity: .7; }
table { border-collapse: collapse; } td, th { padding: 2px 12px 2px 0; text-align: right; } td:first-child, th:first-child { text-align: left; }
details { border: 1px solid #8884; border-radius: 7px; margin: 6px 0; padding: 6px 10px; }
summary { cursor: pointer; } code { font-size: 12px; }
.where { opacity: .7; } .detail { margin: 6px 0; font-size: 13px; }
.crop { position: relative; overflow: hidden; border: 1px solid #8886; border-radius: 4px; background: #8881; margin: 8px 0; }
.crop img { position: absolute; max-width: none; } .crop i { position: absolute; border: 2px solid #e5484d; box-sizing: border-box; }
nav a { margin-right: 12px; white-space: nowrap; display: inline-block; }
`;

/** A cut of the screenshot around the element, with its box marked. */
function crop(shot: string, rect: NonNullable<Finding["rect"]>, width: number): string {
  const view = { width: Math.min(width, 720), height: 220 };
  const left = Math.max(0, Math.min(rect.x + rect.width / 2 - view.width / 2, width - view.width));
  const top = Math.max(0, rect.y + rect.height / 2 - view.height / 2);
  const box = `left:${rect.x - left}px;top:${rect.y - top}px;width:${Math.max(rect.width, 4)}px;height:${Math.max(rect.height, 4)}px`;
  return `<div class="crop" style="width:${view.width}px;height:${view.height}px"><img loading="lazy" src="${escapeHtml(shot)}" style="left:${-left}px;top:${-top}px;width:${width}px" alt=""><i style="${box}"></i></div>`;
}

function html(results: VariantResult[], findings: Joined[], wallMs: number): string {
  const all = results.map((r) => variantName(r.variant));
  const open = findings.filter((f) => f.allowed === undefined);
  const pages = [...new Set(results.flatMap((r) => r.pages.map((p) => p.page)))];
  const id = (page: string) => `p-${page.replace(/[^a-z0-9]+/gi, "-")}`;
  const out: string[] = [
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Kalzit UI sweep</title><style>${STYLE}</style>`,
    "<h1>Kalzit UI sweep</h1>",
    `<p>${pages.length} pages x ${all.length} variants, ${(wallMs / 60_000).toFixed(1)} min. ${open.length} findings (${open.filter((f) => f.severity === "broken").length} broken, ${open.filter((f) => f.severity === "off").length} clearly off, ${open.filter((f) => f.severity === "polish").length} polish), ${findings.length - open.length} allowed.</p>`,
    "<nav>",
    ...[SHARED, ...pages].map((page) => {
      const count = open.filter((f) => f.page === page).length;
      return `<a href="#${id(page)}">${escapeHtml(page)} (${count})</a>`;
    }),
    "</nav>",
  ];
  for (const page of [SHARED, ...pages]) {
    out.push(`<h2 id="${id(page)}">${escapeHtml(page)}</h2>`);
    const shots = results
      .map((r) => ({
        variant: variantName(r.variant),
        shot: r.pages.find((p) => p.page === page)?.shot,
      }))
      .filter((s) => s.shot !== undefined);
    out.push(
      `<p class="where">Screenshots: ${shots.map((s) => `<a href="${escapeHtml(s.shot ?? "")}">${s.variant}</a>`).join(" ")}</p>`,
    );
    for (const severity of ["broken", "off", "polish"] as const) {
      const list = open.filter((f) => f.page === page && f.severity === severity);
      if (list.length === 0) {
        continue;
      }
      out.push(`<h3>${TITLE[severity]}</h3>`);
      for (const f of list) {
        const example = f.seen.find((s) => s.rect !== undefined && s.shot !== undefined);
        const width = Number(example?.variant.split("-")[2] ?? 0);
        out.push(
          `<details><summary><b>${f.check}</b> ${escapeHtml(f.kind)} <code>${escapeHtml(f.element)}</code> ${escapeHtml(f.label)} <span class="where">[${where(f.seen, all)}]</span></summary>`,
          ...f.seen.map(
            (s) =>
              `<div class="detail"><span class="where">${s.variant}</span> ${escapeHtml(s.detail)}</div>`,
          ),
          example?.rect !== undefined && example.shot !== undefined
            ? `<div class="where">${example.variant}</div>${crop(example.shot, example.rect, width)}`
            : "",
          "</details>",
        );
      }
    }
  }
  const allowed = findings.filter((f) => f.allowed !== undefined);
  if (allowed.length > 0) {
    out.push('<h2 id="allowed">Allowed</h2>');
    for (const f of allowed) {
      out.push(
        `<div class="detail"><b>${f.check}</b> ${escapeHtml(f.page)} <code>${escapeHtml(f.element)}</code> ${escapeHtml(f.kind)}: ${escapeHtml(f.allowed ?? "")}</div>`,
      );
    }
  }
  out.push("</html>");
  return out.join("\n");
}

/** Joins what the runs wrote into report.json, report.md and report.html; answers one line. */
export function writeReport(now: number): string {
  const results = readResults();
  if (results.length === 0) {
    return "ui sweep: no results";
  }
  const startedFile = join(SWEEP_DIR, "started.json");
  const started = existsSync(startedFile)
    ? (JSON.parse(readFileSync(startedFile, "utf8")) as { started: number }).started
    : Math.min(...results.map((r) => r.started));
  const wallMs = now - started;
  const findings = join_(results);
  const cover = coverage(results);
  writeFileSync(
    join(SWEEP_DIR, "report.json"),
    JSON.stringify(
      {
        wallMs,
        variants: results.map((r) => ({
          ...r.variant,
          ms: r.ended - r.started,
          pages: r.pages.length,
        })),
        routes: cover,
        findings,
      },
      null,
      1,
    ),
  );
  writeFileSync(join(SWEEP_DIR, "report.md"), markdown(results, findings, wallMs));
  writeFileSync(join(SWEEP_DIR, "report.html"), html(results, findings, wallMs));
  const open = findings.filter((f) => f.allowed === undefined);
  const count = (severity: Severity) => open.filter((f) => f.severity === severity).length;
  return `ui sweep: ${count("broken")} broken, ${count("off")} clearly off, ${count("polish")} polish, ${findings.length - open.length} allowed; ${join(SWEEP_DIR, "report.html")}`;
}

/** Lines joined over where they were seen: the text once, then its places. */
function grouped(lines: readonly { text: string; at: string }[]): string[] {
  const places = new Map<string, Set<string>>();
  for (const { text, at } of lines) {
    places.set(text, (places.get(text) ?? new Set<string>()).add(at));
  }
  return [...places].map(([text, at]) => {
    const list = [...at];
    const more = list.length > 6 ? `, and ${list.length - 6} more` : "";
    return `- ${text.replace(/\s+/g, " ")} [${list.slice(0, 6).join(", ")}${more}]`;
  });
}

/** The parts of a sentinels' report (support/glitch-reporter.ts) the summary shows. */
interface SentinelFile {
  findingsByKey: { key: string; known: string | null; tests: string[]; detail: string }[];
  logged: { test: string; line: string }[];
}

/** The sentinels' reports, one folder per part of the run. */
function readSentinels(): { part: string; file: SentinelFile }[] {
  if (!existsSync(SWEEP_DIR)) return [];
  return readdirSync(SWEEP_DIR)
    .filter((name) => name.startsWith("sentinels-"))
    .flatMap((name) => {
      const path = join(SWEEP_DIR, name, "glitches.json");
      if (!existsSync(path)) return [];
      const file = JSON.parse(readFileSync(path, "utf8")) as SentinelFile;
      return [{ part: name.slice("sentinels-".length), file }];
    });
}

/** A console line without what differs from run to run: ports, ids. */
const evened = (line: string) =>
  line
    .replace(/(?:https?:\/\/|\/)127\.0\.0\.1:\d+/g, "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}/g, "<id>")
    .slice(0, 300);

/** What a run has to have looked at; empty lists for a run by hand. */
export interface Expected {
  variants: readonly string[];
  guards: readonly string[];
  walks: readonly string[];
}

/** What each guard looks at: the pages of the sweep, but for layout-rules, which has its own. */
const GUARD_LISTS: readonly (GuardList & { guard: string })[] = [
  {
    guard: "glitch-rules",
    names: [...ALL_PAGES, ...SWEEP_STATES].map((one) => one.name),
    runs: [PHONE_WIDTHS[0] ?? 360, 1280],
  },
  { guard: "frames", names: ALL_PAGES.map((page) => page.name), runs: [] },
  { guard: "focus-rings", names: ALL_PAGES.map((page) => page.name), runs: [] },
  { guard: "layout-rules", names: LAYOUT_PAGES, runs: [PHONE_WIDTHS[0] ?? 360, 1280] },
];

/**
 * Everything the run should have looked at and did not: parts and pages without a result, pages
 * that hung or stood for another one, checks that did not run, states and menus that did not
 * open, and routes nobody reached. Beside it what counts as not applicable: an engine's limit
 * (support/sweep-limits.ts) and what nobody can open. A limit that was not met is told too.
 */
function notSeen(
  expected: Expected,
  engine: EngineFile | undefined,
  results: VariantResult[],
  guards: GuardFile[],
  walks: WalkResult[],
): { missed: Line[]; blocked: Line[] } {
  const missed: Line[] = [];
  const names = (pages: readonly { page: string }[]) => new Set(pages.map((one) => one.page));
  const wanted = ALL_PAGES.map((page) => page.name).filter(asked);
  for (const name of expected.variants) {
    const pages = results
      .filter((one) => variantName(one.variant) === name)
      .flatMap((one) => one.pages);
    missed.push(...absent(name, wanted, names(pages)));
  }
  for (const name of expected.walks) {
    const pages = walks.filter((one) => one.run === name).flatMap((one) => one.pages);
    const people = pagesByAddress().map((one) => one.page);
    const own = name.startsWith("role-")
      ? people.filter((page) => page.signedOut !== true)
      : people;
    missed.push(
      ...absent(
        name,
        own.map((page) => page.name),
        names(pages),
      ),
    );
  }
  for (const name of expected.guards) {
    const own = guards.filter((one) => `${one.guard}-${one.language}` === name);
    const list = GUARD_LISTS.find((one) => name.startsWith(`${one.guard}-`));
    if (list === undefined) throw new Error(`${name}: what this guard looks at is not listed`);
    missed.push(...guardGaps(name, list, own));
  }
  const add = (page: PageResult, at: string) => {
    for (const { what, reason } of page.unseen ?? []) {
      missed.push({ text: `${page.page}: ${what}: ${reason}`, at });
    }
  };
  for (const one of results) for (const page of one.pages) add(page, variantName(one.variant));
  for (const one of walks) for (const page of one.pages) add(page, one.run);

  const blocked: Line[] = [];
  const limits = limitsOf(engine?.browser ?? "").filter((one) => one.notOpened !== undefined);
  const met = new Set<unknown>();
  for (const guard of guards) {
    for (const { page, width, what, reason, blocked: shut } of guard.notOpened) {
      const at = `${guard.language} ${width}`;
      const limit = limits.find((one) => one.notOpened?.test(reason));
      if (limit !== undefined) met.add(limit);
      else if (shut === true) blocked.push({ text: `${page}: ${what}: ${reason}`, at });
      else missed.push({ text: `${page}: ${what}: ${reason}`, at });
    }
  }
  if (expected.guards.length > 0) {
    for (const limit of limits.filter((one) => !met.has(one))) {
      const text = `the limit "${limit.what}" no longer holds; take it off support/sweep-limits.ts`;
      missed.push({ text, at: engine?.browser ?? "" });
    }
  }
  if (engine === undefined) missed.push({ text: "engine.json: no result came", at: "answers" });
  if (expected.variants.length > 0 && wanted.length === ALL_PAGES.length) {
    for (const pattern of coverage(results).missed) {
      missed.push({ text: `the route ${pattern}: no page was seen there`, at: "pages" });
    }
  }
  return { missed, blocked };
}

/**
 * The page guards and the walks in one Markdown text, with what was not looked at on top (the
 * lines the report job fails on) and the sweep's own counts.
 */
export function sweepSummary(expected: Expected): { markdown: string; missing: string[] } {
  const results = readResults();
  const guards = readFolder<GuardFile>("guards");
  const walks = readFolder<WalkResult>("walks").sort((a, b) => a.run.localeCompare(b.run));
  const guardNames = new Set(guards.map((one) => `${one.guard}-${one.language}`));
  const open = join_(results).filter((one) => one.allowed === undefined);
  const count = (severity: Severity) => open.filter((one) => one.severity === severity).length;
  const engineFile = join(SWEEP_DIR, "engine.json");
  const engine = existsSync(engineFile)
    ? (JSON.parse(readFileSync(engineFile, "utf8")) as EngineFile)
    : undefined;
  const { missed, blocked } = notSeen(expected, engine, results, guards, walks);
  const missing = grouped(missed);
  const cut = results.flatMap((one) =>
    one.pages
      .filter((page) => page.cut === true)
      .map((page) => ({
        text: page.page.replace(new RegExp(`^${HANDBOOK}.*`), "handbook articles"),
        at: variantName(one.variant),
      })),
  );
  const late = [
    ...results.map((one) => ({ ...one, at: variantName(one.variant) })),
    ...walks.map((one) => ({ ...one, at: one.run })),
  ].flatMap(({ at, signIns, pages }) => [
    ...retryLines("", at, signIns),
    ...pages.flatMap((page) => retryLines(page.page, at, page.retried ?? [])),
  ]);
  const later = [
    "## Did not open at the first look",
    "",
    ...(late.length === 0 ? ["Nothing."] : grouped(late)),
    "",
  ];
  // WebKit on Linux loses about one view in fifty by itself (SW-16); elsewhere one is news.
  const news = late.length > 0 && engine?.browser !== "webkit";
  const lines = [
    `# UI sweep: ${engine === undefined ? "unknown engine" : `${engine.browser} ${engine.version}`}`,
    "",
    ...(news ? later : []),
    "## Not looked at",
    "",
    ...(missing.length === 0
      ? ["Nothing: every page, state, menu and check below was looked at."]
      : missing),
    "",
    ...(news ? [] : later),
    "## Not applicable",
    "",
    ...limitsOf(engine?.browser ?? "").map((one) => `- ${one.what}: ${one.reason}`),
    ...grouped(blocked),
    "",
    ...(cut.length === 0
      ? []
      : [
          "Pictures that end before the page does (the checks read all of it):",
          "",
          ...grouped(cut),
          "",
        ]),
    `Pages: ${results.length} variants, ${count("broken")} broken, ${count("off")} clearly off, ${count("polish")} polish (report.html, report.md).`,
    "",
    "| Check | Broken | Clearly off | Polish |",
    "| --- | ---: | ---: | ---: |",
    ...[...new Set(open.map((one) => one.check))].sort().map((check) => {
      const of = (severity: Severity) =>
        open.filter((one) => one.check === check && one.severity === severity).length;
      return `| ${check} | ${of("broken")} | ${of("off")} | ${of("polish")} |`;
    }),
    "",
    "## Page guards",
    "",
    "| Guard | Pages | Not known | Known and gone |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const name of [...guardNames].sort()) {
    const own = guards.filter((one) => `${one.guard}-${one.language}` === name);
    const sum = (part: "unexpected" | "fixed") =>
      own.reduce((total, one) => total + one[part].length, 0);
    lines.push(
      `| ${name} | ${new Set(own.map((one) => one.page)).size} | ${sum("unexpected")} | ${sum("fixed")} |`,
    );
  }
  const seen = guards.flatMap((one) =>
    one.unexpected.map((found) => ({
      text: `${one.guard} ${found.violation.rule}: \`${found.violation.element}\``,
      at: `${one.page} ${one.language} ${found.width}`,
    })),
  );
  if (seen.length > 0) {
    lines.push("", "### Not known", "", ...grouped(seen));
  }
  lines.push("", "## Roles and answers", "");
  for (const walk of walks) {
    const found = walk.pages.flatMap((page) =>
      page.findings
        .filter((one) => one.allowed === undefined)
        .map((one) => ({
          text: `${one.severity} ${one.check}: ${one.kind} ${one.element === "" ? "" : `\`${one.element}\``}`,
          at: page.page,
        })),
    );
    lines.push(
      `### ${walk.run}: ${walk.pages.length} pages, ${found.length} findings`,
      "",
      ...grouped(found),
      "",
    );
  }
  const sentinels = readSentinels();
  const logged = sentinels.flatMap(({ part, file }) =>
    file.logged.map((one) => ({ text: evened(one.line), at: `${part}: ${one.test}` })),
  );
  const fresh = sentinels.flatMap(({ part, file }) =>
    file.findingsByKey
      .filter((one) => one.known === null)
      .flatMap((one) =>
        one.tests.map((test) => ({ text: `\`${one.key}\``, at: `${part}: ${test}` })),
      ),
  );
  lines.push(
    "## Console of the guards",
    "",
    ...(logged.length === 0 ? ["Nothing."] : grouped(logged)),
    "",
    "## Glitch sentinels, not known",
    "",
    ...(fresh.length === 0 ? ["Nothing."] : grouped(fresh)),
    "",
  );
  return { markdown: `${lines.join("\n")}\n`, missing };
}

/** A finding of one engine by what it is, without its measured values, and where it was seen. */
interface EngineFinding {
  text: string;
  at: string;
  severity: Severity | "guard";
}

function engineFindings(root: string): Map<string, EngineFinding> {
  const found = new Map<string, EngineFinding>();
  const add = (page: string, text: string, at: string, severity: EngineFinding["severity"]) => {
    const key = `${page}|${text}`;
    if (!found.has(key)) found.set(key, { text, at: `${page} ${at}`, severity });
  };
  const addPage = (page: PageResult, at: string) => {
    for (const one of page.findings) {
      if (one.allowed !== undefined) continue;
      add(page.page, `${one.check}: ${one.kind} \`${one.element}\``, at, one.severity);
    }
  };
  for (const result of readFolder<VariantResult>("results", root)) {
    for (const page of result.pages) addPage(page, variantName(result.variant));
  }
  for (const walk of readFolder<WalkResult>("walks", root)) {
    for (const page of walk.pages) addPage({ ...page, page: `${page.page} (${walk.run})` }, "1280");
  }
  for (const file of readFolder<GuardFile>("guards", root)) {
    for (const { violation, width } of file.unexpected) {
      const text = `${file.guard} ${violation.rule}: \`${violation.element}\``;
      add(file.page, text, `${file.language}-${width}`, "guard");
    }
  }
  return found;
}

/**
 * What only one of the other engines shows: its findings that Chromium's sweep of the same pages
 * does not have, worst first. `roots` are the engines' result folders by name.
 */
export function engineOnly(roots: Readonly<Record<string, string>>): string {
  const chromium = engineFindings(roots.chromium ?? "");
  const lines = ["# UI sweep: only in one engine", ""];
  for (const [browser, root] of Object.entries(roots)) {
    if (browser === "chromium") continue;
    const own = [...engineFindings(root)].filter(([key]) => !chromium.has(key));
    lines.push(`## ${browser}: ${own.length} findings Chromium does not have`, "");
    for (const severity of ["broken", "off", "guard", "polish"] as const) {
      const list = own.map(([, one]) => one).filter((one) => one.severity === severity);
      if (list.length === 0) continue;
      lines.push(`### ${severity === "guard" ? "Page guards" : TITLE[severity]}`, "");
      lines.push(...grouped(list), "");
    }
  }
  return `${lines.join("\n")}\n`;
}
