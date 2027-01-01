import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeServer } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID, PROM_ID } from "./test/fakeDatasources";

/** What is typed, tested and saved on a data source's form, and what must not get lost there. */
function open(path: string) {
  const server = installFakeServer({ signedIn: true });
  return { server, ...renderApp(path) };
}
type Opened = ReturnType<typeof open>;

const PG_PATH = `/api/orgs/o1/datasources/${PG_ID}`;
const nameField = () => screen.findByRole("textbox", { name: "Name" }) as Promise<HTMLInputElement>;
const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" });
const formTest = () =>
  screen.getAllByRole("button", { name: "Test connection" }).at(-1) as HTMLElement;
const patches = (server: Opened["server"]) =>
  server.calls.filter((call) => call.method === "PATCH" && call.path.includes(PG_ID));

function stored(server: Opened["server"], id = PG_ID) {
  const source = server.areas.datasources.datasources.find((each) => each.id === id);
  if (source === undefined) throw new Error("no source");
  return source;
}

async function retype(user: Opened["user"], input: HTMLElement, text: string) {
  await user.clear(input);
  await user.type(input, text);
}

/** Leaves the page by the navigation; the router answers with the page or with the question. */
async function leaveByNav(user: Opened["user"]) {
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  await user.click(within(nav).getByRole("link", { name: "Dashboards" }));
}

describe("the form of a stored data source", () => {
  it("starts anew for another source opened from the page itself", async () => {
    const { app, server, user } = open(`/data-sources/${PROM_ID}`);
    await screen.findByDisplayValue("Metrics");
    const go = (datasourceId: string) =>
      act(() =>
        app.router.navigate({ to: "/data-sources/$datasourceId", params: { datasourceId } }),
      );
    await go(PG_ID);
    await screen.findByDisplayValue("Sales DB");
    await user.click(formTest());
    await screen.findByText("Connected in 12 ms");
    // Its data is at hand from before, so nothing is loaded in between.
    await go(PROM_ID);
    expect(await screen.findByRole("heading", { level: 1, name: "Metrics" })).toBeTruthy();
    expect((await nameField()).value).toBe("Metrics");
    expect(screen.queryByText("Connected in 12 ms")).toBeNull();
    const url = stored(server, PROM_ID).settings.url;
    await retype(user, await nameField(), "Metrics 2");
    await user.click(save());
    await screen.findByText("Saved.");
    expect(stored(server, PROM_ID)).toMatchObject({ name: "Metrics 2", settings: { url } });
    expect(stored(server).name).toBe("Sales DB");
  });

  it("keeps what is typed while a save runs, as unsaved", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    const name = await nameField();
    await retype(user, name, "One");
    const release = server.holdNext(PG_PATH);
    await user.click(save());
    await user.type(name, " two");
    release();
    expect(await screen.findByRole("heading", { level: 1, name: "One" })).toBeTruthy();
    expect((await nameField()).value).toBe("One two");
    expect(screen.queryByText("Saved.")).toBeNull();
    await leaveByNav(user);
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    // The next save goes out on the version just stored.
    await user.click(save());
    await screen.findByText("Saved.");
    expect(stored(server).name).toBe("One two");
    expect(patches(server)).toHaveLength(2);
  });

  it("keeps what was typed when the question about someone else's change is closed", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    await retype(user, await nameField(), "Mine");
    stored(server).name = "Theirs";
    stored(server).updatedAt += 1;
    await user.click(save());
    await screen.findByRole("dialog", { name: "Changed in the meantime" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await nameField()).value).toBe("Mine");
    expect(stored(server).name).toBe("Theirs");
    // Nothing was decided: the next save asks again.
    await user.click(save());
    expect(await screen.findByRole("dialog", { name: "Changed in the meantime" })).toBeTruthy();
  });

  it("still asks before the page is left after a refused save", async () => {
    const { server, user, location } = open(`/data-sources/${PG_ID}`);
    await retype(user, await nameField(), "Metrics");
    server.failNext(PG_PATH, 409, "conflict", "PATCH", "name");
    await user.click(save());
    expect(await screen.findByText(/^Another data source already has this name/)).toBeTruthy();
    await leaveByNav(user);
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeTruthy();
    expect(location().pathname).toBe(`/data-sources/${PG_ID}`);
  });

  it("shows no late result of a test of settings that changed since", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    await nameField();
    await user.click(screen.getByRole("button", { name: /^Limits/ }));
    const limit = field("Row limit (optional)");
    await user.type(limit, "10");
    const release = server.holdNext("/api/orgs/o1/datasources/test");
    await user.click(formTest());
    await user.type(limit, "0");
    release();
    await waitFor(() => expect(server.areas.datasources.tests).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByText(/Connected in \d+ ms/)).toBeNull();
    expect(screen.getByText("Not tested yet")).toBeTruthy();
  });

  it("ignores a test that answers after a save, for it was of the settings before", async () => {
    const { server, user, app } = open(`/data-sources/${PG_ID}`);
    await nameField();
    const release = server.holdNext(`${PG_PATH}/health`);
    await user.click(formTest());
    await user.click(screen.getByRole("button", { name: /^Limits/ }));
    await user.type(field("Row limit (optional)"), "10");
    await user.click(save());
    await screen.findByText("Saved.");
    release();
    await waitFor(() => expect(server.areas.datasources.healthChecks).toEqual([PG_ID]));
    await new Promise((done) => setTimeout(done, 100));
    // Neither the header, nor the form, nor what the list reads.
    expect(screen.queryByText(/Connected/)).toBeNull();
    expect(app.queryClient.getQueryData(["datasource-health", "o1", PG_ID])).toBeUndefined();
  });

  it("puts no one else's change back after saving over it while typing on", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    await retype(user, await nameField(), "Mine");
    stored(server).settings = { ...stored(server).settings, maxRows: 77 };
    stored(server).updatedAt += 1;
    await user.click(save());
    const over = await screen.findByRole("button", { name: "Save mine over it" });
    const release = server.holdNext(PG_PATH);
    await user.click(over);
    await user.type(await nameField(), " too");
    release();
    expect(await screen.findByRole("heading", { level: 1, name: "Mine" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Limits/ }));
    expect(field("Row limit (optional)").value).toBe("77");
    await user.click(save());
    await screen.findByText("Saved.");
    expect(stored(server)).toMatchObject({ name: "Mine too", settings: { maxRows: 77 } });
  });

  it("counts a connection string that cannot be read as typed", async () => {
    const { user } = open(`/data-sources/${PG_ID}`);
    await nameField();
    await user.click(screen.getByRole("radio", { name: "Connection string" }));
    await user.clear(field("Connection string"));
    await user.type(field("Connection string"), "nonsense");
    await leaveByNav(user);
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeTruthy();
  });

  it("puts the connection fields back when the typed login holds an unescaped character", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    await nameField();
    const before = { ...stored(server).settings };
    await user.click(screen.getByRole("radio", { name: "Connection string" }));
    await user.clear(field("Connection string"));
    await user.type(field("Connection string"), "postgres://someone:12/ss@other.intern/elsewhere");
    expect(screen.getByText(/character in the login must be escaped/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Fields" }));
    expect(field("Host").value).toBe(before.host);
    await retype(user, await nameField(), "Renamed");
    await user.click(save());
    await screen.findByText("Saved.");
    // Neither a piece of the login nor the password "12" was sent.
    expect(stored(server)).toMatchObject({ name: "Renamed", settings: before });
    expect(patches(server).at(-1)?.body).toMatchObject({ name: "Renamed", secrets: {} });
    expect(patches(server).at(-1)?.body).not.toHaveProperty("settings");
  });

  it("keeps the form and what was typed when reading the source again fails", async () => {
    const { server, user, app } = open(`/data-sources/${PG_ID}`);
    await retype(user, await nameField(), "Mine");
    server.failNext(PG_PATH, 503, "busy", "GET");
    await act(() => app.queryClient.invalidateQueries());
    await new Promise((done) => setTimeout(done, 100));
    expect((await nameField()).value).toBe("Mine");
  });

  it("keeps the saved source's late test out of a form that changed since", async () => {
    const { server, user } = open(`/data-sources/${PG_ID}`);
    await nameField();
    await user.click(screen.getByRole("button", { name: /^Limits/ }));
    const release = server.holdNext(`${PG_PATH}/health`);
    await user.click(formTest());
    await user.type(field("Row limit (optional)"), "10");
    release();
    await waitFor(() => expect(server.areas.datasources.healthChecks).toEqual([PG_ID]));
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByText("Connected in 12 ms")).toBeNull();
    expect(screen.getByText("Not tested yet")).toBeTruthy();
  });
});

