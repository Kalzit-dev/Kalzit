import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { pickOption } from "../../test/select";
import { addMongoSource, MONGO_ID, PG_ID } from "../datasources/test/fakeDatasources";
import { type DashboardModel, emptyModel, type PanelModel, type VariableModel } from "./model";
import { variablesOfPanel } from "./panelVariables";
import { addDashboard } from "./test/fakeDashboards";

function panelOf(id: string, query: unknown, extra: Partial<PanelModel> = {}): PanelModel {
  return {
    id,
    type: "table",
    title: id,
    grid: { x: 0, y: 0, w: 12, h: 8 },
    targets: [{ refId: "A", datasourceId: "pg", query }],
    transformations: [],
    options: {},
    fieldConfig: {},
    ...extra,
  };
}

const custom = (name: string): VariableModel => ({ name, type: "custom", options: ["eu", "us"] });

function used(panel: PanelModel, saved: VariableModel[], values = {}): string[] | null {
  const names = variablesOfPanel(panel, values, saved, new Set([panel.id]));
  return names === null ? null : [...names].sort();
}

describe("the variables a panel's answer depends on", () => {
  const saved = [custom("region"), custom("team")];

  it("are those its queries name, in any notation", () => {
    expect(used(panelOf("p", { sql: "SELECT 1" }), saved)).toEqual([]);
    const braced = (name: string) => `$\{${name}}`;
    for (const sql of [
      "r = $region",
      `r = ${braced("region")}`,
      `r IN (${braced("region:csv")})`,
      "$__in(r, region)",
    ]) {
      expect(used(panelOf("p", { sql }), saved)).toEqual(["region"]);
    }
    // A graph pattern names its parameters without a sign.
    const pattern = { pattern: { nodes: [{ where: [{ param: "team" }] }] } };
    expect(
      used(
        panelOf("p", null, { targets: [{ refId: "A", datasourceId: "neo", query: pattern }] }),
        saved,
      ),
    ).toEqual(["team"]);
  });

  it("include those of its steps, of a hidden query and the one it repeats over", () => {
    const sql = { sql: "SELECT 1" };
    expect(
      used(panelOf("p", sql, { transformations: [{ kind: "x", of: "$team" }] }), saved),
    ).toEqual(["team"]);
    const hidden = { refId: "B", datasourceId: "pg", query: { sql: "$region" }, hide: true };
    expect(used(panelOf("p", sql, { targets: [hidden] }), saved)).toEqual(["region"]);
    expect(
      used(panelOf("p", sql, { repeat: { variable: "team", direction: "horizontal" } }), saved),
    ).toEqual(["team"]);
  });

  it("include those that decide the options of a variable it uses", () => {
    const chain: VariableModel[] = [
      { name: "country", type: "query", datasourceId: "pg", query: { sql: "SELECT c" } },
      {
        name: "city",
        type: "query",
        datasourceId: "pg",
        query: { sql: "SELECT c WHERE l = $country" },
      },
      {
        name: "shop",
        type: "query",
        datasourceId: "pg",
        query: { sql: "SELECT s WHERE c = $city" },
      },
      custom("team"),
    ];
    expect(used(panelOf("p", { sql: "s = $shop" }), chain)).toEqual(["city", "country", "shop"]);
    expect(used(panelOf("p", { sql: "s = $country" }), chain)).toEqual(["country"]);
  });

  it("include the source it runs on and the filters that reach it", () => {
    const own: VariableModel[] = [
      { name: "src", type: "datasource", datasourceKind: "elasticsearch", current: "es" },
      { name: "filters", type: "adhoc", datasourceId: "es" },
    ];
    const on = (datasourceId: string) =>
      panelOf("p", null, { targets: [{ refId: "A", datasourceId, query: { lucene: "*" } }] });
    expect(used(on("$src"), own, { src: "es" })).toEqual(["filters", "src"]);
    expect(used(on("es"), own)).toEqual(["filters"]);
    expect(used(on("pg"), own)).toEqual([]);
  });

  it("are all of them for a panel the server does not list", () => {
    const panel = panelOf("p", { sql: "SELECT 1" });
    expect(variablesOfPanel(panel, {}, saved, new Set(["other"]))).toBeNull();
    expect(variablesOfPanel(panel, {}, saved, undefined)).toBeNull();
  });
});

