import type { Locator, Page } from "@playwright/test";
import { Api, SQL, unique } from "./support/api";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { expect, signInOwner, test } from "./support/test";

/**
 * How the alerting screens hold at a phone's, a medium and a wide window's width (the UI pass of
 * 2026-11, docs/quality/ui-pass-2026-11.md, carried over to the screens of board Redesign089):
 * no list widens the page or is cut off, a rule's row stays short at 1024 px, a policy says its own
 * times as one sentence, and the rule editor's choices are as wide as their options.
 */

let owner: Api;
let ruleName: string;
let ruleId: string;
let pointName: string;
let policyName: string;
let ownPolicyName: string;
let comment: string;
let silenceEnds: number;
/** What this file made, taken away again in afterAll: other files share the organization. */
const made = {
  rules: [] as string[],
  policies: [] as string[],
  points: [] as string[],
  silences: [] as string[],
};
const org = (path: string) => `/api/orgs/${owner.orgId}${path}`;

test.beforeAll(async ({ world }) => {
  owner = await Api.owner();
  const id = async (answer: { status(): number; json(): Promise<unknown> }) => {
    expect([200, 201]).toContain(answer.status());
    return ((await answer.json()) as { id: string }).id;
  };
  await owner.context.put(org(`/datasources/${world.sourceId}/alerting`), {
    data: { enabled: true },
  });
  // A label value of this run alone, so nothing here matches what another file or worker made.
  const team = unique("lager").replace(/[^a-z0-9_]/gi, "_");
  pointName = unique("Bereitschaft Lager");
  made.points.push(
    await id(
      await owner.context.post(org("/alerting/contact-points"), {
        data: {
          name: pointName,
          kind: "webhook",
          language: "en",
          url: "http://127.0.0.1:9/kalzit",
        },
      }),
    ),
  );
  // The source's name is a long one, as people give them (support/test.ts).
  ruleName = unique("Umsatz Nord");
  ruleId = await id(
    await owner.context.post(org("/alerting/rules"), {
      data: {
        name: ruleName,
        datasourceId: world.sourceId,
        query: { query: { sql: SQL.series }, steps: [], variables: { region: "Nord" } },
        reduce: { shape: "frame", function: "max" },
        condition: { op: "gt", value: 1_000_000 },
        labels: { team },
      },
    }),
  );
  made.rules.push(ruleId);
  const policies = (await (await owner.context.get(org("/alerting/policies"))).json()) as {
    items: { id: string; isRoot: boolean }[];
  };
  const parentId = policies.items.find((item) => item.isRoot)?.id ?? "";
  // One policy that leaves grouping and times to the one above ...
  policyName = unique("Lager");
  made.policies.push(
    await id(
      await owner.context.post(org("/alerting/policies"), {
        data: { parentId, name: policyName, matchers: [{ label: "team", op: "=", value: team }] },
      }),
    ),
  );
  // ... and one that sets all four itself (it matches no rule).
  ownPolicyName = unique("Eigene Zeiten");
  made.policies.push(
    await id(
      await owner.context.post(org("/alerting/policies"), {
        data: {
          parentId,
          name: ownPolicyName,
          matchers: [{ label: "layout", op: "=", value: team }],
          groupBy: ["alertname"],
          groupWaitSecs: 60,
          groupIntervalSecs: 600,
          repeatIntervalSecs: 7200,
        },
      }),
    ),
  );
  comment = unique("Wartung am Lagerrechner");
  silenceEnds = lateEvening(Date.now());
  made.silences.push(
    await id(
      await owner.context.post(org("/alerting/silences"), {
        data: {
          matchers: [{ label: "team", op: "=", value: team }],
          endsAt: silenceEnds,
          comment,
        },
      }),
    ),
  );
});

