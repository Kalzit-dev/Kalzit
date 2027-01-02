import {
  blip,
  nameField,
  points,
  policies,
  policy,
  quiet,
  rename,
  renamePolicy,
  saveButton,
  tidy,
  webhook,
} from "./support/alerting";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * What is typed for a contact point or a policy stays, and a conflict has a way out on the page
 * (bug hunt 0.9.2; the ids are those of its findings).
 */

let owner: Api;
test.beforeAll(async () => {
  owner = await Api.owner();
});
test.afterAll(async () => {
  await tidy(owner);
  await owner.dispose();
});
test.beforeEach(({ consoleGuard }) => quiet(consoleGuard));

const nameOf = async (id: string) => (await points(owner)).find((each) => each.id === id)?.name;
const policyName = async (id: string) =>
  (await policies(owner)).find((each) => each.id === id)?.name;

test("ALERTS-30 a contact point can be saved after its secret was renewed", async ({ page }) => {
  const made = await webhook(owner);
  const next = unique("Umbenannt");
  await signInOwner(page);
  await page.goto(`/alerting/contact-points/${made.id}`);
  await page.getByRole("button", { name: t("alerting.contact.rotate") }).click();
  await page.getByRole("button", { name: t("alerting.contact.secretDone") }).click();
  await nameField(page).fill(next);
  await saveButton(page).click();
  await expect
    .poll(() => nameOf(made.id), {
      message: "the person's own renewed secret makes the next save a conflict",
    })
    .toBe(next);
});

test("ALERTS-31 a conflict on a contact point has a way out on the page", async ({ page }) => {
  const made = await webhook(owner);
  const mine = unique("Meins");
  await signInOwner(page);
  await page.goto(`/alerting/contact-points/${made.id}`);
  await nameField(page).fill(unique("Erst"));
  const theirs = unique("Kollege");
  await rename(owner, made.id, theirs);
  const refused = page.waitForResponse(
    (r) => r.request().method() === "PUT" && r.url().endsWith(made.id),
  );
  await saveButton(page).click();
  expect((await refused).status(), "control: the save is a conflict").toBe(409);
  await page.getByRole("button", { name: t("alerting.editor.conflictLoad") }).click();
  await expect(nameField(page)).toHaveValue(theirs);
  await nameField(page).fill(mine);
  await saveButton(page).click();
  await expect
    .poll(() => nameOf(made.id), {
      message: "no button loads the saved version, and also after Discard every save is refused",
    })
    .toBe(mine);
});

test("ALERTS-33 what is typed while a contact point is being saved stays", async ({ page }) => {
  const made = await webhook(owner);
  const first = unique("Eins");
  await signInOwner(page);
  await page.goto(`/alerting/contact-points/${made.id}`);
  await page.route(new RegExp(`/contact-points/${made.id}$`), async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 2_500));
    await route.fallback();
  });
  await nameField(page).fill(first);
  await saveButton(page).click();
  const url = page.getByLabel(t("alerting.contact.url"), { exact: true });
  await url.fill("http://127.0.0.1:9/neu");
  await expect(url, "control: the field takes the text").toHaveValue("http://127.0.0.1:9/neu");
  await expect.poll(() => nameOf(made.id)).toBe(first);
  await expect(saveButton(page), "the save is over").not.toHaveAttribute("aria-busy", "true");
  await expect(url, "the address typed during the save is gone").toHaveValue(
    "http://127.0.0.1:9/neu",
  );
});

test("ALERTS-34 Backspace removes the separator in the labels to group by", async ({ page }) => {
  const made = await policy(owner);
  await signInOwner(page);
  await page.goto(`/alerting/policies/${made.id}`);
  await page
    .getByRole("radiogroup", { name: t("alerting.policies.groupMode") })
    .getByText(t("alerting.policies.group.labels"), { exact: true })
    .click();
  const box = page.getByLabel(t("alerting.policies.groupByLabels"), { exact: true });
  await box.fill("");
  await box.pressSequentially("team,");
  const typed = await box.inputValue();
  expect(typed, "control: the comma was typed").toContain(",");
  for (let i = 0; i < 4; i += 1) await box.press("Backspace");
  expect(
    (await box.inputValue()).length,
    "four times Backspace after 'team,' changes nothing at all",
  ).toBeLessThan(typed.trim().length);
});

test("ALERTS-35 after a policy conflict, 'Load the saved version' lets the next save through", async ({
  page,
}) => {
  const made = await policy(owner);
  const mine = unique("Meine");
  await signInOwner(page);
  await page.goto(`/alerting/policies/${made.id}`);
  await nameField(page).fill(unique("Erst"));
  await renamePolicy(owner, made.id, unique("Kollegin"));
  await saveButton(page).click();
  const load = page.getByRole("button", { name: t("alerting.editor.conflictLoad") });
  await expect(load, "control: the conflict is shown").toBeVisible();
  await load.click();
  await nameField(page).fill(mine);
  await saveButton(page).click();
  await expect
    .poll(() => policyName(made.id), { message: "the save after loading is a conflict again" })
    .toBe(mine);
});

test("ALERTS-36 a colleague's save and a reconnect keep the typed changes of a policy", async ({
  page,
}) => {
  const made = await policy(owner);
  const mine = unique("Meine");
  await signInOwner(page);
  await page.goto(`/alerting/policies/${made.id}`);
  await nameField(page).fill(mine);
  await renamePolicy(owner, made.id, unique("Kollegin"));
  // The policies count as fresh for ten seconds; only older ones are read again.
  await page.waitForTimeout(11_000);
  await blip(page, /\/alerting\/policies$/);
  await expect(nameField(page), "the unsaved name is gone without a word").toHaveValue(mine);
});
