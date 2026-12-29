import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the approved baselines come from. They live in a repository of their own
 * (Kalzit-dev/kalzit-visual); `baselines.lock` next to this file names it and the commit Kalzit
 * compares against. A run fetches that commit into a cache folder once; `visual:update` writes
 * into a checkout of that repository instead (KALZIT_VISUAL_BASELINES), whose change becomes a
 * pull request there and a new commit in the lock here (docs/process.md, "Visual comparison").
 *
 *   node e2e/visual/baselines.ts fetch      fetch the locked commit (npm run visual does this)
 *   node e2e/visual/baselines.ts fetch <folder>   the same into a folder, for an update to write to
 *   node e2e/visual/baselines.ts checkout   check that KALZIT_VISUAL_BASELINES is a checkout
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCK = join(HERE, "baselines.lock");

export interface Lock {
  repo: string;
  commit: string;
}

export function readLock(): Lock {
  const values = Object.fromEntries(
    readFileSync(LOCK, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
      .map((line) => {
        const at = line.indexOf("=");
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
      }),
  );
  const repo = values.repo ?? "";
  const commit = values.commit ?? "";
  if (repo === "" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`${LOCK} needs repo=<url> and commit=<40 hex digits>`);
  }
  return { repo, commit };
}

/** A checkout of the baselines repository to write into, for `visual:update`. */
function checkout(): string | undefined {
  const given = process.env.KALZIT_VISUAL_BASELINES ?? "";
  return given === "" ? undefined : resolve(given);
}

/**
 * The folder whose `baselines/` the run compares against: the checkout given for an update, or
 * the locked commit in the cache (KALZIT_VISUAL_CACHE, default e2e/.visual-baselines).
 */
export function baselineRoot(): string {
  const given = checkout();
  if (given !== undefined) {
    return given;
  }
  const cache = resolve(process.env.KALZIT_VISUAL_CACHE ?? join(HERE, "..", ".visual-baselines"));
  return join(cache, readLock().commit);
}

export const baselineDir = (): string => join(baselineRoot(), "baselines");

/** How the locked commit is downloaded. */
export interface Download {
  lock: Lock;
  /** The folder the commit ends up in; the run's cache by default. */
  root: string;
  /** The git command, with arguments of its own for a test's stand-in. */
  git: readonly string[];
  tries: number;
  /** How long one git command may take, in milliseconds; the pictures usually take 11 seconds. */
  limit: number;
  /** The pause before the next try, in milliseconds. */
  pause: number;
  log: (line: string) => void;
}

/** git gives up by itself when less than 1,000 bytes a second arrive for 30 seconds. */
const STALLED = ["-c", "http.lowSpeedLimit=1000", "-c", "http.lowSpeedTime=30"];

/** How long a git command that was told to end may still take before it is killed. */
const GRACE = 5_000;

const seconds = (milliseconds: number) => `${milliseconds / 1_000} s`;

const wait = (milliseconds: number) =>
  new Promise<void>((resolved) => {
    setTimeout(resolved, milliseconds);
  });

const WINDOWS = process.platform === "win32";

/**
 * Ends a git command and what it started: the transfer runs in a helper of its own, which goes on
 * when only git ends.
 */
function end(child: ChildProcess, signal: "SIGTERM" | "SIGKILL"): void {
  if (child.pid === undefined) {
    return;
  }
  if (WINDOWS) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // Everything in the group has ended already.
  }
}

/** Runs a git command in `cwd`; fails when it fails and when it takes longer than the limit. */
function run({ git, limit }: Download, cwd: string, ...args: string[]): Promise<void> {
  const [command = "git", ...first] = git;
  return new Promise((resolved, failed) => {
    const child = spawn(command, [...first, ...args], {
      cwd,
      stdio: ["ignore", "ignore", "inherit"],
      // A process group of its own, for `end`.
      detached: !WINDOWS,
    });
    let late = false;
    let kill: ReturnType<typeof setTimeout> | undefined;
    const stop = setTimeout(() => {
      late = true;
      end(child, "SIGTERM");
      kill = setTimeout(() => end(child, "SIGKILL"), GRACE);
    }, limit);
    // Ctrl+C reaches this process only, not the group of its own.
    const interrupted = () => {
      end(child, "SIGTERM");
      process.exit(130);
    };
    process.once("SIGINT", interrupted);
    process.once("SIGTERM", interrupted);
    const ended = (problem?: string) => {
      clearTimeout(stop);
      clearTimeout(kill);
      process.off("SIGINT", interrupted);
      process.off("SIGTERM", interrupted);
      if (problem === undefined) {
        resolved();
      } else {
        failed(new Error(problem));
      }
    };
    child.once("error", (error) => ended(error.message));
    child.once("exit", (code, signal) => {
      if (late) {
        ended(`stopped, not done after ${seconds(limit)}`);
      } else {
        ended(code === 0 ? undefined : `git ended with ${code ?? signal}`);
      }
    });
  });
}

