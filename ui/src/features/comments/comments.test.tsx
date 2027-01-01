import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyForImage } from "../../panels/image";
import { installFakeLive } from "../../test/fakeLive";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { emptyModel, type PanelModel } from "../dashboards/model";
import { addDashboard } from "../dashboards/test/fakeDashboards";
import { FOLLOW_AGAIN_MS } from "./CommentsSync";
import { forgetKeptDrafts } from "./keptDrafts";
import { type FakeCommentsState, fakeComment, fakeThread, JONAS } from "./test/fakeComments";

/** The comments of a dashboard through the whole app, the live socket played by the test. */

let live: ReturnType<typeof installFakeLive>;

beforeEach(() => {
  live = installFakeLive();
  // jsdom scrolls nothing.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  live.reset();
  forgetKeptDrafts();
  vi.useRealTimers();
});

const panel: PanelModel = {
  id: "p1",
  type: "text",
  title: "Inlet",
  grid: { x: 0, y: 0, w: 12, h: 8 },
  targets: [],
  transformations: [],
  options: { content: "Hello" },
  fieldConfig: {},
};

function setup(arrange: (comments: FakeCommentsState) => void = () => {}, path = "") {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "Org", role: "viewer" }] },
  });
  const { comments } = server.areas;
  comments.on = true;
  comments.threads = [
    fakeThread("t1", [fakeComment("t1", "Too **warm** here")], {
      panelId: "p1",
      panelTitle: "Inlet",
    }),
    fakeThread("t0", [fakeComment("t0", "About everything")]),
  ];
  arrange(comments);
  addDashboard(server.areas.dashboards, "d-main", { ...emptyModel("Main"), panels: [panel] });
  return { server, comments, ...renderApp(`/dashboards/d-main${path}`) };
}

const drawer = (name = "Comments") => screen.findByRole("complementary", { name });
const openAll = async (user: ReturnType<typeof setup>["user"]) => {
  await user.click(await screen.findByRole("button", { name: /^Comments, \d open$/ }));
  return drawer();
};

