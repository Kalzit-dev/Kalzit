import { expect, type Locator, type Page } from "@playwright/test";
import { selectList } from "./select";

/**
 * A row of tabs that does not fit on a phone is one select with the same name (components/
 * Tabs.tsx, phone audit D1). These helpers find the group or choose a tab either way, so a walk
 * opened at 360 px reaches the same state as one on a wide window.
 */
export function tabsOrSelect(scope: Page | Locator, name: string): Locator {
  return scope
    .getByRole("tablist", { name })
    .or(scope.getByRole("combobox", { name, exact: true }));
}

/** Chooses the tab `tab` of the group `group`: its tab where the row shows, else its option. */
export async function chooseTab(scope: Page | Locator, group: string, tab: RegExp): Promise<void> {
  await expect(tabsOrSelect(scope, group)).toBeVisible();
  const asTab = scope.getByRole("tablist", { name: group }).getByRole("tab", { name: tab });
  if (await asTab.isVisible()) {
    await asTab.click();
    return;
  }
  const list = await selectList(scope.getByRole("combobox", { name: group, exact: true }));
  await list.getByRole("option", { name: tab }).click();
}
