import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { installFakeServer, TEST_PASSWORD, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";

/** The light over the crystal, which runs until the test ends it. */
const light = vi.hoisted(() => ({ end: () => {} }));

vi.mock("./signInLight", async (actual) => ({
  ...(await actual<typeof import("./signInLight")>()),
  playSignInLight: () =>
    new Promise<void>((resolve) => {
      light.end = resolve;
    }),
}));

it("loads the app's first data while the light runs, after the last account's is gone", async () => {
  const server = installFakeServer();
  const { app, user, location } = renderApp("/login");
  await user.click(await screen.findByLabelText("Email address"));
  await user.paste(TEST_USER.email);
  await user.click(screen.getByLabelText("Password"));
  await user.paste(TEST_PASSWORD);
  // Something the session before left behind.
  const left = ["orgs", "o1", "left behind"];
  app.queryClient.setQueryData(left, "secret");
  let leftAtFirstRequest: unknown = "nothing asked";
  const stop = app.queryClient.getQueryCache().subscribe((event) => {
    if (event.type === "added" && leftAtFirstRequest === "nothing asked") {
      leftAtFirstRequest = app.queryClient.getQueryData(left);
    }
  });
  await user.click(screen.getByRole("button", { name: "Sign in" }));

  await waitFor(() =>
    expect(server.calls.some((call) => call.path.startsWith("/api/orgs/o1"))).toBe(true),
  );
  stop();
  expect(leftAtFirstRequest).toBeUndefined();
  // The page stays while the light runs, with its form as it was.
  expect(location().pathname).toBe("/login");
  expect(screen.getByLabelText("Password")).toBeTruthy();

  light.end();
  await waitFor(() => expect(location().pathname).toBe("/"));
});
