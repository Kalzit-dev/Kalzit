import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFakeServer, TEST_USER } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";
import { setupGivesWay } from "./setupFit";

describe("setupGivesWay", () => {
  it("keeps the full card while the navigation fits beside it", () => {
    expect(
      setupGivesWay({ navContent: 400, navVisible: 400, cardNow: 200, cardFull: 200 }, false),
    ).toBe(false);
  });

  it("folds the card once the navigation scrolls beside the full card", () => {
    expect(
      setupGivesWay({ navContent: 401, navVisible: 400, cardNow: 200, cardFull: 200 }, false),
    ).toBe(true);
  });

  it("unfolds only when the navigation would fit beside the full card again", () => {
    // Folded, the navigation has 160 px more than it would have beside the full card.
    const folded = { navVisible: 560, cardNow: 40, cardFull: 200 };
    expect(setupGivesWay({ ...folded, navContent: 401 }, true)).toBe(true);
    expect(setupGivesWay({ ...folded, navContent: 400 }, true)).toBe(false);
  });

  it("stays folded while the full card was never measured", () => {
    expect(setupGivesWay({ navContent: 10, navVisible: 400, cardNow: 40, cardFull: 0 }, true)).toBe(
      true,
    );
  });

  it("stays folded while the card is opened by hand and the navigation still scrolls", () => {
    expect(
      setupGivesWay({ navContent: 500, navVisible: 400, cardNow: 200, cardFull: 200 }, true),
    ).toBe(true);
  });
});

/**
 * jsdom lays nothing out: the navigation's and the card's heights come from these numbers, read
 * by class, the way the browser would report them.
 */
const space = { navContent: 900, navVisible: 500 };
const saved = new Map<string, PropertyDescriptor | undefined>();

function stub(
  name: "scrollHeight" | "clientHeight" | "offsetHeight",
  get: (el: HTMLElement) => number,
) {
  saved.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    get(this: HTMLElement) {
      return get(this);
    },
  });
}

beforeEach(() => {
  space.navContent = 900;
  space.navVisible = 500;
  stub("scrollHeight", (el) => (el.classList.contains("shell__nav") ? space.navContent : 0));
  stub("clientHeight", (el) => (el.classList.contains("shell__nav") ? space.navVisible : 0));
  stub("offsetHeight", (el) =>
    el.classList.contains("setup") ? (el.classList.contains("setup--folded") ? 40 : 200) : 0,
  );
});

afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor === undefined) {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    } else {
      Object.defineProperty(HTMLElement.prototype, name, descriptor);
    }
  }
  saved.clear();
});

function freshOrg() {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "owner" }] },
  });
  server.areas.datasources.datasources = [];
  return server;
}

describe("first steps in a sidebar short of height", () => {
  it("folds to one line with the progress, so the navigation stays complete", async () => {
    freshOrg();
    const { user } = renderApp("/");
    const steps = await screen.findByRole("region", { name: "First steps" });
    const unfold = await within(steps).findByRole("button", { name: /^First steps/ });
    expect(unfold.getAttribute("aria-expanded")).toBe("false");
    expect(unfold.textContent).toContain("1/3");
    expect(within(steps).queryByRole("list")).toBeNull();

    // A click opens it again, with the focus on the button that folds it.
    await user.click(unfold);
    const full = screen.getByRole("region", { name: "First steps" });
    expect(within(full).getByRole("link", { name: "Connect a database" })).toBeTruthy();
    const fold = within(full).getByRole("button", { name: "Collapse first steps" });
    await waitFor(() => expect(document.activeElement).toBe(fold));
    await user.click(fold);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-expanded")).toBe("false"),
    );
  });

  it("dismisses from the folded line as from the card", async () => {
    freshOrg();
    const { user } = renderApp("/");
    const steps = await screen.findByRole("region", { name: "First steps" });
    await within(steps).findByRole("button", { name: /^First steps/ });
    await user.click(within(steps).getByRole("button", { name: "Hide first steps" }));
    expect(screen.queryByRole("region", { name: "First steps" })).toBeNull();
  });

  it("keeps the full card when the navigation fits, and unfolds once there is room again", async () => {
    space.navContent = 400;
    freshOrg();
    renderApp("/");
    const steps = await screen.findByRole("region", { name: "First steps" });
    expect(within(steps).getByRole("list")).toBeTruthy();
    expect(within(steps).queryByRole("button", { name: "Collapse first steps" })).toBeNull();

    // The window gets lower: the card folds.
    space.navContent = 520;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    await within(screen.getByRole("region", { name: "First steps" })).findByRole("button", {
      name: /^First steps/,
    });

    // The window gets higher: folded, the navigation has 700 px, so 540 px beside the full card.
    space.navVisible = 700;
    space.navContent = 520;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "First steps" })).getByRole("list"),
      ).toBeTruthy(),
    );
  });
});
