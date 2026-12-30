import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errors, type Page } from "@playwright/test";
import {
  CLOSE_LABELS,
  FIELD_FOCUSABLE,
  GLITCH_THEMES,
  GLITCH_WIDTHS,
  type GlitchTheme,
  type GlitchViolation,
  judgeGlitches,
  measureFieldRings,
  measureGlitches,
  WRAP_MAX_ITEMS,
  WRAP_MIN_WIDTH,
  WRAP_SHORT_LABEL,
} from "./support/glitch-rules";
import { GLITCH_STATES, PLUGIN_BINARY, SWEEP_STATES } from "./support/glitch-states";
import { fixGuardClock } from "./support/guard-clock";
import {
  guardVerdict,
  type NotOpened,
  openSweepPage,
  readKnown,
  settle,
  signInGuard,
} from "./support/guard-pages";
import {
  DATA_GRID,
  FIELD_TEXT_PX,
  judge,
  measurePhone,
  PHONE_WIDTHS,
  phoneContext,
  phoneHeight,
  ratchet,
  ratchetByElement,
  ratchetMessage,
  type Seen,
  TAP_TARGET_PX,
} from "./support/layout-rules";
import { readRouteSeed } from "./support/routeSeed";
import { REPORTING, SWEEP_MODE } from "./support/sweep-mode";
import { type Blocked, judgeMenu } from "./support/sweep-seen";
import { expect, NOT_OPENED_ATTACHMENT, test } from "./support/test";
import { GUARD_PAGES } from "./sweep/more-pages";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * The glitch rules (support/glitch-rules.ts: scroll inside scroll, a focus ring that leaves out
 * part of its field, a double frame, overlap, clipped text, outside its frame, a pane taller than
 * its content, misaligned start edges, a Close at a dialog's foot, buttons broken over lines) on
 * every page of the sweep's list and on the opened states of support/glitch-states.ts, at 360,
 * 390, 900, 1280, 1500 and 2560 px, in the light and the dark theme. On each page the menus, pickers
 * and popovers of the main area (on Start also those of the shell) are opened one by one at 360
 * and 1280 px and checked in both themes. The focus rings are measured in the light theme (the
 * ring's geometry does not change with the colours).
 *
 * 360 and 390 px run on a phone: a test of their own per page and state, in a phone context
 * (touch, mobile viewport, so `pointer: coarse` applies) at the phones' heights. There the phone
 * rules of support/layout-rules.ts (`measurePhone`: page-overflow-x, tabs-cut, tap-target,
 * field-zoom, table-sideways) are checked too, in the light theme, on the page and on every opened
 * state, against a list of their own keyed by element (phone-rules.known.json, `ratchetByElement`).
 *
 * Tagged @glitch; the full suite runs all of them, the fast gate the @smoke subset (four pages,
 * the Add pane and the graph canvas' "Most important nodes"). A violation fails the test unless
 * it is known (glitch-rules.known.json); a known one that is gone fails it too, until its entry
 * is removed, so the list only shrinks.
 *
 * With `KALZIT_GLITCH_SWEEP=<folder>` every finding is also written to `<folder>/findings/` with a
 * picture of the screen in which it is outlined (`ui/e2e/tools/glitch-sweep-report.mjs` turns
 * them into the findings file and the seed of the list).
 *
 * A menu or dialog that did not open, or was left out over the limit of MAX_TRIGGERS, is named with
 * its reason in the run's glitch report ("Not opened" in glitches.md; support/glitch-reporter.ts).
 * A named state has to open at every width it declares. The UI sweep (support/sweep-mode.ts)
 * writes the findings down instead of failing, walks the pages of its own too (GUARD_PAGES), can
 * do so in German, and opens every trigger, with the keyboard or on a page opened anew when it
 * has to; its report fails on what still did not open.
 */

const LIST = "glitch-rules.known.json";
const KNOWN = readKnown(LIST);
const PHONE_LIST = "phone-rules.known.json";
const PHONE_KNOWN = readKnown(PHONE_LIST);
/** The widths on a desktop; the phone widths run in tests of their own. */
const DESKTOP_WIDTHS: readonly number[] = GLITCH_WIDTHS.filter(
  (width) => !PHONE_WIDTHS.includes(width),
);
/** A width's viewport height: the phone's own, 900 px on a desktop. */
const heightAt = (width: number) => (PHONE_WIDTHS.includes(width) ? phoneHeight(width) : 900);
const SWEEP_DIR = process.env.KALZIT_GLITCH_SWEEP ?? "";

/** The fast gate's pages: Start with the shell's menus, a dashboard, the settings frame. */
const SMOKE = new Set(["home", "dashboard", "general settings", "account"]);
/** The widths at which every menu, picker and popover of a page is opened. */
const TRIGGER_WIDTHS: readonly number[] = [360, 1280];
/** Triggers opened per page and width; the UI sweep opens all of them. */
const MAX_TRIGGERS = REPORTING ? Number.POSITIVE_INFINITY : 6;
/** A page's or state's time: longer in the sweep, which opens more. */
const TEST_MS = (REPORTING ? 45 : 10) * 60_000;
/** Elements focused one by one for the rings, per state. */
const MAX_FIELD_RINGS = REPORTING ? 10_000 : 300;
/**
 * How long a dialog may take to show after its button (Share loads its code on the first open,
 * about 300 ms). A trigger that tells nothing about being open (`aria-haspopup="dialog"` without
 * `aria-expanded`) is waited on until its dialog shows, or skipped: measured before, the state was the page
 * without it, and the Escape that closes it came before it, so it stayed open over the next
 * widths and swallowed every click there.
 */
const DIALOG_OPEN_MS = 5_000;

/** What a dialog button may open: a dialog, or the kit's drawer (a sheet from below on a phone). */
const DIALOGS = ".dialog-backdrop, .drawer, .palette__backdrop";
/** Settled: two measurements, a frame apart, find the same. At most this many tries. */
const SETTLE_TRIES = 10;
/**
 * Left out: the help tips. Whether one shows depends on what the owner account, which every test
 * shares, has seen and closed before (help/tips.ts), so the same page differs from run to run.
 */
const VOLATILE = ".help-tip";
/**
 * What opens something: a menu, a listbox, a dialog, a disclosure. Not the top bar's search
 * opener, which stands on every page: the command palette it opens is a state of its own
 * ("command palette" in glitch-states.ts, at every width), and left open it would cover the
 * triggers after it.
 */
const TRIGGER =
  'button[aria-haspopup]:not([aria-haspopup="false"]):not([disabled]):not(.top-bar__search), button[aria-expanded="false"]:not([disabled])';

// A state that does not exist at a width (a button only on wide screens) fails fast, not at the
// test's timeout.
// On the guard server and its seed alone (support/guard-server.ts): what other specs make on the
// run's server never reaches the pages measured here.
test.use({ reducedMotion: "reduce", actionTimeout: 15_000, guardServer: true });
// The same times at every hour of a run (support/guard-clock.ts).
test.beforeEach(async ({ context }) => {
  await fixGuardClock(context);
});

test("every known glitch names a page or state and a width this spec checks @smoke @glitch", () => {
  const names = new Set([
    ...SWEEP_PAGES.map((one) => one.name),
    ...GLITCH_STATES.map((s) => s.name),
  ]);
  const strays = KNOWN.filter(
    (entry) =>
      !names.has(entry.page) ||
      !(GLITCH_WIDTHS as readonly number[]).includes(entry.width) ||
      entry.reason.trim() === "",
  ).map((entry) => `${entry.page} at ${entry.width} px: ${entry.rule} ${entry.element}`);
  expect(strays, `entries in ${LIST} this spec never checks`).toEqual([]);
  const phoneStrays = PHONE_KNOWN.filter(
    (entry) =>
      !names.has(entry.page) || !PHONE_WIDTHS.includes(entry.width) || entry.reason.trim() === "",
  ).map((entry) => `${entry.page} at ${entry.width} px: ${entry.rule} ${entry.element}`);
  expect(phoneStrays, `entries in ${PHONE_LIST} this spec never checks`).toEqual([]);
});

interface Finding {
  page: string;
  state: string;
  width: number;
  theme: GlitchTheme;
  rule: string;
  element: string;
  detail: string;
  shot: string;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

async function measure(page: Page, width: number, rings: boolean): Promise<GlitchViolation[]> {
  let last = "";
  let violations: GlitchViolation[] = [];
  for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
    await settle(page);
    violations = judgeGlitches(
      await page.evaluate(measureGlitches, {
        width,
        closeLabels: CLOSE_LABELS,
        volatile: VOLATILE,
        wrapMinWidth: WRAP_MIN_WIDTH,
        wrapMaxItems: WRAP_MAX_ITEMS,
        wrapShortLabel: WRAP_SHORT_LABEL,
      }),
    );
    const text = violations
      .map((one) => `${one.rule} ${one.element}`)
      .sort()
      .join("\n");
    if (text === last) {
      break;
    }
    last = text;
    await page.waitForTimeout(100);
  }
  if (rings) {
    // A key first: focus() then shows the ring as keyboard focus does.
    await page.keyboard.press("Shift");
    violations.push(
      ...judgeGlitches(
        await page.evaluate(measureFieldRings, { focus: FIELD_FOCUSABLE, max: MAX_FIELD_RINGS }),
      ),
    );
  }
  return violations;
}

/** A picture of the screen with the found elements outlined; returns its path. */
async function shoot(page: Page, file: string, violations: GlitchViolation[]): Promise<string> {
  const path = join(SWEEP_DIR, "shots", file);
  await page.evaluate(
    (boxes) => {
      for (const box of boxes) {
        const mark = document.createElement("div");
        mark.setAttribute("data-glitch-mark", "");
        Object.assign(mark.style, {
          position: "fixed",
          left: `${box.x - 2}px`,
          top: `${box.y - 2}px`,
          width: `${box.width + 4}px`,
          height: `${box.height + 4}px`,
          outline: "2px solid #e0249a",
          pointerEvents: "none",
          zIndex: "2147483647",
        });
        document.body.append(mark);
      }
    },
    violations.map((one) => one.box),
  );
  await page.screenshot({ path, timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => {
    for (const mark of document.querySelectorAll("[data-glitch-mark]")) mark.remove();
  });
  return path;
}

/** The phone rules of a page as it stands, once two measurements a frame apart agree. */
async function measurePhoneRules(page: Page): Promise<Seen["violation"][]> {
  let last = "";
  let violations: Seen["violation"][] = [];
  for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
    await settle(page);
    violations = judge(
      await page.evaluate(measurePhone, {
        tapTargetPx: TAP_TARGET_PX,
        fieldTextPx: FIELD_TEXT_PX,
        dataGrid: DATA_GRID,
      }),
    );
    const text = violations
      .map((one) => `${one.rule} ${one.element}`)
      .sort()
      .join("\n");
    if (text === last) {
      break;
    }
    last = text;
    await page.waitForTimeout(100);
  }
  return violations;
}

class Sweep {
  readonly seen: Seen[] = [];
  /** What the phone rules found (phone widths, light theme). */
  readonly phoneSeen: Seen[] = [];
  readonly findings: Finding[] = [];
  /** Menus, dialogs and states that did not open or were left out, with the reason. */
  readonly notOpened: NotOpened[] = [];
  constructor(readonly name: string) {}

  /** Notes what did not open, once per width and reason. */
  missed(width: number, what: string, reason: string, blocked = false): void {
    const one = { page: this.name, width, what, reason };
    this.notOpened.push(blocked ? { ...one, blocked } : one);
  }

  async check(page: Page, width: number, theme: GlitchTheme, state: string): Promise<void> {
    await page.emulateMedia({ colorScheme: theme });
    const violations = await measure(page, width, theme === "light");
    const where = state === "" ? theme : `${theme}, ${state}`;
    if (theme === "light" && PHONE_WIDTHS.includes(width)) {
      for (const violation of await measurePhoneRules(page)) {
        this.phoneSeen.push({ page: this.name, width, where, violation });
      }
    }
    for (const violation of violations) {
      this.seen.push({
        page: this.name,
        width,
        where,
        violation: { rule: violation.rule, element: violation.element, detail: violation.detail },
      });
    }
    if (SWEEP_DIR !== "" && violations.length > 0) {
      const file = `${slug(this.name)}--${width}-${theme}${state === "" ? "" : `--${slug(state)}`}.png`;
      const shot = await shoot(page, file, violations);
      for (const violation of violations) {
        this.findings.push({
          page: this.name,
          state,
          width,
          theme,
          rule: violation.rule,
          element: violation.element,
          detail: violation.detail,
          shot,
        });
      }
    }
  }

  async write(): Promise<void> {
    if (this.notOpened.length > 0) {
      await test.info().attach(NOT_OPENED_ATTACHMENT, {
        body: JSON.stringify(this.notOpened),
        contentType: "application/json",
      });
    }
    if (SWEEP_DIR === "") return;
    mkdirSync(join(SWEEP_DIR, "findings"), { recursive: true });
    writeFileSync(
      join(SWEEP_DIR, "findings", `${slug(this.name)}.json`),
      `${JSON.stringify(this.findings, null, 2)}\n`,
    );
  }
}

interface TriggerKey {
  /** Where it sits (parent and own tag and classes) and its name with data parts left out. */
  key: string;
  /** Its name as shown, for the state's label. */
  label: string;
}

/**
 * Runs in the page: the visible triggers in `scope` in document order, each with a key that stays
 * the same while menus open and close and from run to run: rows' own names (quoted parts, words
 * with digits) are left out, so a list of rows' action menus is one key. With `mark`, the first
 * trigger with that key gets `data-glitch-trigger` (and no other element keeps it).
 */
function readTriggers(args: {
  scope: string;
  selector: string;
  mark: string | null;
}): TriggerKey[] {
  const STATE = /--|^is-|active|open|selected|current|pressed|checked|expanded/;
  const part = (element: Element) => {
    const classes = Array.from(element.classList)
      .filter((name) => !STATE.test(name))
      .slice(0, 2);
    return [element.tagName.toLowerCase(), ...classes].join(".");
  };
  const nameOf = (element: Element) => {
    const labelledBy = (element.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) => (id === "" ? "" : (document.getElementById(id)?.textContent ?? "")))
      .join(" ");
    return (
      element.getAttribute("aria-label") ??
      (labelledBy.trim() === "" ? null : labelledBy) ??
      element.getAttribute("title") ??
      element.textContent ??
      ""
    )
      .replace(/\s+/g, " ")
      .trim();
  };
  const plain = (name: string) =>
    name
      .replace(/[“"„'‚‘][^”"“'’‘]*[”"“'’‘]/g, "…")
      .split(" ")
      .map((word) => (/\d/.test(word) ? "#" : word))
      .join(" ")
      .slice(0, 40);
  for (const old of document.querySelectorAll("[data-glitch-trigger]")) {
    old.removeAttribute("data-glitch-trigger");
  }
  const found: TriggerKey[] = [];
  for (const root of document.querySelectorAll(args.scope)) {
    for (const element of root.querySelectorAll(args.selector)) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const parent = element.parentElement;
      let key = `${parent === null ? "" : `${part(parent)} > `}${part(element)} ${plain(nameOf(element))}`;
      // Without a name (an icon alone), siblings alike are told apart by their place among them.
      if (nameOf(element) === "" && parent !== null) {
        const alike = Array.from(parent.children).filter(
          (other) =>
            other.matches(args.selector) && part(other) === part(element) && nameOf(other) === "",
        );
        key += `#${alike.indexOf(element) + 1}`;
      }
      if (args.mark !== null && key === args.mark && !found.some((one) => one.key === key)) {
        element.setAttribute("data-glitch-trigger", "");
      }
      found.push({ key, label: nameOf(element).slice(0, 40) });
    }
  }
  return found;
}

/**
 * The triggers to open on a page: collected once, one per key, at most MAX_TRIGGERS; the ones over
 * that limit are answered apart, to be reported.
 */
async function collectTriggers(
  page: Page,
  scope: string,
): Promise<{ open: TriggerKey[]; over: TriggerKey[] }> {
  const all = await page.evaluate(readTriggers, { scope, selector: TRIGGER, mark: null });
  const keys = new Set<string>();
  const unique = all.filter((one) => {
    if (keys.has(one.key)) return false;
    keys.add(one.key);
    return true;
  });
  return { open: unique.slice(0, MAX_TRIGGERS), over: unique.slice(MAX_TRIGGERS) };
}

const nameOfTrigger = (one: TriggerKey) => (one.label === "" ? one.key : one.label);

/**
 * Opens the first trigger with this key; answers whether it opened, or why not: there is no such
 * trigger now, it did not open, or it led elsewhere.
 */
async function openTrigger(
  page: Page,
  scope: string,
  wanted: TriggerKey,
): Promise<{ opened: boolean; reason: string }> {
  const missed = (reason: string) => ({ opened: false, reason });
  const now = await page.evaluate(readTriggers, { scope, selector: TRIGGER, mark: wanted.key });
  if (!now.some((one) => one.key === wanted.key)) {
    return missed("it was gone or already open when its turn came");
  }
  const trigger = page.locator("[data-glitch-trigger]");
  const url = page.url();
  const opensDialog =
    (await trigger.getAttribute("aria-haspopup")) === "dialog" &&
    (await trigger.getAttribute("aria-expanded")) === null;
  const dialogsBefore = await page.locator(DIALOGS).count();
  const clicked = await trigger.click({ timeout: 3_000 }).then(
    () => true,
    () => false,
  );
  if (!clicked) {
    const reason = (element: Element) => {
      if (element.matches(":disabled, [aria-disabled='true']")) return "it is disabled";
      // The phone's navigation is a dialog that stays in the page, inert, while it is closed.
      const modals = Array.from(
        document.querySelectorAll("dialog[open], [aria-modal='true']"),
      ).filter((one) => one.closest("[inert]") === null);
      return modals.some((one) => !one.contains(element)) ? "an open dialog covers it" : "";
    };
    const why = await trigger
      .evaluate(reason, undefined, { timeout: 1_000 })
      .catch(() => "it went away before the click");
    return missed(why === "" ? "it took no click within 3 s" : why);
  }
  // A dialog that never showed is no opened state: skipped, as a click that failed.
  const shown =
    !opensDialog ||
    (await page
      .locator(DIALOGS)
      .nth(dialogsBefore)
      .waitFor({ state: "visible", timeout: DIALOG_OPEN_MS })
      .then(
        () => true,
        () => false,
      ));
  await settle(page);
  if (page.url() !== url) {
    await page.goBack();
    await settle(page);
    return missed("it led to another address");
  }
  if (!shown) return missed(`its dialog did not show within ${DIALOG_OPEN_MS / 1000} s`);
  // Measured all the same, as the page then is; the report says that nothing opened.
  const closed = await page.evaluate(
    () =>
      document.querySelector("[data-glitch-trigger]")?.getAttribute("aria-expanded") === "false",
  );
  return { opened: true, reason: closed ? "it still says it is closed after the click" : "" };
}

/** What an open trigger looks like: the ones TRIGGER leaves out because they are open already. */
const OPENED = 'button[aria-expanded="true"]:not([disabled])';

/** The pages of the sweep that are a dialog: what lies behind it is out of reach on purpose. */
const DIALOG_PAGES = new Set(["add member", "decline registration", "share dialog"]);

/** Why nobody can press the marked trigger; "" when somebody can. Runs in the page. */
function whyBlocked(element: Element): Blocked {
  if (element.matches(":disabled, [aria-disabled='true']")) return "off";
  // The phone's navigation is a dialog that stays in the page, inert, while it is closed.
  const modals = Array.from(document.querySelectorAll("dialog[open], [aria-modal='true']")).filter(
    (one) => one.closest("[inert]") === null,
  );
  return modals.some((one) => !one.contains(element)) ? "covered" : "";
}

/** Whether a dialog lies over the page. */
const dialogOpen = (page: Page): Promise<boolean> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("dialog[open], [aria-modal='true']")).some(
      (one) => one.closest("[inert]") === null,
    ),
  );

