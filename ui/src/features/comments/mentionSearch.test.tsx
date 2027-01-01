import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installFakeLive } from "../../test/fakeLive";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { stubPhone } from "../../test/matchMedia";
import { renderApp } from "../../test/renderApp";
import { emptyModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { forgetKeptDrafts } from "./keptDrafts";
import type { FakeCommentsState } from "./test/fakeComments";
import { fakeComment, fakeThread, JONAS } from "./test/fakeComments";

/** Mentioning people and teams while writing, through the whole app. */

const TEAM = { id: "7b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e", name: "Jon’s shift", members: 5 };
let live: ReturnType<typeof installFakeLive>;

beforeEach(() => {
  live = installFakeLive();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  live.reset();
  forgetKeptDrafts();
});

async function openField(
  arrange: (state: FakeCommentsState) => void = () => {},
  role: "complementary" | "dialog" = "complementary",
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "viewer" }] },
  });
  const { comments } = server.areas;
  comments.on = true;
  comments.mentionable = {
    people: [{ ...JONAS, job: "Shift lead", picture: null }],
    teams: [TEAM],
  };
  arrange(comments);
  addDashboard(server.areas.dashboards, "d-main", emptyModel("Main"));
  // On a phone the button is in a menu; a link opens the sheet.
  const linked = role === "dialog" ? "?comment=t0" : "";
  const { user } = renderApp(`/dashboards/d-main${linked}`);
  if (linked === "") {
    await user.click(await screen.findByRole("button", { name: "Comments, 0 open" }));
  }
  const side = await screen.findByRole(role, { name: "Comments" });
  // The field comes once it is known that the person may write.
  const field = await within(side).findByRole("textbox", {
    name: "Comment on the whole dashboard",
  });
  return { user, comments, side, field: field as HTMLTextAreaElement };
}

it("finds people and teams after an @ and stores the one chosen by key", async () => {
  const { user, comments, side, field } = await openField();
  await user.type(field, "Ask @jon");
  const list = await within(side).findByRole("listbox");
  const entries = within(list).getAllByRole("option");
  expect(entries.map((entry) => entry.textContent)).toEqual([
    expect.stringContaining("Jonas BrandtShift lead"),
    expect.stringContaining("Jon’s shiftTeam · 5 people"),
  ]);
  expect(comments.searches).toEqual(["jon"]);
  await waitFor(() =>
    expect(field.getAttribute("aria-activedescendant")).toBe((entries[0] as HTMLElement).id),
  );
  await user.keyboard("{ArrowDown}{Enter}");
  expect(field.value).toBe("Ask @Jon’s shift ");
  expect(within(side).queryByRole("listbox")).toBeNull();
  await user.type(field, "please{Enter}");
  await waitFor(() =>
    expect(comments.written).toEqual([{ text: `Ask @[team:${TEAM.id}] please` }]),
  );
});

it("takes Escape before the sheet of a phone does", async () => {
  stubPhone();
  const { user, side, field } = await openField((state) => {
    state.threads = [fakeThread("t0", [fakeComment("t0", "About everything")])];
  }, "dialog");
  await user.type(field, "@jon");
  await within(side).findByRole("listbox");
  await user.keyboard("{Escape}");
  expect(within(side).queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("dialog", { name: "Comments" })).toBe(side);
  expect(field.value).toBe("@jon");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Comments" })).toBeNull());
});

it("closes with Escape, keeps the text and sends it as text", async () => {
  const { user, comments, side, field } = await openField();
  await user.type(field, "@jon");
  await within(side).findByRole("listbox");
  await user.keyboard("{Escape}");
  expect(within(side).queryByRole("listbox")).toBeNull();
  // The drawer is still there: Escape closed the list only.
  await user.type(field, "{Enter}");
  await waitFor(() => expect(comments.written).toEqual([{ text: "@jon" }]));
  // The next comment begins anew, also at the same place.
  await waitFor(() => expect(field.value).toBe(""));
  await user.type(field, "@jo");
  expect(await within(side).findByRole("listbox")).toBeTruthy();
});

it("sends one search at a time and only the last word typed meanwhile", async () => {
  let answer = () => {};
  const { comments, side, field } = await openField((state) => {
    state.holdSearch = new Promise((resolve) => {
      answer = () => resolve(undefined);
    });
  });
  const type = (value: string) =>
    act(() => {
      fireEvent.change(field, { target: { value, selectionStart: value.length } });
    });
  type("@j");
  await waitFor(() => expect(comments.searches).toEqual(["j"]));
  type("@jo");
  type("@jon");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(comments.searches).toEqual(["j"]);
  await act(async () => answer());
  await waitFor(() => expect(comments.searches).toEqual(["j", "jon"]));
  expect(await within(side).findByRole("listbox")).toBeTruthy();
});

it("says calmly that the search pauses, and goes on by itself", async () => {
  const { user, comments, side, field } = await openField((state) => {
    state.refuseSearches = 1;
  });
  await user.type(field, "@jon");
  expect(await within(side).findByText(/takes a short break/)).toBeTruthy();
  expect(field.value).toBe("@jon");
  expect(await within(side).findByRole("listbox", {}, { timeout: 4000 })).toBeTruthy();
  expect(comments.searches).toEqual(["jon", "jon"]);
  expect(within(side).queryByText(/takes a short break/)).toBeNull();
});

it("opens the list with the button too, apart from the word before the caret", async () => {
  const { user, side, field } = await openField();
  await user.type(field, "Ask");
  await user.click(within(side).getByRole("button", { name: "Mention someone" }));
  expect(field.value).toBe("Ask @");
  expect(document.activeElement).toBe(field);
  await user.click(await within(side).findByRole("option", { name: /Jonas Brandt/ }));
  expect(field.value).toBe("Ask @Jonas Brandt ");
});