describe("changing a variable", () => {
  function setup(model: Partial<DashboardModel>, role = "editor") {
    const server = installFakeServer({
      signedIn: true,
      user: {
        ...TEST_USER,
        isServerAdmin: false,
        orgs: [{ id: "o1", name: "Org", role }],
      },
    });
    addMongoSource(server.areas.datasources);
    server.areas.datasources.mongo.orders = Array.from({ length: 1200 }, (_, i) => ({ n: i }));
    const fake = server.areas.dashboards;
    addDashboard(fake, "d-main", { ...emptyModel("Main"), ...model });
    const asked = (id: string) => fake.panelQueries.filter((q) => q.panelId === id);
    return { fake, asked, ...renderApp("/dashboards/d-main") };
  }

  const on = (id: string, sql: string, extra: Partial<PanelModel> = {}) =>
    panelOf(id, null, {
      targets: [{ refId: "A", datasourceId: PG_ID, query: { sql } }],
      ...extra,
    });

  // A viewer sees no data source: what the panels depend on comes with the dashboard.
  it.each(["editor", "viewer"])(
    "runs the panels that use it and no other, whose links still follow it (%s)",
    async (role) => {
      const { asked, user } = setup(
        {
          variables: [custom("region"), custom("team")],
          panels: [
            on("p-region", "SELECT * FROM orders WHERE r = $region"),
            on("p-plain", "SELECT * FROM orders", {
              grid: { x: 12, y: 0, w: 12, h: 8 },
              links: [{ title: "Details", url: "/dashboards/x?region=$region" }],
            }),
          ],
        },
        role,
      );
      await waitFor(() => expect(asked("p-region")).toHaveLength(1));
      await waitFor(() => expect(asked("p-plain")).toHaveLength(1));
      await pickOption(user, await screen.findByRole("combobox", { name: "region" }), "us");
      await waitFor(() => expect(asked("p-region")).toHaveLength(2));
      expect(asked("p-region").at(-1)?.body.variables).toMatchObject({ region: "us" });

      const plain = screen.getByRole("article", { name: "p-plain" });
      await waitFor(() => expect(plain.getAttribute("aria-busy")).toBe("false"));
      expect(asked("p-plain")).toHaveLength(1);
      expect(await within(plain).findByRole("table")).toBeTruthy();
      await user.click(within(plain).getByRole("button", { name: "Panel menu of “p-plain”" }));
      expect(
        (await screen.findByRole("menuitem", { name: /Details/ })).getAttribute("href"),
      ).toMatch(/region=us/);
    },
  );

  it("runs a panel the server does not list", async () => {
    const { asked, user } = setup({
      variables: [custom("region")],
      panels: [
        panelOf("p-gone", null, {
          targets: [{ refId: "A", datasourceId: "gone", query: { sql: "SELECT 1" } }],
        }),
      ],
    });
    await waitFor(() => expect(asked("p-gone")).toHaveLength(1));
    await pickOption(user, await screen.findByRole("combobox", { name: "region" }), "us");
    await waitFor(() => expect(asked("p-gone")).toHaveLength(2));
  });

  it("sends the values of now with the next run of a panel it left alone", async () => {
    const { asked, user } = setup({
      variables: [custom("region")],
      panels: [on("p-plain", "SELECT * FROM orders")],
    });
    await waitFor(() => expect(asked("p-plain")).toHaveLength(1));
    await pickOption(user, await screen.findByRole("combobox", { name: "region" }), "us");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(asked("p-plain")).toHaveLength(2));
    expect(asked("p-plain").at(-1)?.body.variables).toEqual({ region: "us" });
  });

  it("asks for a later page with the values its first page was asked with", async () => {
    const { asked, user } = setup({
      variables: [custom("region")],
      panels: [
        panelOf("p-docs", null, {
          type: "documents",
          targets: [
            { refId: "A", datasourceId: MONGO_ID, query: { collection: "orders", pipeline: "[]" } },
          ],
        }),
      ],
    });
    await screen.findByRole("button", { name: "Load more documents" });
    await pickOption(user, await screen.findByRole("combobox", { name: "region" }), "us");
    await user.click(await screen.findByRole("button", { name: "Load more documents" }));
    await waitFor(() => expect(asked("p-docs").at(-1)?.body.cursors).toEqual({ A: "1000" }));
    const [first] = asked("p-docs");
    expect(first?.body.variables).toEqual({ region: "eu" });
    expect(asked("p-docs").at(-1)?.body.variables).toEqual({ region: "eu" });
  });
});
