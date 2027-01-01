import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeServer } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";

/** Opens the list with `count` more sources than the two of the fake, the last the newest. */
function openLong(count: number) {
  const server = installFakeServer({ signedIn: true });
  const state = server.areas.datasources;
  for (let i = 0; i < count; i++) {
    const at = Date.UTC(2026, 5, 1) + i;
    state.datasources.push({
      id: `ds-${i}`,
      name: `Source ${String(i).padStart(3, "0")}`,
      kind: "sqlite",
      settings: { path: `/data/${i}.db` },
      secrets: {},
      createdAt: at,
      updatedAt: at,
    });
  }
  return { server, state, ...renderApp("/data-sources") };
}

const lists = (server: ReturnType<typeof installFakeServer>) =>
  server.calls.filter((call) => call.method === "GET" && call.path.includes("/datasources?"));

const names = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("link")[0]?.textContent);

describe("a list of more than 50 data sources", () => {
  it("sorts all of them by name, not only the newest ones", async () => {
    const { user } = openLong(60);
    const table = await screen.findByRole("table");
    // "Metrics" and "Sales DB" come first, then the oldest of the others.
    expect(names(table).slice(0, 4)).toEqual(["Metrics", "Sales DB", "Source 000", "Source 001"]);
    expect(names(table)).toHaveLength(50);
    expect(screen.getByText("62 of 62 sources")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(names(table)).toHaveLength(62));
    expect(names(table).at(-1)).toBe("Source 059");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("filters and counts all of them", async () => {
    const { user } = openLong(60);
    await screen.findByRole("table");
    expect(screen.getByRole("radio", { name: /^All 62/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^Metrics 1/ })).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search name or kind" }), "Source 00");
    expect(screen.getByText("10 of 62 sources")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Source 000" })).toBeTruthy();
  });

  it("shows the status figures when only an old source was tested", async () => {
    const { user, state } = openLong(60);
    const oldest = state.datasources.find((source) => source.id === "ds-0");
    if (oldest === undefined) throw new Error("no source");
    oldest.lastTest = { ok: false, warnings: [], testedAt: Date.now() - 60_000, latencyMs: 3 };
    const tiles = await screen.findByRole("region", { name: "Status overview" });
    const down = within(tiles).getByRole("button", { name: /Unreachable/ });
    expect(down.textContent).toContain("1");
    expect(down.textContent).toContain("Source 000");
    expect(tiles.textContent).not.toContain("+");
    await user.click(down);
    expect(names(screen.getByRole("table"))).toEqual(["Source 000"]);
  });

  it("puts the last changed first, whenever it was added", async () => {
    const { user, state } = openLong(60);
    const oldest = state.datasources.find((source) => source.id === "ds-0");
    if (oldest === undefined) throw new Error("no source");
    oldest.updatedAt = Date.UTC(2027, 0, 1);
    const table = await screen.findByRole("table");
    await pickOption(user, screen.getByRole("combobox", { name: "Sort" }), "changed");
    expect(names(table)[0]).toBe("Source 000");
  });

  it("asks once for up to 200 sources and follows the cursor beyond", async () => {
    const { server } = openLong(230);
    await screen.findByText("232 of 232 sources");
    expect(lists(server).map((call) => call.path.split("?")[1])).toEqual([
      "limit=200",
      "limit=200&cursor=200",
    ]);
  });

  it("says so once when a further page cannot be loaded, and does not ask again and again", async () => {
    const { server, user } = openLong(230);
    await screen.findByText("232 of 232 sources");
    await user.type(screen.getByRole("searchbox", { name: "Search name or kind" }), "Source 2");
    const before = lists(server).length;
    server.failNext("/api/orgs/o1/datasources?limit=200&cursor=200", 503, "busy", "GET");
    const table = screen.getByRole("table");
    await user.click(within(table).getByRole("checkbox", { name: "Select “Source 229”" }));
    await user.click(screen.getByRole("button", { name: "Actions for “Source 229”" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));
    expect(await screen.findByText(/^The data sources could not be read again\./)).toBeTruthy();
    await new Promise((done) => setTimeout(done, 300));
    expect(lists(server).length - before).toBe(2);
    // The rows, the filter and the selection stay; trying again clears the notice.
    expect(screen.getByText("30 of 232 sources")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Search name or kind" })).toHaveProperty(
      "value",
      "Source 2",
    );
    expect(screen.getByText("1 selected of 30")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/could not be read again/)).toBeNull());
    expect(screen.getByText("1 selected of 30")).toBeTruthy();
  });

  /** Draws all sources, `total` of them, and selects them. */
  async function selectAll(total = 112) {
    const opened = openLong(total - 2);
    const { user } = opened;
    const table = await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await user.click(within(table).getByRole("checkbox", { name: "Select all shown sources" }));
    const bar = screen.getByRole("region", { name: "Selection" });
    expect(within(bar).getByText(`${total} selected of ${total}`)).toBeTruthy();
    return { ...opened, bar };
  }
  const parts = (state: { bulk: Record<string, unknown>[] }) =>
    state.bulk.map((body) => [body.action, (body.ids as string[]).length]);

  it("moves more than 100 to the trash in parts, and Undo brings back all of them", async () => {
    const { user, state, bar } = await selectAll();
    await user.click(within(bar).getByRole("button", { name: "Move to trash" }));
    expect(await screen.findByText("112 data sources are in the trash.")).toBeTruthy();
    expect(parts(state)).toEqual([
      ["delete", 100],
      ["delete", 12],
    ]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Restored: 112")).toBeTruthy();
    expect(parts(state).slice(2)).toEqual([
      ["restore", 100],
      ["restore", 12],
    ]);
    expect(await screen.findByText("112 of 112 sources")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Selection" })).toBeNull();
  });

  it("offers Undo again for what could not be restored, also when that is everything", async () => {
    const { server, user, state, bar } = await selectAll(101);
    await user.click(within(bar).getByRole("button", { name: "Move to trash" }));
    await screen.findByText("101 data sources are in the trash.");
    server.failNext("/api/orgs/o1/datasources/bulk", 503, "busy", "POST");
    const before = lists(server).length;
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(lists(server).length).toBeGreaterThan(before));
    expect(await screen.findByText("101 data sources are in the trash.")).toBeTruthy();
    // Someone else restored the last one meanwhile: the server refuses that part.
    const [lastId] = (state.bulk[1]?.ids ?? []) as string[];
    const last = state.datasources.find(({ id }) => id === lastId);
    if (last === undefined) throw new Error("no source");
    delete last.deletedAt;
    await user.click(screen.getByRole("button", { name: "Undo" }));
    // One is left, and named.
    expect(await screen.findByText(`“${last.name}” is in the trash.`)).toBeTruthy();
    expect(parts(state).slice(2)).toEqual([["restore", 100]]);
  });

  it("says how many were moved when a part fails, and keeps the rest selected", async () => {
    const { user, state, bar } = await selectAll();
    // Someone else trashed one of the second part meanwhile: the server refuses that part.
    const gone = state.datasources.find((source) => source.id === "ds-109");
    if (gone === undefined) throw new Error("no source");
    gone.deletedAt = Date.now();
    await user.click(within(bar).getByRole("button", { name: "Move to trash" }));
    expect(await screen.findByText(/^100 data sources are in the trash\. ./)).toBeTruthy();
    expect(await screen.findByText("11 selected of 11")).toBeTruthy();
    // Undo is for those that were moved, and leaves the selection of the others alone.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Restored: 100")).toBeTruthy();
    expect(await screen.findByText("11 selected of 111")).toBeTruthy();
    expect(parts(state)).toEqual([
      ["delete", 100],
      ["restore", 100],
    ]);
  });
});