/** What lies over the middle of the marked trigger, for the report. Runs in the page. */
function whatCovers(element: Element): string {
  const box = element.getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (top === null) return "it lies outside the window";
  if (element.contains(top)) return "nothing covers it";
  return `${top.tagName.toLowerCase()}.${Array.from(top.classList).join(".")} covers it`;
}

interface Outcome {
  opened: boolean;
  reason: string;
  /** Nobody could open it as the page stands. */
  blocked: boolean;
}

/**
 * Opens a trigger in the UI sweep, where each has to open: one that is open already is checked
 * as it is, one that went with a trigger before it is looked for on the page opened anew
 * (`again`), and one that takes no click is pressed with the keyboard. It is scrolled to before
 * the click, as a person does: a list closes when the page scrolls, and the scroll of the click
 * itself was told to the page after it had opened. One out of reach is judged on the page opened
 * anew, so nothing an earlier trigger left behind counts as the page's own (`judgeMenu`).
 */
async function openInSweep(
  page: Page,
  scope: string,
  wanted: TriggerKey,
  again: () => Promise<void>,
  ownDialog: boolean,
): Promise<Outcome> {
  const none = (reason: string, blocked = false): Outcome => ({ opened: false, reason, blocked });
  const done: Outcome = { opened: true, reason: "", blocked: false };
  const has = async (selector: string) =>
    (await page.evaluate(readTriggers, { scope, selector, mark: wanted.key })).some(
      (one) => one.key === wanted.key,
    );
  const trigger = page.locator("[data-glitch-trigger]");
  for (let fresh = false; ; fresh = true) {
    if (await has(TRIGGER)) {
      const verdict = judgeMenu(await trigger.evaluate(whyBlocked), fresh, ownDialog);
      if (verdict.kind === "press") break;
      if (verdict.kind === "missed") return none(verdict.reason, verdict.blocked);
    } else {
      if (await has(OPENED)) return done;
      if (fresh) return none("it is gone, also on the page opened anew");
    }
    await again();
    await settle(page);
  }
  const url = page.url();
  const opensDialog =
    (await trigger.getAttribute("aria-haspopup")) === "dialog" &&
    (await trigger.getAttribute("aria-expanded")) === null;
  const dialogs = page.locator(DIALOGS);
  const before = await dialogs.count();
  /** Whether it opened after the press just made. */
  const opened = async (): Promise<boolean> => {
    if (opensDialog) {
      const dialog = dialogs.nth(before);
      return dialog.waitFor({ state: "visible", timeout: DIALOG_OPEN_MS }).then(
        () => true,
        () => false,
      );
    }
    await settle(page);
    // A trigger that is gone, or says nothing about being open, did what it does.
    return page.evaluate(
      () =>
        document.querySelector("[data-glitch-trigger]")?.getAttribute("aria-expanded") !== "false",
    );
  };
  const tried: string[] = [];
  for (const press of ["click", "Enter"] as const) {
    const pressed = await (press === "click"
      ? trigger
          .scrollIntoViewIfNeeded({ timeout: 3_000 })
          .then(() => settle(page))
          .then(() => trigger.click({ timeout: 3_000 }))
      : trigger.press("Enter", { timeout: 3_000 })
    ).then(
      () => true,
      () => false,
    );
    if (!pressed) {
      const why = await trigger
        .evaluate(whatCovers, undefined, { timeout: 1_000 })
        .catch(() => "it is gone");
      tried.push(`no ${press} within 3 s: ${why}`);
      continue;
    }
    const isOpen = await opened();
    if (page.url() !== url) {
      await again();
      await settle(page);
      return none("it led to another address");
    }
    if (isOpen) return done;
    tried.push(`closed after ${press}`);
  }
  return none(tried.join("; "));
}