/** Whether `root` holds the commit. A folder in which git finds no commit does not. */
function holds({ git, lock }: Download, root: string): boolean {
  if (!existsSync(join(root, ".git"))) {
    return false;
  }
  const [command = "git", ...first] = git;
  const head = spawnSync(command, [...first, "rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return head.status === 0 && head.stdout.trim() === lock.commit;
}

/**
 * Downloads the locked commit, unless it is there already. A try that stalls or takes too long is
 * stopped and the download starts again. Each try has a folder of its own, which gets the real
 * name only when it is complete, so a half-finished one never counts as fetched.
 */
export async function fetchLocked(given: Partial<Download> = {}): Promise<void> {
  const download: Download = {
    lock: given.lock ?? readLock(),
    root: given.root ?? baselineRoot(),
    git: ["git"],
    tries: 3,
    limit: 180_000,
    pause: 5_000,
    log: (line) => process.stdout.write(`${line}\n`),
    ...given,
  };
  const { lock, root, tries, pause, log } = download;
  const name = `baselines ${lock.commit.slice(0, 9)}`;
  if (holds(download, root)) {
    log(`visual: ${name} from the cache`);
    return;
  }
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    const part = `${root}.part-${process.pid}-${attempt}`;
    const started = Date.now();
    log(`visual: downloading ${name} from ${lock.repo}, try ${attempt} of ${tries}`);
    try {
      mkdirSync(part, { recursive: true });
      await run(download, part, "init", "--quiet");
      await run(
        download,
        part,
        ...STALLED,
        ...["fetch", "--quiet", "--depth", "1", lock.repo, lock.commit],
      );
      await run(
        download,
        part,
        ...["-c", "advice.detachedHead=false", "checkout", "--quiet", "--force", "FETCH_HEAD"],
      );
      rmSync(root, { recursive: true, force: true });
      renameSync(part, root);
      log(`visual: ${name} downloaded in ${seconds(Date.now() - started)}`);
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log(`visual: try ${attempt} of ${tries} failed: ${reason}`);
      rmSync(part, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    if (attempt < tries) {
      await wait(pause);
    }
  }
  throw new Error(
    `the pictures to compare with could not be downloaded from ${lock.repo} (${tries} tries); ` +
      "no picture was compared",
  );
}

function requireCheckout(): void {
  const given = checkout();
  if (given === undefined || !existsSync(join(given, ".git"))) {
    process.stderr.write(
      "visual:update writes into a checkout of the baselines repository:\n" +
        `  git clone ${readLock().repo} ../../kalzit-visual   (from ui/, beside the Kalzit checkout)\n` +
        "  KALZIT_VISUAL_BASELINES=../../kalzit-visual npm run visual:update\n" +
        "then open a pull request there and put its merged commit into e2e/visual/baselines.lock.\n",
    );
    process.exit(1);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === "fetch") {
    const folder = process.argv[3];
    // An update writes into its checkout; only a comparison needs the locked commit.
    if (folder !== undefined || checkout() === undefined) {
      fetchLocked(folder === undefined ? {} : { root: resolve(folder) }).catch((error: Error) => {
        process.stderr.write(`visual: ${error.message}\n`);
        process.exit(1);
      });
    }
  } else if (command === "checkout") {
    requireCheckout();
  } else {
    process.stderr.write("usage: node e2e/visual/baselines.ts fetch [folder]|checkout\n");
    process.exit(2);
  }
}
