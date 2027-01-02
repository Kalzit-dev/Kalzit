import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { StartPage, StartView } from "../../../api/generated/shapes";
import { type FakeServer, installFakeServer, TEST_USER } from "../../../test/fakeServer";
import { fetchStart, startQuery } from "../api";
import { startBlock } from "../test/fakeStart";
import { useStartEdit } from "./useStartEdit";

/** The hook on the page as the server answers it now. */
async function customising(server: FakeServer) {
  const queryClient = new QueryClient();
  const start = await fetchStart("o1");
  const { queryKey } = startQuery("o1");
  queryClient.setQueryData(queryKey, start);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => useStartEdit("o1", start, start.views[0] as StartView, "My start"),
    { wrapper },
  );
  return {
    edit: () => result.current,
    page: () => queryClient.getQueryData(queryKey) as StartPage,
    sent: () => server.calls.filter((call) => call.method !== "GET"),
  };
}

function signedIn(): FakeServer {
  return installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "Shop", role: "editor" }],
    },
  });
}

const OWN = () => [startBlock("favorites", [0, 0, 8, 7]), startBlock("recents", [8, 0, 8, 7])];

describe("saving a customised Start page", () => {
  it("makes the first change of a follower a view of their own", async () => {
    const server = signedIn();
    const { edit, page, sent } = await customising(server);
    expect(edit().dirty).toBe(false);
    await act(async () => expect(await edit().save()).toBe("unchanged"));
    expect(sent()).toEqual([]);

    act(() => edit().change({ kind: "remove", id: "recents" }));
    expect([edit().dirty, edit().canUndo]).toEqual([true, true]);
    await act(async () => expect(await edit().save()).toBe("saved"));
    expect(sent()).toMatchObject([
      {
        method: "POST",
        path: "/api/orgs/o1/start/views",
        body: { name: "My start", from: "default" },
      },
    ]);
    expect(page().origin).toBe("own");
    expect(page().views[0]?.doc.blocks.map((block) => block.id)).toEqual(["favorites"]);
    expect([edit().dirty, edit().canUndo]).toEqual([false, false]);

    // The next save goes to the view that is there now.
    act(() => edit().change({ kind: "toStart", id: "favorites" }));
    act(() =>
      edit().change({ kind: "arrange", id: "favorites", grid: { x: 4, y: 0, w: 8, h: 7 } }),
    );
    await act(async () => expect(await edit().save()).toBe("saved"));
    expect(sent().at(-1)).toMatchObject({ method: "PUT", body: { version: 1 } });
    expect(page().views[0]?.version).toBe(2);
  });

  it("discards what was changed", async () => {
    const server = signedIn();
    server.areas.start.own = OWN();
    const { edit } = await customising(server);
    act(() => edit().change({ kind: "remove", id: "recents" }));
    act(() => edit().discard());
    expect(edit().draft.blocks).toHaveLength(2);
    expect([edit().dirty, edit().canUndo]).toEqual([false, false]);
  });

  it("leaves the choice to the person when another device saved meanwhile", async () => {
    const server = signedIn();
    const { start } = server.areas;
    start.own = OWN();
    const { edit, page } = await customising(server);
    act(() => edit().change({ kind: "remove", id: "recents" }));
    start.own = [startBlock("recents", [0, 0, 24, 7])];
    start.version = 5;
    await act(async () => expect(await edit().save()).toBe("conflict"));
    expect(edit().conflict?.version).toBe(5);
    expect(edit().draft.blocks.map((block) => block.id)).toEqual(["favorites"]);

    await act(async () => expect(await edit().keepMine()).toBe("saved"));
    expect(edit().conflict).toBeNull();
    expect(page().views[0]).toMatchObject({ version: 6, doc: { blocks: [{ id: "favorites" }] } });

    act(() => edit().change({ kind: "remove", id: "favorites" }));
    start.own = OWN();
    start.version = 9;
    await act(async () => expect(await edit().save()).toBe("conflict"));
    await act(async () => edit().loadOther());
    expect([edit().conflict, edit().dirty]).toEqual([null, false]);
    expect(edit().draft.blocks).toHaveLength(2);
    expect(page().views[0]?.version).toBe(9);
  });

  it("goes back to the default, and takes that back", async () => {
    const server = signedIn();
    server.areas.start.own = [startBlock("recents", [0, 0, 24, 7])];
    const { edit, page } = await customising(server);
    let back: (() => Promise<void>) | undefined;
    await act(async () => {
      back = await edit().reset();
    });
    expect(page().origin).toBe("builtin");
    expect(edit().draft.blocks.map((block) => block.id)).toEqual(["favorites", "recents"]);
    await act(async () => back?.());
    expect(page().origin).toBe("own");
    expect(page().views[0]?.doc.blocks.map((block) => block.grid.w)).toEqual([24]);
  });

  it("keeps the changes when saving fails", async () => {
    const server = signedIn();
    server.areas.start.own = OWN();
    const { edit } = await customising(server);
    act(() => edit().change({ kind: "remove", id: "recents" }));
    server.failNext("/api/orgs/o1/start/views/v1", 500, "internal");
    await act(async () => {
      await expect(edit().save()).rejects.toThrow();
    });
    expect(edit().dirty).toBe(true);
    expect(edit().draft.blocks).toHaveLength(1);
  });
});