test.afterAll(async () => {
  // A silence cannot be deleted; ended, it leaves the list of active ones.
  for (const silence of made.silences) {
    await owner.context.post(org(`/alerting/silences/${silence}/expire`));
  }
  for (const rule of made.rules) {
    await owner.context.delete(org(`/alerting/rules/${rule}`));
  }
  for (const policy of made.policies) {
    await owner.context.delete(org(`/alerting/policies/${policy}`));
  }
  for (const point of made.points) {
    await owner.context.delete(org(`/alerting/contact-points/${point}`));
  }
  await owner.dispose();
});

/**
 * 22:58 UTC on the first day at least two hours ahead: an end with a two-digit afternoon hour
 * ("10:58 PM", "22:58"), the longest time a rule's state line can say.
 */
function lateEvening(now: number): number {
  const at = new Date(now);
  at.setUTCHours(22, 58, 0, 0);
  if (at.getTime() < now + 2 * 3_600_000) at.setUTCDate(at.getUTCDate() + 1);
  return at.getTime();
}

interface ListPage {
  name: string;
  path: string;
  ready: (page: Page) => Promise<void>;
}

const LISTS: ListPage[] = [
  {
    name: "rules",
    path: "/alerting",
    ready: async (page) => {
      await expect(page.getByRole("link", { name: ruleName })).toBeVisible();
    },
  },
  {
    name: "contact points",
    path: "/alerting/contact-points",
    ready: async (page) => {
      await expect(page.getByText(pointName, { exact: true })).toBeVisible();
    },
  },
  {
    name: "silences",
    path: "/alerting/silences",
    ready: async (page) => {
      await expect(page.getByText(comment).first()).toBeVisible();
    },
  },
  {
    name: "policies",
    path: "/alerting/policies",
    ready: async (page) => {
      await expect(page.getByRole("treeitem", { name: policyName, exact: true })).toBeVisible();
    },
  },
];

/** Frames that may scroll sideways when they must; on these pages none has to. */
const FRAMES = ".alert-table-wrap, .policy-tree";

async function expectListFits(page: Page): Promise<void> {
  const overflow = await findOverflow(page);
  expect(overflow.offenders).toEqual([]);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width);
  // Nothing is cut off inside its frame either: no list scrolls sideways.
  const scrolling = await page
    .locator(FRAMES)
    .evaluateAll((frames) =>
      frames
        .filter((frame) => frame.scrollWidth > frame.clientWidth + 1)
        .map((frame) => `${frame.className}: ${frame.scrollWidth} px in ${frame.clientWidth} px`),
    );
  expect(scrolling).toEqual([]);
}

/** The text of an element as it is shown: without the parts the style sheet hides. */
const shownText = (selector: string, within: Locator) =>
  within
    .locator(selector)
    .first()
    .evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let text = "";
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if ((node.parentElement?.getClientRects().length ?? 0) > 0) text += node.textContent ?? "";
      }
      return text;
    });

/** The height of one line of the element's own text. */
const lineHeight = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).lineHeight));

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    test.describe(`${viewport.width} px wide, ${variant.language}`, () => {
      test.use({ viewport, locale: variant.locale });

      for (const list of LISTS) {
        test(`${list.name}: the list fits, on the page and in its frame`, async ({ page }) => {
          await signInOwner(page, variant.language);
          await page.goto(list.path);
          await list.ready(page);
          await expectListFits(page);
        });
      }

      // What the rule's state line says depends on the clock: the time while the silence ends
      // the same day, the day once it ends on another. Both at their longest, set by the
      // browser's clock, so the list cannot fit by the luck of the hour the run starts at. The
      // texts expected here rely on the browser's time zone being UTC (playwright.config.ts).
      for (const moment of [
        { name: "the same day", before: 58 * 60_000, says: /(22:58|10:58\sPM)$/ },
        { name: "another day", before: 26 * 3_600_000, says: /\d{2}[./]\d{2}([./]\d{4}|\.)?$/ },
      ]) {
        test(`rules: the list fits when the silence ends ${moment.name}`, async ({ page }) => {
          await signInOwner(page, variant.language);
          await page.clock.setFixedTime(silenceEnds - moment.before);
          await page.goto("/alerting");
          const link = page.getByRole("link", { name: ruleName });
          if (viewport.width < 768) {
            // On a phone the rule is a list item of two lines (frame 18): the end of the silence
            // stands, short, in front of the sentence.
            const item = page.getByRole("listitem").filter({ has: link });
            const silenced = t("alerting.rules.silencedUntil", { at: "" }, variant.language);
            await expect(item.locator(".rule-list__sub").last()).toContainText(silenced.trim());
            await expect(item.locator(".rule-list__sub").last()).toHaveText(
              new RegExp(moment.says.source.replace(/\$$/, " · ")),
            );
            await expectListFits(page);
            return;
          }
          const row = page.getByRole("row").filter({ has: link });
          // Short on screen; the full moment, with its time, is what a screen reader reads.
          const line = row.locator(".rule-list__sub:has(time)").first();
          await expect(line.locator("time")).toHaveText(moment.says);
          await expect(line.locator("time")).toHaveAttribute("aria-hidden", "true");
          await expect(line.locator(".visually-hidden")).toHaveText(/(22:58|10:58\sPM)$/);
          await expectListFits(page);
        });
      }
    });
  }
}