/** Closes what a trigger opened: Escape, and a click on what is still expanded. */
async function closeTrigger(page: Page, scope: string, url: string): Promise<void> {
  await page.keyboard.press("Escape");
  await settle(page);
  const still = page
    .locator(scope)
    .locator('button[aria-expanded="true"]')
    .filter({ visible: true });
  if ((await still.count()) > 0) {
    await still
      .first()
      .click({ timeout: 2_000 })
      .catch(() => {});
    await settle(page);
  }
  if (page.url() !== url) {
    await page.goto(url);
    await settle(page);
  }
}

/** How long the app's frame may take to follow the window. */
const FRAME_MS = 10_000;

/**
 * Until the app's frame took the window's new width: WebKit now and then tells the page of it
 * late (0.8 s was seen), and what stands there until then is the layout of the width before.
 * Answers whether it did.
 */
async function frameFollows(page: Page): Promise<boolean> {
  const followed = page.waitForFunction(
    () => {
      const sidebar = document.querySelector(".shell__sidebar");
      const wide = matchMedia("(width >= 48rem)").matches;
      return sidebar === null || (sidebar.getAttribute("role") === "banner") === wide;
    },
    undefined,
    { timeout: FRAME_MS },
  );
  return followed.then(
    () => true,
    (error: unknown) => {
      if (error instanceof errors.TimeoutError) return false;
      throw error;
    },
  );
}

