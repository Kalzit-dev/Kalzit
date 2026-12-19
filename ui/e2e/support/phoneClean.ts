import type { Page } from "@playwright/test";
import {
  CLOSE_LABELS,
  judgeGlitches,
  measureGlitches,
  WRAP_MAX_ITEMS,
  WRAP_MIN_WIDTH,
  WRAP_SHORT_LABEL,
} from "./glitch-rules";
import {
  DATA_GRID,
  FIELD_TEXT_PX,
  judge,
  measureLayout,
  measurePhone,
  TAP_TARGET_PX,
} from "./layout-rules";
import { findOverflow } from "./overflow";
import { expect } from "./test";

/**
 * One screen of the rebuilt alerting and reports (board Redesign089) fits the window at this
 * width: nothing past its side, the layout rules, the glitch rules and, on a phone, the phone
 * rules on the screens' own pieces.
 */
export async function expectPhoneClean(page: Page, width: number): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const overflow = await findOverflow(page);
  expect(overflow.offenders, `overflow at ${width} px`).toEqual([]);
  expect(judge(await page.evaluate(measureLayout)), `layout rules at ${width} px`).toEqual([]);
  const glitches = judgeGlitches(
    await page.evaluate(measureGlitches, {
      width,
      closeLabels: CLOSE_LABELS,
      volatile: ".help-tip",
      wrapMinWidth: WRAP_MIN_WIDTH,
      wrapMaxItems: WRAP_MAX_ITEMS,
      wrapShortLabel: WRAP_SHORT_LABEL,
    }),
  );
  // The sidebar's pin button edge (GS-26 in docs/quality/ui/glitch-sweep-2026-12-15.md) shows on
  // every page; it is the shell's, not these screens', and is fixed by FB-7 (#725). Remove this
  // exclusion when #725 lands.
  const screenGlitches = glitches.filter(
    (finding) =>
      !(
        finding.rule === "edge-misaligned" &&
        finding.element === "nav.shell__nav > section.shell__pins"
      ),
  );
  expect(screenGlitches, `glitch rules at ${width} px`).toEqual([]);
  // The phone rules (tap targets, field text, sideways tables) on these screens' own pieces. The
  // kit's (skip link, tabs, buttons, search field) are kit-first fixes of the phone audit,
  // tracked in phone-rules.known.json and judged by glitch-rules.spec.ts.
  const phone = judge(
    await page.evaluate(measurePhone, {
      tapTargetPx: TAP_TARGET_PX,
      fieldTextPx: FIELD_TEXT_PX,
      dataGrid: DATA_GRID,
    }),
  ).filter((finding) => width < 768 && own(finding.element));
  expect(phone, `phone rules at ${width} px`).toEqual([]);
}

/**
 * The classes of the alerting and reports screens, as the phone rules name an element. The tab
 * row scrolls sideways on a phone as frame 18 draws it; `tabs-cut` on it is the kit's (M-1).
 */
const OWN_PIECES = /\b(alert|rule|policy|silence|contact|report)[-_]/;

/**
 * A piece of these screens: an element of their own classes, not a kit control placed by one of
 * them ("button.select.silence-matcher__op" is the kit's select, a kit-first fix of the audit).
 */
function own(element: string): boolean {
  if (element === "div.page > nav.tabs.alert-tabs") return false;
  const leaf = element.split(" > ").at(-1) ?? "";
  const first = leaf.split(".")[1];
  return first === undefined ? OWN_PIECES.test(element) : OWN_PIECES.test(first);
}
