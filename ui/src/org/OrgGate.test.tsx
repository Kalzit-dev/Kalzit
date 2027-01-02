import { screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type * as Pieces from "../components/LazyPiece";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";

// The dialog's file is gone from the server, as in a tab opened before an update: every piece
// loads as in the app, except the one that confirms a second factor.
vi.mock("../components/LazyPiece", async (original) => {
  const real = await original<typeof Pieces>();
  const gone: Pieces.PieceSource<object> = {
    load: async () => {
      throw new real.PieceLoadError(
        new TypeError("Failed to fetch dynamically imported module: ConfirmFactorDialog.js"),
      );
    },
    loaded: undefined,
  };
  return {
    ...real,
    LazyPiece: (props: Parameters<typeof real.LazyPiece<object>>[0]) =>
      createElement(
        real.LazyPiece<object>,
        "confirmLabel" in props.props && "status" in props.props
          ? { ...props, source: gone }
          : props,
      ),
  };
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