/**
 * Checks a page at every width and theme. `reopen` opens a named state again at each width (a
 * popover closes when the window changes); it answers false where the state did not open.
 */
async function sweepState(
  page: Page,
  sweep: Sweep,
  widths: readonly number[],
  triggerScope: string | null,
  options: {
    reopen?: (width: number) => Promise<boolean>;
    /** Opens the page anew, for a trigger that went with the one before it (UI sweep). */
    again?: () => Promise<void>;
  },
): Promise<void> {
  const { reopen, again } = options;
  for (const width of widths) {
    await page.setViewportSize({ width, height: heightAt(width) });
    if (REPORTING && !(await frameFollows(page))) {
      sweep.missed(width, "the page", `its layout did not follow within ${FRAME_MS / 1000} s`);
      continue;
    }
    if (reopen !== undefined && !(await reopen(width))) continue;
    const url = page.url();
    const ownDialog = DIALOG_PAGES.has(sweep.name);
    /** The page opened anew when a dialog stands over it that does not belong there, or is gone. */
    const cleared = async () => {
      if (!REPORTING || again === undefined || (await dialogOpen(page)) === ownDialog) return;
      await again();
      await settle(page);
    };
    await cleared();
    if (REPORTING && again !== undefined && (await dialogOpen(page)) !== ownDialog) {
      const why = ownDialog ? "its dialog is not open" : "a dialog that is not its own covers it";
      sweep.missed(width, "the page", `${why}, also on the page opened anew`);
    }
    for (const theme of GLITCH_THEMES) {
      await sweep.check(page, width, theme, "");
    }
    if (triggerScope === null || !TRIGGER_WIDTHS.includes(width)) continue;
    await page.emulateMedia({ colorScheme: "light" });
    const triggers = await collectTriggers(page, triggerScope);
    for (const one of triggers.over) {
      sweep.missed(width, nameOfTrigger(one), `over the limit of ${MAX_TRIGGERS} per page`);
    }
    for (const wanted of triggers.open) {
      const { opened, reason, blocked } =
        REPORTING && again !== undefined
          ? await openInSweep(page, triggerScope, wanted, again, ownDialog)
          : { ...(await openTrigger(page, triggerScope, wanted)), blocked: false };
      if (reason !== "") sweep.missed(width, nameOfTrigger(wanted), reason, blocked);
      if (!opened) continue;
      for (const theme of GLITCH_THEMES) {
        await sweep.check(page, width, theme, `opened "${nameOfTrigger(wanted)}"`);
      }
      await page.emulateMedia({ colorScheme: "light" });
      await closeTrigger(page, triggerScope, url);
      await cleared();
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function verdict(sweep: Sweep, widths: readonly number[]): Promise<void> {
  await sweep.write();
  const result = ratchet(sweep.name, widths, sweep.seen, KNOWN);
  const phone = ratchetByElement(sweep.name, widths, sweep.phoneSeen, PHONE_KNOWN);
  const message = [
    ratchetMessage(result, `e2e/${LIST}`),
    ratchetMessage(phone, `e2e/${PHONE_LIST}`),
  ]
    .filter((part) => part !== "")
    .join("\n");
  guardVerdict({
    guard: "glitch-rules",
    run: widths.join(" "),
    page: sweep.name,
    widths,
    unexpected: [...result.unexpected, ...phone.unexpected],
    fixed: [...result.fixed, ...phone.fixed],
    message,
    notOpened: sweep.notOpened,
  });
}

/** The two runs of every page and state: on a phone, then on a desktop. */
const DEVICES = [
  {
    label: "on a phone",
    widths: PHONE_WIDTHS,
    context: phoneContext(SWEEP_MODE.browser),
    openAt: 360,
  },
  {
    label: "on a desktop",
    widths: DESKTOP_WIDTHS,
    context: { isMobile: false, hasTouch: false },
    // A desktop window narrowed to 360 px, then widened, as the walk did before the phone tests:
    // some pages keep what they were opened at (an editor's collapsed split, a narrow trace
    // grid), and the list holds what they show then.
    openAt: 360,
  },
] as const;

for (const device of DEVICES) {
  test.describe(device.label, () => {
    test.use({
      ...device.context,
      viewport: { width: device.widths[0] ?? 0, height: heightAt(device.widths[0] ?? 0) },
    });
    const at = `${device.widths.join(", ")} px`;

    for (const one of GUARD_PAGES) {
      const tag = SMOKE.has(one.name) ? " @smoke" : "";
      test(`${one.name}: no glitches at ${at}, light and dark @glitch${tag}`, async ({
        page,
        browser,
      }) => {
        test.setTimeout(TEST_MS);
        const { opened, close, again } = await openSweepPage(page, browser, one, device.openAt, {
          height:
            PHONE_WIDTHS.includes(device.openAt) && device.context.hasTouch
              ? phoneHeight(device.openAt)
              : 900,
          context: device.context,
        });
        const sweep = new Sweep(one.name);
        try {
          const scope = one.name === "home" ? "body" : "main";
          const reopen = async () => {
            await again();
            return true;
          };
          await sweepState(
            opened,
            sweep,
            device.widths,
            scope,
            one.perWidth === true ? { again, reopen } : { again },
          );
        } finally {
          await close();
        }
        await verdict(sweep, device.widths);
      });
    }

    for (const state of REPORTING ? SWEEP_STATES : GLITCH_STATES) {
      const widths = device.widths.filter((width) => state.widths.includes(width));
      if (widths.length === 0) continue;
      const tag = state.smoke === true ? " @smoke" : "";
      test(`${state.name}: no glitches at ${at}, light and dark @glitch${tag}`, async ({
        page,
        consoleGuard,
      }) => {
        // Software WebGL's performance note while Sigma reads its picking buffer (graph.spec.ts).
        if (state.plugin === true) {
          consoleGuard.allow(
            /^warning: \[\.WebGL-0x[0-9a-f]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels/,
          );
        }
        test.skip(
          state.plugin === true && PLUGIN_BINARY === "",
          "KALZIT_E2E_PLUGIN_BINARY is not set: the test plugin was not built",
        );

        test.setTimeout(TEST_MS);
        const first = widths[0] ?? 0;
        await page.setViewportSize({ width: first, height: heightAt(first) });
        await signInGuard(page);
        const world = readRouteSeed().world;
        const sweep = new Sweep(state.name);
        const reopen = async (width: number) => {
          try {
            await state.open(page, world, SWEEP_MODE.language);
            return true;
          } catch (error) {
            const text = error instanceof Error ? error.message : String(error);
            sweep.missed(width, `state "${state.name}"`, text.slice(0, 400));
            return false;
          }
        };
        await sweepState(page, sweep, widths, null, { reopen });
        if (!REPORTING) {
          expect(sweep.notOpened, `${state.name} did not open at a width it declares`).toEqual([]);
        }
        await verdict(sweep, widths);
      });
    }
  });
}
