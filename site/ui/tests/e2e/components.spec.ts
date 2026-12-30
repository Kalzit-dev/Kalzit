import { expect, test } from "@playwright/test";
import { chooseTheme, expectAxeClean, watch } from "./support";

/**
 * The live example of a component page (board UiSite, frames 4 to 6, 12): the options set props
 * on the real component in its frame, the code with its imports follows them, and a
 * theme chosen at the example changes only that example.
 */

test("the options of an example set the real component's props, and the code line follows", async ({
  page,
}) => {
  const seen = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/components/button/");
  const frame = page.frameLocator('iframe[data-example="button"]');
  const button = frame.getByRole("button", { name: "Save" });
  await expect(button).toHaveClass(/button--primary/);
  const code = page.locator("#code-button");
  const imports = 'import { Button } from "../components/Button";\n\n';
  await expect(code).toHaveText(`${imports}<Button variant="primary">Save</Button>`);

  await page.getByRole("radio", { name: "danger", exact: true }).click();
  await expect(frame.getByRole("button", { name: "Delete" })).toHaveClass(/button--danger/);
  await expect(code).toHaveText(`${imports}<Button variant="danger">Delete</Button>`);

  await page.getByRole("radio", { name: "Loading" }).click();
  await expect(frame.getByRole("button", { name: "Delete" })).toHaveAttribute("aria-busy", "true");
  await expect(code).toHaveText(`${imports}<Button variant="danger" loading>Delete</Button>`);

  // “Hover” holds the state: the kit’s :hover rule applies without a mouse (danger: the text).
  await page.getByRole("radio", { name: "Default" }).click();
  const plain = await frame
    .getByRole("button", { name: "Delete" })
    .evaluate((element) => getComputedStyle(element).color);
  await page.getByRole("radio", { name: "Hover" }).click();
  await expect(frame.getByRole("button", { name: "Delete" })).toHaveClass(/s-hold-hover/);
  await expect
    .poll(() =>
      frame
        .getByRole("button", { name: "Delete" })
        .evaluate((element) => getComputedStyle(element).color),
    )
    .not.toBe(plain);

  expect(seen.external).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("Copy copies the code line as it stands", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/components/button/");
  await page.frameLocator('iframe[data-example="button"]').getByRole("button").first().waitFor();
  await page.getByRole("radio", { name: "ghost", exact: true }).click();
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // The clipboard of Windows keeps line ends as CRLF; elsewhere the text is compared as it is.
  expect(process.platform === "win32" ? copied.replaceAll("\r\n", "\n") : copied).toBe(
    'import { Button } from "../components/Button";\n\n<Button variant="ghost">Edit</Button>',
  );
});

test("“Variants and states” shows every value of every option, each a real component", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/components/button/");
  await page.locator('iframe[data-example="button-cases"]').scrollIntoViewIfNeeded();
  const cases = page.frameLocator('iframe[data-example="button-cases"]');
  for (const name of ["primary", "ghost-danger", "small", "Loading", "Disabled", "start"]) {
    await expect(cases.locator(".s-case__name").getByText(name, { exact: true })).toBeVisible();
  }
  await expect(cases.locator("button[aria-busy='true']")).toHaveCount(1);
  // A component that only opens something has no such section.
  await page.goto("/components/drawer/");
  await expect(page.getByRole("heading", { name: "Variants and states" })).toHaveCount(0);
});

test("a theme chosen at an example changes only that example", async ({ page }) => {
  await chooseTheme(page, "light");
  await page.goto("/components/button/");
  const frame = page.locator('iframe[data-example="button"]');
  await page.frameLocator('iframe[data-example="button"]').getByRole("button").first().waitFor();
  await page.getByLabel("Theme", { exact: true }).selectOption("night");
  await expect
    .poll(() =>
      frame.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument?.documentElement.dataset.choice ?? "",
      ),
    )
    .toBe("night");
  await expect(page.locator("html")).toHaveAttribute("data-choice", "light");
  const variants = page.locator('iframe[data-example="button-cases"]');
  await variants.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      variants.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument?.documentElement.dataset.choice ?? "",
      ),
    )
    .toBe("light");
});

test("a dialog opens inside its example, never over the page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/components/dialog/");
  const frame = page.frameLocator('iframe[data-example="dialog"]');
  await frame.getByRole("button", { name: "Rename dashboard" }).click();
  const dialog = frame.getByRole("dialog", { name: "Rename dashboard" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The frame grows to hold the dialog.
  await expect
    .poll(() => page.locator('iframe[data-example="dialog"]').evaluate((el) => el.clientHeight))
    .toBeGreaterThan(200);
  await frame.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("radio", { name: "on", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(page.locator("#code-dialog")).toContainText('<Dialog title="Rename dashboard"');
  await expectAxeClean(page);
});

test("at 360 the options are select fields and the width option is gone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/de/komponenten/table/");
  const frame = page.frameLocator('iframe[data-example="table"]');
  await expect(frame.locator("table")).toBeVisible();
  await expect(page.getByText("Breite", { exact: true })).toHaveCount(0);
  await page.getByLabel("Kompakt").selectOption("on");
  await expect(frame.locator("table")).toHaveClass(/table--compact/);
  await expect(page.locator("#code-table")).toContainText("<Table compact>");
  await page.getByLabel("Auf Telefonen stapeln").selectOption("off");
  await expect(page.locator("#code-table")).toContainText("<Table stack={false} compact>");
  // The props stand as cards; the rest opens with a button.
  await expect(page.locator(".s-props__table").first()).toBeHidden();
  await expect(page.getByText(/weitere Props anzeigen/).first()).toBeVisible();
});

