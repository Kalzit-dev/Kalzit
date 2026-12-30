import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { GATING, KNOWN_GLITCHES } from "./glitch-policy";
import {
  CATEGORIES,
  CHROMIUM_ONLY,
  type Glitch,
  type NotOpenedState,
  notApplicableMarkdown,
  notOpenedMarkdown,
  summarize,
  type TestGlitches,
  type UnusedAllowance,
} from "./glitches";

/** The attachment the fixture writes (support/test.ts); the reporter must not import the fixture. */
const ATTACHMENT = "glitches";
const NOT_OPENED = "not-opened";
const CONSOLE = "console-output";

/**
 * Collects the sentinels' findings of a run (support/glitches.ts) into `glitches.json` and
 * `glitches.md` in the run's output folder, and prints one summary line. Reports only: what fails
 * a test is decided in the fixture (support/glitch-policy.ts).
 */
export default class GlitchReporter implements Reporter {
  /**
   * By test id: a test counts once, however often it ran (a retry, a repeat); its last result
   * stands. A test in two projects has two ids, as it ran twice.
   */
  private readonly tests = new Map<string, TestGlitches | null>();
  /** By test id too: what a glitch walk did not open (glitch-rules.spec.ts). */
  private readonly notOpened = new Map<string, NotOpenedState[]>();
  /** The engines the tests ran in: some of the categories exist in Chromium only. */
  private readonly engines = new Set<string>();
  /** What the pages logged, which the UI sweep reports instead of failing on. */
  private readonly logged: { test: string; line: string }[] = [];
  private readonly started = Date.now();

  constructor(private readonly options: { outputDir?: string } = {}) {}

  onTestEnd(test: TestCase, result: TestResult): void {
    const use = test.parent.project()?.use;
    this.engines.add(use?.browserName ?? use?.defaultBrowserType ?? "chromium");
    const logged = result.attachments.find((one) => one.name === CONSOLE)?.body;
    if (logged !== undefined) {
      for (const line of JSON.parse(logged.toString("utf8")) as string[]) {
        this.logged.push({ test: test.titlePath().slice(2).join(" > "), line });
      }
    }
    const missed = result.attachments.find((one) => one.name === NOT_OPENED)?.body;
    this.notOpened.set(
      test.id,
      missed === undefined ? [] : (JSON.parse(missed.toString("utf8")) as NotOpenedState[]),
    );
    const attachment = result.attachments.find((one) => one.name === ATTACHMENT);
    if (attachment?.body === undefined) {
      this.tests.set(test.id, null);
      return;
    }
    const found = JSON.parse(attachment.body.toString("utf8")) as {
      open: Glitch[];
      allowed: (Glitch & { reason: string })[];
      unused?: UnusedAllowance[];
    };
    this.tests.set(test.id, {
      test: test
        .titlePath()
        .filter((part) => part !== "")
        .join(" > "),
      file: test.location.file.split(/[\\/]/).slice(-1)[0] ?? "",
      open: found.open,
      allowed: found.allowed,
      unused: found.unused ?? [],
    });
  }

  onEnd(result: FullResult): void {
    const outputDir = this.options.outputDir ?? join(import.meta.dirname, "..", ".output");
    const withFindings = [...this.tests.values()].filter((one) => one !== null);
    const summary = summarize(withFindings, this.tests.size, KNOWN_GLITCHES, GATING);
    const notOpened = [...this.notOpened.values()].flat();
    const engines = [...this.engines].sort();
    const notApplicable = engines
      .filter((engine) => engine !== "chromium")
      .flatMap((engine) => CHROMIUM_ONLY.map((one) => ({ engine, ...one })));
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(
      join(outputDir, "glitches.json"),
      `${JSON.stringify({ status: result.status, durationMs: Date.now() - this.started, ...summary.json, notOpened, notApplicable, logged: this.logged }, null, 2)}\n`,
    );
    writeFileSync(
      join(outputDir, "glitches.md"),
      `${summary.markdown}${notApplicableMarkdown(engines)}${notOpenedMarkdown(notOpened)}`,
    );
    const counts = CATEGORIES.map((category) => `${category} ${summary.json.counts[category]}`);
    process.stdout.write(
      `\nGlitch sentinels: ${summary.json.findings} findings in ${summary.json.testsWithFindings} of ${this.tests.size} tests (${counts.join(", ")}; not known: ${summary.json.newFindings}; not opened: ${notOpened.length}); ${join(outputDir, "glitches.md")}\n`,
    );
  }

  printsToStdio(): boolean {
    return false;
  }
}