test.describe("1024 px wide", () => {
  test.use({ viewport: { width: 1024, height: 768 }, locale: "de-DE" });

  test("a rule's row stays short: its state line and name one line each, its menu in reach", async ({
    page,
  }) => {
    await signInOwner(page, "de");
    await page.goto("/alerting");
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: ruleName }) });
    await expect(row).toBeVisible();
    // This rule has a label and is silenced: its state says until when, on one line.
    const line = await lineHeight(page, ".rule-list__sub");
    const silenced = await row.locator(".rule-list__sub:has(time)").first().boundingBox();
    expect(silenced?.height ?? 0).toBeGreaterThan(0);
    expect(silenced?.height ?? 0).toBeLessThan(line * 1.5);
    const name = await row.getByRole("link", { name: ruleName }).boundingBox();
    expect(name?.height ?? 0).toBeLessThan(line * 2.5);
    // The row's menu is in reach: the table does not run out of its frame.
    await expect(row.getByRole("button").last()).toBeInViewport();
    await expectListFits(page);
  });
});

/** The second line of a policy's row, as it is shown. */
const policyLine = (page: Page, name: string) =>
  shownText(".policy-tree__sub", page.getByRole("treeitem", { name, exact: true }));

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} px wide, policies`, () => {
    test.use({ viewport, locale: "de-DE" });

    test("a policy says its own times as one sentence and names where the rest comes from", async ({
      page,
    }) => {
      await signInOwner(page, "de");
      await page.goto("/alerting/policies");
      await expect(page.getByRole("treeitem", { name: ownPolicyName, exact: true })).toBeVisible();
      // "Gebündelt nach Regel · erste Nachricht nach 1 min, weitere alle 10 min, Wiederholung
      // alle 2 h": every value named, never a bare number under a heading.
      const name = (key: "wait" | "interval" | "repeat") =>
        t(`alerting.policyTree.${key}`, { time: "" }, "de").trim();
      const own = await policyLine(page, ownPolicyName);
      for (const key of ["wait", "interval", "repeat"] as const) {
        expect(own).toContain(name(key));
      }
      // Grouped by the rule's name, which the tree says as a word ("Regel"), not as alertname.
      expect(own).toContain(
        t(
          "alerting.policyTree.groupBy",
          { labels: t("alerting.policyTree.rule", {}, "de") },
          "de",
        ).replace(/^./, (c) => c.toLocaleUpperCase()),
      );
      // The policy that sets nothing itself says once whose times it takes.
      const root = (
        (await (await owner.context.get(org("/alerting/policies"))).json()) as {
          items: { isRoot: boolean; name: string }[];
        }
      ).items.find((item) => item.isRoot)?.name;
      expect(await policyLine(page, policyName)).toContain(
        t("alerting.policyTree.timesLike", { name: root ?? "" }, "de").replace(/^./, (c) =>
          c.toLocaleUpperCase(),
        ),
      );
      await expectListFits(page);
    });
  });
}

test.describe("the rule editor at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 }, locale: "de-DE" });

  test("draws its choices as wide as their options and starts both columns on one line", async ({
    page,
  }) => {
    await signInOwner(page, "de");
    await page.goto(`/alerting/rules/${ruleId}/edit`);
    await expect(page.getByRole("heading", { level: 1, name: ruleName })).toBeVisible();
    const groups = page.getByRole("radiogroup");
    await expect(groups.first()).toBeVisible();
    for (const group of await groups.all()) {
      // The well ends with its last option (its padding and frame aside).
      const well = await group.boundingBox();
      const last = await group.getByRole("radio").last().boundingBox();
      if (well === null || last === null) throw new Error("a segmented control without a box");
      expect(well.x + well.width - (last.x + last.width)).toBeLessThan(8);
    }
    const form = await page.locator(".rule-editor > :first-child").boundingBox();
    const side = await page.locator(".rule-editor > :nth-child(2)").boundingBox();
    expect(Math.abs((form?.y ?? 0) - (side?.y ?? 100))).toBeLessThan(1);
  });
});

/**
 * The history's time axis (M-29 of the phone audit, 18 Dec 2026): its labels are as wide as the
 * time of day makes them, and at 360 px the last one once stood past the window, so the page
 * scrolled sideways in the afternoon only. Here the clock stands at the widest labels ("11:58 AM"
 * ... "now", "11:58" ... "jetzt") and the history holds one instance, so the axis shows: its first
 * label starts at its left edge, its last ends at its right one, none reaches past it, and the
 * page does not scroll sideways.
 */
const WIDE_LABELS = Date.UTC(2026, 5, 18, 11, 58, 0);

for (const variant of [
  { locale: "en-US", language: "en" },
  { locale: "de-DE", language: "de" },
] as const) {
  for (const width of [360, 390]) {
    test.describe(`the history's time axis at ${width} px, ${variant.language}`, () => {
      test.use({
        viewport: { width, height: 800 },
        locale: variant.locale,
        isMobile: true,
        hasTouch: true,
      });

      test("keeps its labels inside, the first and the last at its ends", async ({ page }) => {
        await signInOwner(page, variant.language);
        await page.clock.setFixedTime(WIDE_LABELS);
        await page.route(/\/api\/orgs\/[^/]+\/alerting\/history(\?|$)/, (route) =>
          route.fulfill({
            json: {
              items: [
                {
                  id: "axis-1",
                  ruleId,
                  ruleName,
                  fingerprint: "axis",
                  labels: {},
                  kind: "transition",
                  fromState: "ok",
                  toState: "firing",
                  value: 1,
                  at: WIDE_LABELS - 3 * 3_600_000,
                },
              ],
            },
          }),
        );
        await page.goto("/alerting/history");
        const axis = page.locator(".alert-timeline__axis");
        await expect(axis).toBeVisible();
        const boxes = await axis.evaluate((element) => {
          const own = element.getBoundingClientRect();
          return {
            left: own.left,
            right: own.right,
            labels: [...element.children]
              .filter((label) => label.getClientRects().length > 0)
              .map((label) => {
                const box = label.getBoundingClientRect();
                return { text: label.textContent ?? "", left: box.left, right: box.right };
              }),
          };
        });
        expect(boxes.labels.length).toBeGreaterThanOrEqual(2);
        for (const label of boxes.labels) {
          expect(label.left, label.text).toBeGreaterThanOrEqual(boxes.left - 0.5);
          expect(label.right, label.text).toBeLessThanOrEqual(boxes.right + 0.5);
        }
        const first = boxes.labels[0];
        const last = boxes.labels.at(-1);
        expect(first?.text).toMatch(/11:58/);
        expect(last?.text).toBe(t("alerting.history.now", {}, variant.language));
        expect(Math.abs((first?.left ?? 0) - boxes.left)).toBeLessThanOrEqual(0.5);
        expect(Math.abs((last?.right ?? 0) - boxes.right)).toBeLessThanOrEqual(0.5);
        await expectListFits(page);
      });
    });
  }
}