describe("comments on a dashboard", () => {
  it("asks for nothing and shows nothing while comments are off", async () => {
    const { comments } = setup((state) => {
      state.on = false;
    });
    await screen.findByRole("heading", { level: 2, name: "Inlet" });
    expect(screen.queryByRole("button", { name: /^Comments/ })).toBeNull();
    expect(comments.requests).toEqual([]);
    expect(live.sockets).toHaveLength(0);
  });

  it("lists the open threads under what they are about", async () => {
    const { user } = setup();
    const side = await openAll(user);
    expect(await within(side).findByText("warm")).toBeTruthy();
    expect(within(side).getByRole("region", { name: "Comments: Inlet" })).toBeTruthy();
    expect(within(side).getByRole("region", { name: "Comments: Whole dashboard" })).toBeTruthy();
  });

  it("shows a panel's threads from its mark and writes one about it", async () => {
    const { user, comments } = setup();
    await user.click(await screen.findByRole("button", { name: "1 open comment on “Inlet”" }));
    const side = await drawer("Comments · Inlet");
    await within(side).findByText("warm");
    expect(within(side).queryByText("About everything")).toBeNull();
    await user.type(
      within(side).getByRole("textbox", { name: "Comment on “Inlet”" }),
      "Fan replaced{Enter}",
    );
    expect(await within(side).findByText("Fan replaced")).toBeTruthy();
    expect(comments.written).toEqual([{ text: "Fan replaced", panelId: "p1" }]);
    expect(screen.getByRole("button", { name: "2 open comments on “Inlet”" })).toBeTruthy();
  });

  it("leaves the mark out of the panel's picture", async () => {
    setup();
    const mark = await screen.findByRole("button", { name: "1 open comment on “Inlet”" });
    const card = screen.getByRole("article", { name: "Inlet" });
    expect(card.contains(mark)).toBe(true);
    const copy = copyForImage(card) as HTMLElement;
    expect(copy.textContent).toContain("Hello");
    expect(copy.querySelector('[aria-label^="1 open comment"]')).toBeNull();
  });

  it("keeps a text, and the time with it, with what it was written about", async () => {
    const { user, comments } = setup((state) => {
      state.threads = [];
    });
    const side = await openAll(user);
    const whole = { name: "Comment on the whole dashboard" };
    await user.type(within(side).getByRole("textbox", whole), "For all");
    // Picked in the filter, the panel has a field of its own.
    await pickOption(user, within(side).getByRole("combobox", { name: "Panel" }), "Inlet");
    const about = await drawer("Comments · Inlet");
    const field = within(about).getByRole("textbox", { name: "Comment on “Inlet”" });
    expect((field as HTMLTextAreaElement).value).toBe("");
    await user.click(within(about).getByRole("button", { name: "Time range" }));
    await user.type(field, "For the panel{Enter}");
    await within(about).findByText("For the panel");
    expect(comments.written).toEqual([
      { text: "For the panel", panelId: "p1", timeRange: expect.anything() },
    ]);
    // Back at the whole dashboard, its text is there and carries no time.
    await user.click(within(about).getByRole("button", { name: "On the whole dashboard" }));
    const again = within(about).getByRole("textbox", whole);
    expect((again as HTMLTextAreaElement).value).toBe("For all");
    await waitFor(() => expect(document.activeElement).toBe(again));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(comments.written).toHaveLength(2));
    expect(comments.written[1]).toEqual({ text: "For all" });
  });

  it("sends a comment once, also when the drawer is closed and opened meanwhile", async () => {
    let arrive = () => {};
    const { user, comments } = setup((state) => {
      state.threads = [];
      state.holdWrites = new Promise<void>((resolve) => {
        arrive = resolve;
      });
    });
    const named = { name: "Comment on the whole dashboard" };
    const side = await openAll(user);
    await user.type(within(side).getByRole("textbox", named), "Once{Enter}");
    await waitFor(() => expect(comments.written).toHaveLength(1));
    await user.click(within(side).getByRole("button", { name: "Close" }));
    const again = await openAll(user);
    const field = within(again).getByRole("textbox", named) as HTMLTextAreaElement;
    expect(field.value).toBe("Once");
    await user.type(field, "{Enter}");
    // What is typed meanwhile is the next comment.
    await user.type(field, " and more");
    await act(async () => arrive());
    await waitFor(() => expect(field.value).toBe("and more"));
    expect(comments.written).toEqual([{ text: "Once" }]);
  });

  it("keeps an unsent text while the person is on another page", async () => {
    const { user, app } = setup();
    const named = { name: "Comment on the whole dashboard" };
    await user.type(within(await openAll(user)).getByRole("textbox", named), "Half a th");
    await act(() => app.router.navigate({ to: "/dashboards" }));
    await waitFor(() => expect(screen.queryByRole("textbox", named)).toBeNull());
    await act(() =>
      app.router.navigate({ to: "/dashboards/$dashboardId", params: { dashboardId: "d-main" } }),
    );
    const field = within(await openAll(user)).getByRole("textbox", named);
    expect((field as HTMLTextAreaElement).value).toBe("Half a th");
  });

  it.each([403, 404] as const)(
    "takes the comments off the screen once they may not be read (%i)",
    async (status) => {
      const { user, comments } = setup();
      const side = await openAll(user);
      await within(side).findByText("warm");
      await waitFor(() => expect(live.sockets).toHaveLength(1));
      const socket = live.last();
      act(() => socket.open());
      const follow = socket.sent.find((message) => message.type === "comments");
      comments.lost = status;
      act(() => socket.receive({ type: "comments", id: String(follow?.id) }));
      await waitFor(() => expect(within(side).queryByText("warm")).toBeNull());
      expect(await within(side).findByRole("alert")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /open comment on/ })).toBeNull();
      // It does not keep asking.
      const asked = comments.requests.length;
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(comments.requests.length).toBe(asked);
    },
  );

  it("keeps what was typed when the server refuses it, and says why", async () => {
    const { user } = setup((state) => {
      state.refuse = {
        status: 429,
        code: "rate_limited",
        reason: "comments.too_many",
        params: { max: "30" },
      };
    });
    const side = await openAll(user);
    const field = within(side).getByRole("textbox", { name: "Comment on the whole dashboard" });
    await user.type(field, "Again{Enter}");
    expect((await within(side).findByRole("alert")).textContent).toContain("30");
    expect((field as HTMLTextAreaElement).value).toBe("Again");
  });

  it("answers, resolves and reopens a thread", async () => {
    const { user, comments } = setup((state) => {
      state.threads = [fakeThread("t0", [fakeComment("t0", "About everything")])];
    });
    const side = await openAll(user);
    const thread = await within(side).findByRole("article", { name: "Thread by Jonas Brandt" });
    // Going into a thread selects it and leaves the focus where the person put it.
    act(() => within(thread).getByRole("button", { name: "Answer" }).focus());
    expect(thread.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Answer");
    await user.click(within(thread).getByRole("button", { name: "Answer" }));
    await user.type(
      within(thread).getByRole("textbox", { name: "Answer to Jonas Brandt" }),
      "Yes{Enter}",
    );
    expect(await within(side).findByText("Yes")).toBeTruthy();
    expect(comments.written.at(-1)).toEqual({ text: "Yes", threadId: "t0" });
    await user.click(within(side).getByRole("button", { name: "Mark as resolved" }));
    await within(side).findByRole("heading", { name: "No comments yet" });
    await user.click(within(side).getByRole("radio", { name: "Resolved 1" }));
    expect(await within(side).findByText(/Resolved by Ada Lovelace/)).toBeTruthy();
    await user.click(within(side).getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(comments.threads[0]?.resolvedAt).toBeNull());
  });

  it("changes and deletes only the own comments", async () => {
    const { user, comments } = setup((state) => {
      const mine = fakeComment("t0", "Mine", { own: true });
      state.threads = [fakeThread("t0", [mine, fakeComment("a1", "Theirs")])];
    });
    const side = await openAll(user);
    await within(side).findByText("Mine");
    const menus = within(side).getAllByRole("button", { name: /^More for the comment/ });
    expect(menus).toHaveLength(1);
    await user.click(menus[0] as HTMLElement);
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const field = within(side).getByRole("textbox", { name: "Edit comment" });
    await user.clear(field);
    await user.type(field, "Better{Enter}");
    expect(await within(side).findByText("Better")).toBeTruthy();
    expect(within(side).getByText(/edited/)).toBeTruthy();
    await user.click(within(side).getByRole("button", { name: /^More for the comment/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.getByRole("dialog"));
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await within(side).findByText("Ada Lovelace deleted this comment.")).toBeTruthy();
    expect(comments.threads[0]?.comments[1]?.text).toBe("Theirs");
  });

  it.each([
    ["permission", "Your role does not have"],
    ["organization", "only those who may edit"],
    ["trash", "in the trash"],
  ] as const)("says why nobody can write here (%s)", async (readOnly, words) => {
    const { user } = setup((state) => {
      state.access = { mayWrite: false, readOnly, mayModerate: false };
    });
    const side = await openAll(user);
    expect(await within(side).findByText(new RegExp(words))).toBeTruthy();
    await within(side).findByText("warm");
    expect(within(side).queryByRole("textbox")).toBeNull();
    expect(within(side).queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it("opens the thread a link names, also a resolved one, and clears the address", async () => {
    const { app } = setup((state) => {
      state.threads.push(
        fakeThread("old", [fakeComment("old", "Long done")], {
          resolvedAt: Date.now(),
          resolvedBy: JONAS,
        }),
      );
    }, "?comment=old");
    const side = await drawer();
    expect(await within(side).findByText("Long done")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("ARTICLE"));
    await waitFor(() => expect(app.router.state.location.search).not.toHaveProperty("comment"));
  });

  it("says so when a linked thread is gone", async () => {
    setup(undefined, "?comment=nope");
    const side = await drawer();
    expect(await within(side).findByText("This thread no longer exists.")).toBeTruthy();
  });

  it("reads the thread the live connection names, and nothing else", async () => {
    const { user, comments } = setup();
    const side = await openAll(user);
    await within(side).findByText("warm");
    await waitFor(() => expect(live.sockets).toHaveLength(1));
    const socket = live.last();
    act(() => socket.open());
    const follow = socket.sent.find((message) => message.type === "comments");
    expect(follow).toMatchObject({ dashboardId: "d-main" });
    const thread = comments.threads[0];
    thread?.comments.push(fakeComment("a1", "From someone else"));
    comments.requests.length = 0;
    act(() => socket.receive({ type: "comments", id: String(follow?.id), threadId: "t1" }));
    expect(await within(side).findByText("From someone else")).toBeTruthy();
    expect(comments.requests).toEqual(["GET /api/orgs/o1/dashboards/d-main/comments/t1"]);
  });

  it("follows again after the server ended it, as when the dashboard was in the trash", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup();
    await screen.findByRole("button", { name: "Comments, 2 open" });
    await waitFor(() => expect(live.sockets).toHaveLength(1));
    const socket = live.last();
    act(() => socket.open());
    const follow = socket.sent.find((message) => message.type === "comments");
    const id = String(follow?.id);
    act(() =>
      socket.receive({
        type: "error",
        id,
        error: { code: "forbidden", message: "no", reason: "live.forbidden" },
      }),
    );
    // Nothing else used the connection, so it closed meanwhile; following opens a new one.
    await act(() => vi.advanceTimersByTimeAsync(FOLLOW_AGAIN_MS));
    await waitFor(() => expect(live.sockets).toHaveLength(2));
    const next = live.last();
    act(() => next.open());
    expect(next.sent).toContainEqual(
      expect.objectContaining({ type: "comments", dashboardId: "d-main" }),
    );
  });
});
