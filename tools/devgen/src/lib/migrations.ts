import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Forge } from "./forge.ts";
import { writeText } from "./repo.ts";

/**
 * Migration numbers (`server/migrations/00NN_name.sql`). Two open pull requests took the same
 * number three times; the next free number therefore counts main, this checkout and every open
 * pull request.
 */

export const MIGRATIONS_DIR = "server/migrations";
/** Migrations that only add tables, with numbers of their own (the README there). */
export const ADDITIONS_DIR = `${MIGRATIONS_DIR}/additions`;
const FILE = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export interface Taken {
  number: number;
  file: string;
  /** "main", "checkout" or "#<pr> <branch>". */
  where: string;
}

function parse(file: string): { number: number; name: string } | undefined {
  const match = FILE.exec(file);
  return match === null ? undefined : { number: Number(match[1]), name: match[2] ?? "" };
}

/** The migration at `path` when it is in `folder` itself, not in one below it. */
function fileIn(folder: string, path: string): string | undefined {
  const file = path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : "";
  return parse(file) === undefined ? undefined : file;
}

/** Every number in use in `folder` on main, in this checkout and in open pull requests. */
export function takenMigrations(
  root: string,
  forge: Forge,
  options: { excludeBranch?: string; folder?: string } = {},
): Taken[] {
  const folder = options.folder ?? MIGRATIONS_DIR;
  const taken: Taken[] = [];
  for (const file of forge.mainFiles(folder)) {
    if (parse(file) !== undefined) {
      taken.push({ number: parse(file)?.number ?? 0, file, where: "main" });
    }
  }
  const dir = join(root, folder);
  if (existsSync(dir)) {
    for (const file of readdirSync(dir)) {
      const parsed = parse(file);
      if (parsed !== undefined && !taken.some((t) => t.file === file && t.where === "main")) {
        taken.push({ number: parsed.number, file, where: "checkout" });
      }
    }
  }
  for (const pr of forge.openPullRequests()) {
    if (options.excludeBranch !== undefined && pr.headRefName === options.excludeBranch) {
      continue;
    }
    for (const path of pr.files) {
      const file = fileIn(folder, path);
      if (file !== undefined) {
        const number = parse(file)?.number ?? 0;
        taken.push({ number, file, where: `#${pr.number} ${pr.headRefName}` });
      }
    }
  }
  return taken;
}

export interface NextMigration {
  number: number;
  /** Four digits, as in the file name. */
  padded: string;
  /** The created file, relative to the repository root, when `create` was asked for. */
  created?: string;
  /** The highest numbers in use and where, newest first. */
  newest: Taken[];
  warnings: string[];
}

export function pad(number: number): string {
  return String(number).padStart(4, "0");
}

/** A file name part: lower case, digits and underscores. */
export function migrationName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (cleaned === "") {
    throw new Error("the migration needs a name of letters or digits, such as sign_ins");
  }
  return cleaned;
}

export function migrationHeader(description: string): string {
  const text = description.trim().replace(/\s+/g, " ");
  const wrapped = wrap(text === "" ? "TODO: what this migration changes and why." : text, 97);
  return [
    ...wrapped.map((line) => `-- ${line}`),
    "-- Portable SQL only: the same file runs on SQLite and PostgreSQL (server/src/db.rs).",
    "",
  ].join("\n");
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  if (line !== "") {
    out.push(line);
  }
  return out;
}

export function nextMigration(
  root: string,
  forge: Forge,
  options: {
    name?: string;
    description?: string;
    create?: boolean;
    /** The next addition instead (`ADDITIONS_DIR`). */
    addition?: boolean;
    excludeBranch?: string;
  } = {},
): NextMigration {
  forge.fetchMain();
  const exclude = options.excludeBranch ?? forge.currentBranch();
  const folder = options.addition === true ? ADDITIONS_DIR : MIGRATIONS_DIR;
  // The checkout's own new files count: they are this branch's, and the next one comes after.
  const taken = takenMigrations(root, forge, { excludeBranch: exclude, folder });
  const highest = taken.reduce((max, t) => Math.max(max, t.number), 0);
  const number = highest + 1;
  const result: NextMigration = {
    number,
    padded: pad(number),
    newest: [...taken].sort((a, b) => b.number - a.number).slice(0, 5),
    warnings: [...forge.warnings],
  };
  if (options.create === true) {
    if (options.name === undefined) {
      throw new Error("creating the file needs a name");
    }
    const file = `${pad(number)}_${migrationName(options.name)}.sql`;
    const path = join(root, folder, file);
    if (existsSync(path)) {
      throw new Error(`${folder}/${file} exists already`);
    }
    const header = migrationHeader(options.description ?? "");
    writeText(path, options.addition === true ? `${runsAfter(root)}${header}` : header);
    result.created = `${folder}/${file}`;
  }
  return result;
}

/** The first line of an addition: the newest migration of this checkout, which it runs after. */
function runsAfter(root: string): string {
  const files = readdirSync(join(root, MIGRATIONS_DIR));
  const newest = files.reduce((max, file) => Math.max(max, parse(file)?.number ?? 0), 0);
  return `-- After migration ${pad(newest)}.\n--\n`;
}

export interface Clash {
  file: string;
  number: number;
  /** The other migrations with the same number. */
  with: Taken[];
}

export interface MigrationCheck {
  branch: string;
  /** Migrations the branch adds; additions with their folder, `additions/0001_name.sql`. */
  added: string[];
  clashes: Clash[];
  /** Added migrations numbered at or below main's newest: they would run out of order. */
  belowMain: string[];
  warnings: string[];
}

/** Clashes of a branch's new migrations with main, with open pull requests and with each other. */
export function checkMigrations(root: string, forge: Forge, branch: string): MigrationCheck {
  forge.fetchMain();
  const paths = forge.branchFiles(branch, "A");
  const check: MigrationCheck = { branch, added: [], clashes: [], belowMain: [], warnings: [] };
  for (const folder of [MIGRATIONS_DIR, ADDITIONS_DIR]) {
    const found = checkFolder(root, forge, branch, folder, paths);
    const named = (file: string) => `${folder}/${file}`.slice(MIGRATIONS_DIR.length + 1);
    check.added.push(...found.added.map(named));
    check.clashes.push(...found.clashes.map((clash) => ({ ...clash, file: named(clash.file) })));
    check.belowMain.push(...found.belowMain.map(named));
  }
  check.warnings.push(...forge.warnings);
  return check;
}

function checkFolder(
  root: string,
  forge: Forge,
  branch: string,
  folder: string,
  paths: string[],
): Pick<MigrationCheck, "added" | "clashes" | "belowMain"> {
  const added = paths.flatMap((path) => fileIn(folder, path) ?? []);
  const others = takenMigrations(root, forge, { excludeBranch: branch, folder }).filter(
    (t) => t.where !== "checkout",
  );
  const mainNewest = others
    .filter((t) => t.where === "main")
    .reduce((max, t) => Math.max(max, t.number), 0);
  const clashes: Clash[] = [];
  const belowMain: string[] = [];
  for (const file of added) {
    const number = parse(file)?.number ?? 0;
    const same = others.filter((t) => t.number === number && t.file !== file);
    const twins = added.filter((f) => f !== file && parse(f)?.number === number);
    const all = [...same, ...twins.map((f) => ({ number, file: f, where: branch }))];
    if (all.length > 0) {
      clashes.push({ file, number, with: all });
    }
    if (number <= mainNewest && !others.some((t) => t.where === "main" && t.file === file)) {
      belowMain.push(file);
    }
  }
  return { added, clashes, belowMain };
}
