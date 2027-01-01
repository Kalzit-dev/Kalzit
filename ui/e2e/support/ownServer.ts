import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import { request } from "@playwright/test";
import { OUTPUT_DIR, serverEnv, stop, waitForAddress } from "../global-setup";
import { OWNER } from "./api";
import { expect, test } from "./test";

/**
 * A Kalzit server for the spec file that calls this, for specs that change a setting of the whole
 * server: on the run's server other specs have pages open meanwhile, which would ask for what was
 * just switched off. It has the usual owner (`OWNER`), and `baseURL`, `Api.owner()` and `pageAs`
 * reach it. Call it before the file's own `beforeAll`, and keep the file's tests in one worker
 * (`mode: "default"` or `"serial"`), which then has one server.
 */
export function onOwnServer(name: string): void {
  let child: ChildProcess | undefined;
  let before: string | undefined;

  test.beforeAll(async () => {
    const exe = process.env.KALZIT_E2E_EXE;
    const run = process.env.KALZIT_E2E_RUN;
    if (exe === undefined || run === undefined) {
      throw new Error("global setup did not name the binary and run folder");
    }
    // A folder per start: after a failed test the next one runs in a new worker, which starts anew.
    const folder = `${name}-${randomBytes(4).toString("hex")}`;
    const dir = join(run, folder);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const token = randomBytes(12).toString("hex");
    const log = createWriteStream(join(OUTPUT_DIR, `server-${folder}.log`));
    child = spawn(exe, ["serve"], {
      cwd: dir,
      env: serverEnv({
        KALZIT_SERVER_HTTP_ADDR: "127.0.0.1:0",
        KALZIT_PATHS_DATA_DIR: join(dir, "data"),
        KALZIT_SETUP_TOKEN: token,
        KALZIT_SECRETS_KEY: randomBytes(32).toString("base64"),
        KALZIT_SETTING_APPEARANCE_DEFAULT_LANGUAGE: "en",
        KALZIT_LOG_LEVEL: "info",
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const origin = await waitForAddress(child, (text) => log.write(text));
    const api = await request.newContext({ baseURL: origin });
    const setup = await api.post("/api/setup", { data: { token, ...OWNER } });
    expect(setup.ok(), await setup.text()).toBe(true);
    await api.dispose();
    before = process.env.KALZIT_E2E_URL;
    process.env.KALZIT_E2E_URL = origin;
  });

  test.afterAll(async () => {
    if (before !== undefined) process.env.KALZIT_E2E_URL = before;
    if (child !== undefined) await stop(child);
  });
}
