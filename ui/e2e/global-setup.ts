import { type ChildProcess, execFileSync, execSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AHEAD_MS, writeRegionsCsv, writeSalesDatabase } from "./support/fixture-db";

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_DIR = resolve(UI_DIR, "..");
/**
 * Report, traces and the server log; CI uploads this folder when a run fails. `KALZIT_E2E_OUTPUT`
 * moves it, as in playwright.config.ts.
 */
export const OUTPUT_DIR = process.env.KALZIT_E2E_OUTPUT || join(UI_DIR, "e2e", ".output");
const EXE = process.platform === "win32" ? "kalzit.exe" : "kalzit";
const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 15_000;
const KILL_TIMEOUT_MS = 5_000;
const PIPE_CLOSE_TIMEOUT_MS = 1_000;
const LOG_FLUSH_TIMEOUT_MS = 5_000;

/**
 * The release binary to test: `KALZIT_E2E_BINARY` when set (CI builds it in its own step),
 * otherwise the UI and the server are built here, so a local run always tests the current code.
 * Cargo builds nothing when the binary is current; the UI build takes a few seconds.
 */
function locateBinary(): string {
  const given = process.env.KALZIT_E2E_BINARY;
  if (given !== undefined && given !== "") {
    const path = resolve(given);
    if (!existsSync(path)) {
      throw new Error(`KALZIT_E2E_BINARY points to ${path}, which does not exist`);
    }
    return path;
  }
  // One command line without arguments to escape: npm is a script on Windows, run by the shell.
  execSync("npm run build", { cwd: UI_DIR, stdio: "inherit" });
  execFileSync("cargo", ["build", "--release", "--locked", "-p", "kalzit"], {
    cwd: REPO_DIR,
    stdio: "inherit",
  });
  const target = process.env.CARGO_TARGET_DIR ?? join(REPO_DIR, "target");
  return join(resolve(REPO_DIR, target), "release", EXE);
}

const PID_FILE = "kalzit.pid";
/** The guard server's PID (support/guard-server.ts), in the same run folder. */
const GUARD_PID_FILE = "kalzit-guard.pid";
const RUN_FOLDER = /^run-\d+-(\d+)$/;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The executable of a running process, or undefined when it cannot be told. */
function executableOf(pid: number): string | undefined {
  try {
    if (process.platform === "win32") {
      const path = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-Command", `(Get-Process -Id ${pid} -ErrorAction Stop).Path`],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      return path === "" ? undefined : path;
    }
    return readlinkSync(`/proc/${pid}/exe`);
  } catch {
    return undefined;
  }
}

