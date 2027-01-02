import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";

// Pages and dialogs load when asked for here, not all ahead: one of them cannot.
vi.mock("../components/LazyPiece", async (original) => ({
  ...(await original()),
  loadAllPieces: async () => undefined,
}));

// The dialog's file is gone from the server, as in a tab opened before an update.
vi.mock("../features/security/ConfirmFactorDialog", () => {
  throw new TypeError("Failed to fetch dynamically imported module: ConfirmFactorDialog.js");
});

describe("the second factor an organization asks for", () => {
  it("says that a tab older than an update has to be reloaded", async () => {
    const server = installFakeServer({ signedIn: true, user: TEST_USER });
    server.security.totp = true;
    server.state.gates.o1 = "org_second_factor_required";
    const { user } = renderApp("/");
    await user.click(await screen.findByRole("button", { name: "Confirm your second factor" }));
    expect(await screen.findByText(/This tab is older than the server/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.queryByText(/The server cannot be reached/)).toBeNull();
  });
});