test("menus and lists open inside their example, keyboard first", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/components/toolbar-menu/");
  const toolbar = page.frameLocator('iframe[data-example="toolbar-menu"]');
  const actions = toolbar.getByRole("button", { name: "Actions" });
  await actions.focus();
  await actions.press("ArrowDown");
  await expect(toolbar.getByRole("menu", { name: "Actions" })).toBeVisible();
  await expect(toolbar.getByRole("menuitem", { name: "Open" })).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);

  // The menu standing open lies inside its frame, every item in view.
  await page.goto("/components/menu/");
  const standing = page.frameLocator('iframe[data-example="menu"]');
  await expect(standing.getByRole("menu", { name: "Row actions" })).toBeInViewport({ ratio: 1 });
  await expect(standing.getByRole("menuitem", { name: "Delete" })).toBeInViewport();

  await page.goto("/components/select/");
  const select = page.frameLocator('iframe[data-example="select"]');
  await select.getByRole("combobox", { name: "Time zone" }).click();
  await expect(select.getByRole("listbox")).toBeVisible();
  await select.getByRole("option", { name: "UTC" }).click();
  await expect(select.getByRole("combobox", { name: "Time zone" })).toContainText("UTC");

  await page.goto("/components/context-menu/");
  const context = page.frameLocator('iframe[data-example="context-menu"]');
  await context.getByText("Service health").click({ button: "right" });
  await expect(context.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(context.getByRole("menu")).toHaveCount(0);
});

test("a switch and a check box follow their options and a click", async ({ page }) => {
  await page.goto("/components/switch/");
  const frame = page.frameLocator('iframe[data-example="switch"]');
  const toggle = frame.getByRole("switch", { name: "Show weekends" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page
    .getByRole("radiogroup", { name: "Disabled" })
    .getByRole("radio", { name: "on" })
    .click();
  await expect(toggle).toBeDisabled();
  await expect(page.locator("#code-switch")).toContainText("disabled");

  await page.goto("/de/komponenten/checkbox/");
  const box = page.frameLocator('iframe[data-example="checkbox"]').getByRole("checkbox");
  await page.getByRole("radio", { name: "gemischt" }).click();
  await expect(box).toHaveJSProperty("indeterminate", true);
  await expect(page.locator("#code-checkbox")).toContainText("indeterminate");
});

test("drawer, popover and toasts stay inside their example", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/components/drawer/");
  const drawerFrame = page.frameLocator('iframe[data-example="drawer"]');
  await drawerFrame.getByRole("button", { name: "Show details" }).click();
  const drawer = drawerFrame.getByRole("dialog", { name: "Request 7f3a" });
  await expect(drawer).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The open drawer passes axe as well.
  await expectAxeClean(page);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(drawerFrame.getByRole("button", { name: "Show details" })).toBeFocused();

  await page.goto("/components/popover/");
  const popoverFrame = page.frameLocator('iframe[data-example="popover"]');
  const refresh = popoverFrame.getByRole("button", { name: "Refresh" });
  await refresh.click();
  await expect(refresh).toHaveAttribute("aria-expanded", "true");
  await expect(popoverFrame.getByRole("dialog", { name: "Refresh every" })).toBeInViewport();
  // The open popover passes axe as well.
  await expectAxeClean(page);
  await page.keyboard.press("Escape");
  await expect(popoverFrame.getByRole("dialog")).toHaveCount(0);
  await expect(refresh).toBeFocused();

  await page.goto("/de/komponenten/toaster/");
  const toastFrame = page.frameLocator('iframe[data-example="toaster"]');
  await page.getByRole("radio", { name: "Fehler" }).click();
  await toastFrame.getByRole("button", { name: "Ohne Verbindung speichern" }).click();
  await expect(toastFrame.getByText(/konnte nicht gespeichert werden/)).toBeInViewport();
  await expect(page.locator("#code-toaster")).toContainText("error: true");
});

test("tabs move with the arrow keys and show their panel", async ({ page }) => {
  await page.goto("/components/tabs/");
  const frame = page.frameLocator('iframe[data-example="tabs"]');
  await frame.getByRole("tab", { name: /Settings/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(frame.getByRole("tab", { name: /Queries/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(frame.getByRole("tabpanel")).toContainText("saved queries");
});

test("a splitter moves with the keys, a disclosure opens, a cut text keeps it whole", async ({
  page,
}) => {
  await page.goto("/components/splitter/");
  const split = page.frameLocator('iframe[data-example="splitter"]');
  const separator = split.getByRole("separator", { name: "Resize the options pane" });
  await expect(separator).toHaveAttribute("aria-valuenow", "200");
  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "216");
  await page.keyboard.press("End");
  await expect(separator).toHaveAttribute("aria-valuenow", "360");

  await page.goto("/de/komponenten/disclosure/");
  const disclosure = page.frameLocator('iframe[data-example="disclosure"]');
  await expect(disclosure.getByLabel("Zeitlimit")).toBeHidden();
  await disclosure.getByText("Erweiterte Optionen").click();
  await expect(disclosure.getByLabel("Zeitlimit")).toBeVisible();

  await page.goto("/components/cut-text/");
  const cut = page.frameLocator('iframe[data-example="cut-text"]').locator(".truncate");
  await expect(cut).toHaveAttribute("title", /Revenue by region/);
  await page.getByRole("radio", { name: "wide" }).click();
  await expect(cut).not.toHaveAttribute("title", /./);
});