describe("the form of a new data source", () => {
  it("asks before a filled form is left, and not after the source was added", async () => {
    const { user, location } = open("/data-sources/new?kind=sqlite");
    await user.type(await nameField(), "Local");
    await leaveByNav(user);
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect((await nameField()).value).toBe("Local");
    await user.type(field("Absolute path of the file"), "/data/a.db");
    await user.click(screen.getByRole("button", { name: "Add data source" }));
    await waitFor(() => expect(location().pathname).toMatch(/^\/data-sources\/ds-new/));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the added source with what was typed while it was being added", async () => {
    const { server, user, location } = open("/data-sources/new?kind=sqlite");
    await user.type(await nameField(), "Local");
    await user.type(field("Absolute path of the file"), "/data/a.db");
    const release = server.holdNext("/api/orgs/o1/datasources");
    await user.click(screen.getByRole("button", { name: "Add data source" }));
    // The kind is settled while the source is being added.
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "PostgreSQL", hidden: true }).closest("[inert]"),
      ).not.toBeNull(),
    );
    await user.type(await nameField(), " two");
    release();
    await waitFor(() => expect(location().pathname).toMatch(/^\/data-sources\/ds-new/));
    expect(await screen.findByRole("heading", { level: 1, name: "Local" })).toBeTruthy();
    expect((await nameField()).value).toBe("Local two");
    await leaveByNav(user);
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(save());
    await screen.findByText("Saved.");
    const added = server.areas.datasources.datasources.filter((each) => /^Local/.test(each.name));
    expect(added.map((each) => [each.name, each.settings.path])).toEqual([
      ["Local two", "/data/a.db"],
    ]);
  });

  it("puts what came from the add page in only once", async () => {
    const { server, user, app, location } = open("/data-sources/new?kind=sqlite");
    await user.type(await nameField(), "Local");
    await user.type(field("Absolute path of the file"), "/data/a.db");
    let release = server.holdNext("/api/orgs/o1/datasources");
    await user.click(screen.getByRole("button", { name: "Add data source" }));
    await user.type(await nameField(), " two");
    release();
    await waitFor(() => expect(location().pathname).toMatch(/^\/data-sources\/ds-new/));
    await screen.findByRole("heading", { level: 1, name: "Local" });
    const path = `/api/orgs/o1/datasources/${location().pathname.split("/").at(-1)}`;
    release = server.holdNext(path);
    await user.click(save());
    await user.type(await nameField(), " three");
    release();
    await screen.findByRole("heading", { level: 1, name: "Local two" });
    // Access is taken away and given back: the form starts again, from what is stored.
    server.failNext(path, 403, "forbidden", "GET");
    await act(() => app.queryClient.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull());
    await act(() => app.queryClient.invalidateQueries());
    expect((await nameField()).value).toBe("Local two");
    await leaveByNav(user);
    await waitFor(() => expect(location().pathname).toBe("/dashboards"));
  });

  it("asks for a password with an unescaped / again, and shows no part of it", async () => {
    const { server, user } = open("/data-sources/new?kind=postgres");
    await user.type(await nameField(), "Shop");
    await user.click(screen.getByRole("radio", { name: "Connection string" }));
    const box = field("Connection string");
    await user.clear(box);
    await user.click(box);
    await user.paste("postgres://reader:se/cret@db.intern/shop");
    expect(screen.getByText(/character in the login must be escaped/)).toBeTruthy();
    expect(box.value).toBe("postgres://reader:••••••••/••••••••@db.intern/shop");
    expect(document.body.textContent).not.toMatch(/cret/);
    await user.click(screen.getByRole("button", { name: "Add data source" }));
    expect(server.areas.datasources.datasources.some((each) => each.name === "Shop")).toBe(false);
  });

  it("asks before another kind drops what was typed, and only then", async () => {
    const { user, location } = open("/data-sources/new?kind=sqlite");
    await nameField();
    // Untouched: the kind changes at once.
    await user.click(screen.getByRole("link", { name: "Change kind" }));
    await user.click(await screen.findByRole("link", { name: "SQLite" }));
    await user.type(await nameField(), "Local");
    await user.click(screen.getByRole("link", { name: "Change kind" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect((await nameField()).value).toBe("Local");
    expect(location().search).toMatchObject({ kind: "sqlite" });
    await user.click(screen.getByRole("link", { name: "Change kind" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave" },
      ),
    );
    await waitFor(() => expect(location().search).not.toHaveProperty("kind"));
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("drops a test when another kind is chosen, a running one too", async () => {
    const { server, user } = open("/data-sources/new?kind=sqlite");
    const choose = async (kind: string) => {
      await user.click(screen.getByRole("link", { name: kind }));
      const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
      await user.click(within(dialog).getByRole("button", { name: "Leave" }));
    };
    await user.type(await nameField(), "Local");
    await user.type(field("Absolute path of the file"), "/data/a.db");
    await user.click(formTest());
    await screen.findByText("Connected in 7 ms");
    await choose("PostgreSQL");
    await screen.findByRole("textbox", { name: "Host" });
    await waitFor(() => expect(screen.getByText("Not tested yet")).toBeTruthy());
    expect(screen.queryByText("Connected in 7 ms")).toBeNull();

    // Nothing was typed since, so nothing is asked.
    await user.click(screen.getByRole("link", { name: "SQLite" }));
    await user.type(await nameField(), "Local");
    await user.type(field("Absolute path of the file"), "/data/a.db");
    const release = server.holdNext("/api/orgs/o1/datasources/test");
    await user.click(formTest());
    await choose("PostgreSQL");
    release();
    await waitFor(() => expect(server.areas.datasources.tests).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByText("Connected in 7 ms")).toBeNull();
  });

  it("reads a connection string typed by hand, and masks its password once the box is left", async () => {
    const { user } = open("/data-sources/new?kind=postgres");
    await nameField();
    await user.click(screen.getByRole("radio", { name: "Connection string" }));
    const box = field("Connection string");
    await user.clear(box);
    const typed = "postgres://reader:secret@db.example.test:5433/warehouse";
    await user.type(box, typed);
    expect(box.value).toBe(typed);
    await user.tab();
    expect(box.value).toBe("postgres://reader:••••••••@db.example.test:5433/warehouse");
    await user.click(screen.getByRole("radio", { name: "Fields" }));
    expect(field("Host").value).toBe("db.example.test");
    expect(field("Port (optional)").value).toBe("5433");
    expect(field("Database").value).toBe("warehouse");
    expect((screen.getByLabelText("Password (optional)") as HTMLInputElement).value).toBe("secret");
  });
});
