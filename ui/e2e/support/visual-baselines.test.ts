import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchLocked } from "../visual/baselines";

/** The download of the visual baselines, with a stand-in for git whose fetch hangs or fails. */

const LOCK = { repo: "https://example.invalid/pictures.git", commit: "a".repeat(40) };

/**
 * The stand-in: `node git.mjs <log> <what each fetch does> <git arguments>`. A fetch that works or
 * breaks off leaves a picture behind; HEAD exists after the checkout only, as with git. One that
 * hangs has a helper of its own, as git's transfer does, and writes down its process id.
 */
const GIT = `
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const [log, plan, ...args] = process.argv.slice(2);
if (args.includes("init")) mkdirSync(".git");
if (args.includes("rev-parse")) {
  if (!existsSync(".git/HEAD")) process.exit(128);
  process.stdout.write(readFileSync(".git/HEAD", "utf8"));
}
if (args.includes("fetch")) {
  const before = existsSync(log) ? readFileSync(log, "utf8").split("\\n").length - 1 : 0;
  appendFileSync(log, args.join(" ") + "\\n");
  writeFileSync("picture.png", "try " + (before + 1));
  const now = plan.split(",")[before];
  if (now === "hang") {
    const forever = ["-e", "setInterval(() => undefined, 1000)"];
    const helper = spawn(process.execPath, forever, { stdio: "ignore" });
    writeFileSync(log + ".helper", String(helper.pid));
    setInterval(() => undefined, 1000);
  }
  if (now === "fail") process.exit(128);
}
if (args.includes("checkout")) writeFileSync(".git/HEAD", "${LOCK.commit}\\n");
`;

let folder: string;
let root: string;
let lines: string[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "kalzit-baselines-"));
  root = join(folder, "cache", LOCK.commit);
  lines = [];
  writeFileSync(join(folder, "git.mjs"), GIT);
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const fetches = () => {
  const log = join(folder, "fetches.log");
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
};

/** Downloads with a stand-in whose fetches do what `plan` says, one after the other. */
const download = (plan: string, limit = 60_000) =>
  fetchLocked({
    lock: LOCK,
    root,
    git: [process.execPath, join(folder, "git.mjs"), join(folder, "fetches.log"), plan],
    limit,
    pause: 0,
    log: (line) => lines.push(line),
  });

const picture = () => readFileSync(join(root, "picture.png"), "utf8");

describe("the download of the visual baselines", () => {
  it("stops a git that hangs and starts again", async () => {
    // The limit holds for the stand-in's other commands too, so it leaves room for a slow start.
    await download("hang,work", 3_000);
    expect(fetches()).toHaveLength(2);
    expect(lines).toContain("visual: try 1 of 3 failed: stopped, not done after 3 s");
    expect(picture()).toBe("try 2");
    expect(readdirSync(join(folder, "cache"))).toEqual([LOCK.commit]);
  }, 30_000);

  it("ends what the git that hangs has started too", async () => {
    await download("hang,work", 3_000);
    const helper = Number(readFileSync(join(folder, "fetches.log.helper"), "utf8"));
    expect(helper).toBeGreaterThan(0);
    // Signal 0 only asks whether the process is there.
    await vi.waitFor(() => expect(() => process.kill(helper, 0)).toThrow(), 5_000);
  }, 30_000);

  it("works on the third try after two that failed, with a line for each", async () => {
    await download("fail,fail,work");
    expect(fetches()).toHaveLength(3);
    expect(lines.slice(0, -1)).toEqual([
      `visual: downloading baselines aaaaaaaaa from ${LOCK.repo}, try 1 of 3`,
      "visual: try 1 of 3 failed: git ended with 128",
      `visual: downloading baselines aaaaaaaaa from ${LOCK.repo}, try 2 of 3`,
      "visual: try 2 of 3 failed: git ended with 128",
      `visual: downloading baselines aaaaaaaaa from ${LOCK.repo}, try 3 of 3`,
    ]);
    expect(picture()).toBe("try 3");
  }, 30_000);

  it("gives up after three tries, says so and leaves nothing behind", async () => {
    await expect(download("fail,fail,fail,work")).rejects.toThrow(
      `the pictures to compare with could not be downloaded from ${LOCK.repo} (3 tries)`,
    );
    expect(fetches()).toHaveLength(3);
    expect(readdirSync(join(folder, "cache"))).toEqual([]);
  }, 30_000);

  it("tells git to give up on a stalled transfer", async () => {
    await download("work");
    expect(fetches()[0]).toContain("http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch");
  }, 30_000);

  it("replaces a half-finished folder and downloads a complete one once", async () => {
    mkdirSync(join(root, ".git"), { recursive: true });
    writeFileSync(join(root, "picture.png"), "half");
    await download("work");
    expect(picture()).toBe("try 1");
    await download("work");
    expect(fetches()).toHaveLength(1);
    expect(lines.at(-1)).toBe("visual: baselines aaaaaaaaa from the cache");
  }, 30_000);
});
