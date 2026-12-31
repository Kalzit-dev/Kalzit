import { screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { emptyModel, type PanelModel } from "./model";
import { addDashboard } from "./test/fakeDashboards";

/** How often each panel's card was drawn, by the panel's id. */
const drawn = vi.hoisted(() => new Map<string, number>());

vi.mock("./PanelCard", async (importOriginal) => {
  const real = await importOriginal<typeof import("./PanelCard")>();
  return {
    ...real,
    PanelCard: (props: ComponentProps<typeof real.PanelCard>) => {
      drawn.set(props.panel.id, (drawn.get(props.panel.id) ?? 0) + 1);
      return <real.PanelCard {...props} />;
    },
  };
});

const panel = (id: string, title: string, x: number): PanelModel => ({
  id,
  type: "table",
  title,
  grid: { x, y: 0, w: 8, h: 8 },
  targets: [{ refId: "A", datasourceId: PG_ID, query: { sql: "SELECT 1" } }],
  transformations: [],
  options: {},
  fieldConfig: {},
});

beforeEach(() => drawn.clear());

describe("the grid while editing", () => {
  it("draws only the panels whose selection changes, and their actions reach the latest draft", async () => {
    const server = installFakeServer({ signedIn: true });
    addDashboard(server.areas.dashboards, "d-grid", {
      ...emptyModel("Grid"),
      panels: [panel("p1", "First", 0), panel("p2", "Second", 8), panel("p3", "Third", 16)],
    });
    const { user } = renderApp("/dashboards/d-grid?edit=true");
    const menuOf = (title: string) =>
      within(screen.getByRole("article", { name: title })).getByRole("button", {
        name: `Panel menu of “${title}”`,
      });
    await screen.findByRole("article", { name: "First" });
    await waitFor(() => expect(screen.getAllByRole("table")).toHaveLength(3));

    await user.click(menuOf("First"));
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    drawn.clear();
    await user.click(menuOf("Second"));
    await screen.findByRole("menu");
    expect([...drawn.keys()].sort()).toEqual(["p1", "p2"]);

    // Removed one after the other: the second removal works on what the first one left.
    await user.click(screen.getByRole("menuitem", { name: /^Delete/ }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Second" })).toBeNull());
    await user.click(menuOf("Third"));
    await user.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Third" })).toBeNull());
    expect(screen.queryByRole("article", { name: "Second" })).toBeNull();
    expect(screen.getByRole("article", { name: "First" })).toBeDefined();
  });
});
