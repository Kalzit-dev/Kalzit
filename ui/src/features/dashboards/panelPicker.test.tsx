import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { installFakeServer } from "../../test/fakeServer";
import { pickOption } from "../../test/select";
import { emptyModel, type PanelModel } from "./model";
import { PanelPicker } from "./PanelPicker";
import { usePanelSource } from "./panelSource";
import { addDashboard } from "./test/fakeDashboards";

const t = (key: Parameters<typeof translate>[1]) => translate("en", key);

const panel = (id: string, title: string, y: number): PanelModel => ({
  id,
  type: "stat",
  title,
  grid: { x: 0, y, w: 12, h: 4 },
  targets: [],
  transformations: [],
  options: {},
  fieldConfig: {},
});

/** Two dashboards; "Sales" stores its panels out of reading order, the last without a title. */
function twoDashboards() {
  const server = installFakeServer({ signedIn: true });
  const sales = emptyModel("Sales");
  sales.panels.push(panel("b", "Orders", 4), panel("a", "Revenue", 0), panel("c", "", 8));
  addDashboard(server.areas.dashboards, "d1", sales);
  addDashboard(server.areas.dashboards, "d2", emptyModel("Stock"));
}

function draw(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return userEvent.setup();
}

function One({ dashboard = "", start = "" }: { dashboard?: string; start?: string }) {
  const [dashboardId, setDashboardId] = useState(dashboard);
  const [panelId, setPanelId] = useState(start);
  const source = usePanelSource("o1", dashboardId);
  return (
    <>
      <PanelPicker
        source={source}
        dashboardId={dashboardId}
        onDashboard={(id) => {
          setDashboardId(id);
          setPanelId("");
        }}
        storedTitle="Old dashboard"
        pick={{ kind: "one", panelId, onPanel: setPanelId }}
      />
      <output>{`${dashboardId}/${panelId}`}</output>
    </>
  );
}

function Several({ error }: { error?: string }) {
  const [all, setAll] = useState(true);
  const [panelIds, setPanelIds] = useState<string[]>([]);
  const source = usePanelSource("o1", "d1");
  return (
    <>
      <PanelPicker
        id="form"
        source={source}
        dashboardId="d1"
        onDashboard={() => undefined}
        pick={{ kind: "several", all, panelIds, onAll: setAll, onPanels: setPanelIds }}
        panelError={error}
      />
      <output>{`${all}/${panelIds.join(",")}`}</output>
    </>
  );
}

const chosen = () => document.querySelector("output")?.textContent;

describe("choosing one panel", () => {
  it("asks for the panel once a dashboard is chosen, in reading order", async () => {
    twoDashboards();
    const user = draw(<One />);
    expect(screen.queryByLabelText(t("dashboards.picker.panel"))).toBeNull();
    await screen.findByLabelText(t("dashboards.picker.dashboard"));
    await pickOption(user, screen.getByLabelText(t("dashboards.picker.dashboard")), "Sales");
    const field = await screen.findByLabelText(t("dashboards.picker.panel"));
    await expect.poll(() => field.hasAttribute("disabled")).toBe(false);
    await user.click(field);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Revenue",
      "Orders",
      t("dashboards.picker.untitled"),
    ]);
    await user.click(screen.getByRole("option", { name: "Orders" }));
    expect(chosen()).toBe("d1/b");
  });

  it("says that a stored panel is no longer on the dashboard", async () => {
    twoDashboards();
    draw(<One dashboard="d1" start="gone" />);
    const field = await screen.findByLabelText(t("dashboards.picker.panel"));
    await expect.poll(() => field.textContent).toContain(t("dashboards.picker.panelGone"));
  });

  it("keeps the stored name of a dashboard that is gone, and says so", async () => {
    twoDashboards();
    draw(<One dashboard="d9" start="a" />);
    expect((await screen.findByRole("alert")).textContent).toBe(t("dashboards.picker.missing"));
    expect(screen.getByLabelText(t("dashboards.picker.dashboard")).textContent).toContain(
      "Old dashboard",
    );
  });
});

describe("choosing the whole dashboard or some panels", () => {
  it("gives the panels in the dashboard's order, and keeps them while all are chosen", async () => {
    twoDashboards();
    const user = draw(<Several />);
    expect(screen.queryByRole("group")).toBeNull();
    await user.click(screen.getByRole("radio", { name: t("dashboards.picker.some") }));
    await user.click(await screen.findByRole("checkbox", { name: "Orders" }));
    await user.click(screen.getByRole("checkbox", { name: "Revenue" }));
    expect(chosen()).toBe("false/a,b");
    await user.click(screen.getByRole("radio", { name: t("dashboards.picker.all") }));
    expect(chosen()).toBe("true/a,b");
  });

  it("describes the panels with their error, at an id the form can put the focus on", async () => {
    twoDashboards();
    const user = draw(<Several error="Choose at least one panel." />);
    await user.click(screen.getByRole("radio", { name: t("dashboards.picker.some") }));
    const group = screen.getByRole("group", { name: t("dashboards.picker.some") });
    expect(group.id).toBe("form-panelIds");
    expect(document.getElementById(group.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Choose at least one panel.",
    );
    group.focus();
    expect(document.activeElement).toBe(group);
  });
});
