import { request, test } from "@playwright/test";
import { Api, baseUrl, OWNER } from "../support/api";
import { seed, stateFile } from "./seed";

test("an installation of realistic size", async () => {
  test.setTimeout(20 * 60_000);
  await Api.setup({
    token: process.env.KALZIT_E2E_SETUP_TOKEN ?? "",
    orgName: OWNER.orgName,
    name: OWNER.name,
    email: OWNER.email,
    password: OWNER.password,
  });
  await seed();
  const context = await request.newContext({ baseURL: baseUrl() });
  await context.post("/api/auth/login", { data: { email: OWNER.email, password: OWNER.password } });
  await context.patch("/api/me/preferences", { data: { showTips: false } });
  await context.storageState({ path: stateFile() });
  await context.dispose();
});