function isInside(path: string, folder: string): boolean {
  const rel = relative(resolve(folder), resolve(path));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Removes what earlier runs left behind when they crashed before their teardown. A folder is
 * only touched when the test runner that made it (its PID is in the folder name) is gone, so a
 * run in progress elsewhere is left alone. Its server is stopped only when the recorded PID
 * still runs the binary copied into that folder, never another process that reuses the PID.
 */
function sweepOldRuns(base: string): void {
  for (const name of readdirSync(base)) {
    const runner = RUN_FOLDER.exec(name)?.[1];
    if (runner === undefined || isAlive(Number(runner))) {
      continue;
    }
    const folder = join(base, name);
    for (const file of [PID_FILE, GUARD_PID_FILE]) {
      const pidFile = join(folder, file);
      if (existsSync(pidFile)) {
        const pid = Number(readFileSync(pidFile, "utf8").trim());
        const exe = Number.isSafeInteger(pid) && pid > 0 ? executableOf(pid) : undefined;
        if (exe !== undefined && isInside(exe, folder)) {
          process.kill(pid, "SIGKILL");
        }
      }
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/**
 * Every run gets a folder of its own below `KALZIT_E2E_RUN_DIR` (default: the system temp
 * folder): the copied binary, the fixture folder and the server's PID. The data directory inside
 * it does not exist yet, so the server creates it private, as on a real first start.
 */
function prepareRunDir(): string {
  const base = resolve(process.env.KALZIT_E2E_RUN_DIR ?? join(tmpdir(), "kalzit-e2e"));
  mkdirSync(base, { recursive: true, mode: 0o700 });
  sweepOldRuns(base);
  const run = join(base, `run-${Date.now()}-${process.pid}`);
  mkdirSync(run, { mode: 0o700 });
  return run;
}

function removeRunDir(run: string): void {
  if (process.env.KALZIT_E2E_KEEP !== "1") {
    rmSync(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** The server environment: only what the run sets, never a `KALZIT_*` of the caller's shell. */
export function serverEnv(vars: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.toUpperCase().startsWith("KALZIT_")) {
      env[name] = value;
    }
  }
  return { ...env, NO_COLOR: "1", ...vars };
}

export function waitForAddress(child: ChildProcess, log: (line: string) => void): Promise<string> {
  return new Promise((resolveAddress, reject) => {
    let buffered = "";
    const timer = setTimeout(() => {
      reject(new Error(`kalzit did not report its address within ${START_TIMEOUT_MS} ms`));
    }, START_TIMEOUT_MS);
    const onData = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      log(text);
      buffered += text;
      // biome-ignore lint/suspicious/noControlCharactersInRegex: strips terminal color codes
      const plain = buffered.replace(/\u001b\[[0-9;]*m/g, "");
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(plain);
      if (match?.[1] !== undefined) {
        clearTimeout(timer);
        resolveAddress(match[1]);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`kalzit exited with code ${code} before listening; see the server log`));
    });
    // The binary could not be started at all (missing, not executable).
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** Whether `promise` settles within `ms`; the timer does not outlive the wait. */
async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((done) => {
    timer = setTimeout(() => done(false), ms);
  });
  try {
    return await Promise.race([promise.then(() => true), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function note(message: string): void {
  process.stderr.write(`e2e: ${message}\n`);
}

/**
 * Stops the server this setup started, by its PID only, and waits until it is gone. Every wait
 * is bounded and says what it waited for, so a teardown never holds the run without a word.
 */
export async function stop(child: ChildProcess): Promise<void> {
  if (child.pid === undefined) {
    return;
  }
  if (child.exitCode !== null || child.signalCode !== null) {
    await closePipes(child);
    return;
  }
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  // SIGTERM is the server's graceful stop on Linux; on Windows Node ends the process directly.
  child.kill("SIGTERM");
  if (!(await settlesWithin(exited, STOP_TIMEOUT_MS))) {
    note(`kalzit (PID ${child.pid}) did not stop within ${STOP_TIMEOUT_MS / 1000} s; killing it`);
    child.kill("SIGKILL");
    if (!(await settlesWithin(exited, KILL_TIMEOUT_MS))) {
      note(
        `kalzit (PID ${child.pid}) did not report its exit ${KILL_TIMEOUT_MS / 1000} s after SIGKILL`,
      );
    }
  }
  await closePipes(child);
}

/**
 * Closes the server's output pipes once it is gone, so a process that inherited them cannot keep
 * the test runner alive. Its last lines are read first: the pipes usually close on their own.
 */
async function closePipes(child: ChildProcess): Promise<void> {
  const closed = new Promise<void>((done) => child.once("close", () => done()));
  if (child.stdout?.closed === false || child.stderr?.closed === false) {
    await settlesWithin(closed, PIPE_CLOSE_TIMEOUT_MS);
  }
  child.stdout?.destroy();
  child.stderr?.destroy();
}

/**
 * The fixture database and files of one server below `dir`. The screenshots fix the clock, so
 * their data ends at that moment; on the real clock it goes on past the end of the run. CSV and
 * JSON files live in a folder of their own: the server keeps the SQLite and the file folders
 * apart, so a folder allowed for one does not open the other.
 */
function writeFixtures(dir: string): { fixtures: string; files: string } {
  const fixtures = join(dir, "fixtures");
  mkdirSync(fixtures, { mode: 0o700 });
  const fixedNow = Number(process.env.KALZIT_E2E_FIXTURE_NOW ?? "");
  const sales = join(fixtures, "sales.db");
  if (Number.isFinite(fixedNow) && fixedNow > 0) {
    writeSalesDatabase(sales, fixedNow);
  } else {
    const now = Date.now();
    writeSalesDatabase(sales, now, now + AHEAD_MS);
  }
  const files = join(dir, "files");
  mkdirSync(files, { mode: 0o700 });
  writeRegionsCsv(join(files, "regions.csv"));
  return { fixtures, files };
}

/** The environment of a test server whose folder is `dir`. */
function serverVars(
  dir: string,
  fixtures: string,
  files: string,
  setupToken: string,
): Record<string, string> {
  return {
    KALZIT_SERVER_HTTP_ADDR: "127.0.0.1:0",
    KALZIT_PATHS_DATA_DIR: join(dir, "data"),
    KALZIT_SETUP_TOKEN: setupToken,
    KALZIT_SECRETS_KEY: randomBytes(32).toString("base64"),
    KALZIT_SETTING_DATASOURCES_SQLITE_DIRS: JSON.stringify([fixtures]),
    KALZIT_SETTING_DATASOURCES_FILE_DIRS: JSON.stringify([files]),
    // Accounts without a language of their own read English; the German runs sign in as an
    // account whose preference is German (support/api.ts, OWNER_DE).
    KALZIT_SETTING_APPEARANCE_DEFAULT_LANGUAGE: "en",
    // The UI sweep logs every request, to tell whether one a page waits for ever arrived.
    KALZIT_LOG_LEVEL: process.env.KALZIT_E2E_LOG_LEVEL ?? "info",
  };
}

/**
 * Starts the guard server (support/guard-server.ts) beside the run's server: the same binary and
 * settings, a folder, data directory and fixtures of its own below the run folder. Only the
 * setup project's guard seed and the guard specs use it, so nothing another spec does reaches
 * the pages they measure. Answers its stop.
 */
export async function startGuardServer(): Promise<() => Promise<void>> {
  const run = process.env.KALZIT_E2E_RUN;
  const exe = process.env.KALZIT_E2E_EXE;
  if (run === undefined || exe === undefined) {
    throw new Error("the guard server starts after the run's server (global-setup.ts)");
  }
  const dir = join(run, "guard");
  mkdirSync(dir, { mode: 0o700 });
  const { fixtures, files } = writeFixtures(dir);
  const setupToken = randomBytes(12).toString("hex");
  const logPath = join(OUTPUT_DIR, "server-guard.log");
  const logFile = createWriteStream(logPath);
  const child = spawn(exe, ["serve"], {
    cwd: dir,
    env: serverEnv(serverVars(dir, fixtures, files, setupToken)),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const cleanUp = async () => {
    await stop(child);
    const flushed = new Promise<void>((done) => logFile.end(done));
    if (!(await settlesWithin(flushed, LOG_FLUSH_TIMEOUT_MS))) {
      note(`the server log ${logPath} was not written out within ${LOG_FLUSH_TIMEOUT_MS / 1000} s`);
    }
  };
  try {
    const address = waitForAddress(child, (text) => logFile.write(text));
    if (child.pid !== undefined) {
      writeFileSync(join(run, GUARD_PID_FILE), `${child.pid}\n`);
    }
    const url = await address.catch((error: Error) => {
      throw new Error(`${error.message} (${logPath})`);
    });
    process.env.KALZIT_E2E_GUARD_URL = url;
    process.env.KALZIT_E2E_GUARD_SETUP_TOKEN = setupToken;
    process.env.KALZIT_E2E_GUARD_FIXTURES = fixtures;
    process.env.KALZIT_E2E_GUARD_FILES = files;
    process.env.KALZIT_E2E_GUARD_DATA_DIR = join(dir, "data");
    process.env.KALZIT_E2E_GUARD_RUN = dir;
    process.stdout.write(`kalzit e2e guard server on ${url}\n`);
  } catch (error) {
    await cleanUp();
    throw error;
  }
  return cleanUp;
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const binary = locateBinary();
  const run = prepareRunDir();
  mkdirSync(OUTPUT_DIR, { recursive: true });
  // A run after the e2e tests in the same checkout (the visual comparison) keeps their log.
  const logPath = join(OUTPUT_DIR, process.env.KALZIT_E2E_SERVER_LOG ?? "server.log");
  const logFile = createWriteStream(logPath);
  let child: ChildProcess | undefined;
  const cleanUp = async () => {
    if (child !== undefined) {
      await stop(child);
    }
    const flushed = new Promise<void>((done) => logFile.end(done));
    if (!(await settlesWithin(flushed, LOG_FLUSH_TIMEOUT_MS))) {
      note(`the server log ${logPath} was not written out within ${LOG_FLUSH_TIMEOUT_MS / 1000} s`);
    }
    removeRunDir(run);
  };

  try {
    const exe = join(run, EXE);
    copyFileSync(binary, exe);
    const { fixtures, files } = writeFixtures(run);
    const setupToken = randomBytes(12).toString("hex");
    child = spawn(exe, ["serve"], {
      cwd: run,
      env: serverEnv(serverVars(run, fixtures, files, setupToken)),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const address = waitForAddress(child, (text) => logFile.write(text));
    if (child.pid !== undefined) {
      // For the next setup, should this run crash before its teardown.
      writeFileSync(join(run, PID_FILE), `${child.pid}\n`);
    }
    const url = await address.catch((error: Error) => {
      throw new Error(`${error.message} (${logPath})`);
    });

    process.env.KALZIT_E2E_URL = url;
    process.env.KALZIT_E2E_SETUP_TOKEN = setupToken;
    process.env.KALZIT_E2E_FIXTURES = fixtures;
    process.env.KALZIT_E2E_FILES = files;
    process.env.KALZIT_E2E_DATA_DIR = join(run, "data");
    // The binary and run folder, for specs that start a server of their own (subpath.spec.ts).
    process.env.KALZIT_E2E_EXE = exe;
    process.env.KALZIT_E2E_RUN = run;
    process.stdout.write(`kalzit e2e server on ${url}, run folder ${run}\n`);
  } catch (error) {
    await cleanUp();
    throw error;
  }
  return cleanUp;
}
