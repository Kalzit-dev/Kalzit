import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { PG_ID } from "../datasources/test/fakeDatasources";
import { pathLine, timingSentence } from "./PolicyTree";
import { buildTree, findNode, type Policy } from "./policyModel";
import { FAKE_STATUS_ROUTING, fakePolicy, fakeRoot } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});
const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("de", key, params ?? {});

const POINTS = [
  {
    id: "mailbox",
    name: "Bereitschaft",
    kind: "mail",
    language: "de",
    recipients: ["lager@mousewerk.test"],
    lastDelivery: null,
    rules: 0,
    policies: 1,
    version: 1,
    updatedAt: 0,
  },
  {
    id: "slack",
    name: "#lager-alerts",
    kind: "slack",
    language: "de",
    host: "hooks.slack.com",
    urlEnd: "9Qx2",
    lastDelivery: null,
    rules: 0,
    policies: 2,
    version: 1,
    updatedAt: 0,
  },
];

const RULE = {
  id: "r1",
  name: "Lager-API Latenz p95",
  description: "",
  runbookUrl: null,
  datasourceId: PG_ID,
  query: { query: { sql: "SELECT 1" }, steps: [], variables: {} },
  queryHidden: false,
  rangeSecs: 600,
  reduce: { shape: "frame", function: "max" },
  condition: { op: "gt", value: 1.5 },
  intervalSecs: 60,
  forSecs: 0,
  noDataState: "no_data",
  errorState: "error",
  labels: { team: "lager" },
  reminderSecs: 14_400,
  paused: false,
  contactPointIds: [],
  routing: "policies",
  routes: [],
  dashboardId: null,
  panelId: null,
  version: 3,
  createdBy: "u1",
  createdAt: 0,
  updatedBy: "u1",
  updatedByName: "Ada Lovelace",
  updatedAt: 0,
  lastEvaluatedAt: null,
  lastDurationMs: null,
  lastError: null,
  skippedEvaluations: 0,
  state: "ok",
  instanceCounts: { ok: 1 },
};

function policies() {
  return [
    fakeRoot({ contactPointIds: ["mailbox"] }),
    fakePolicy("p-lager", "org-root", 0, {
      name: "Lager",
      matchers: [{ label: "team", op: "=", value: "lager" }],
      contactPointIds: ["slack"],
      groupWaitSecs: 120,
      activeGroups: 1,
    }),
    fakePolicy("p-vertrieb", "org-root", 1, {
      name: "Vertrieb",
      matchers: [{ label: "team", op: "=", value: "vertrieb" }],
      escalations: [{ level: 1, waitSecs: 1800, contactPointIds: ["slack"] }],
      activeGroups: 3,
    }),
  ];
}

function open(
  path: string,
  role: string,
  setup?: (server: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "MouseWerk", role }] },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ROUTING };
  server.areas.alerting.contactPoints = POINTS.map((point) => ({ ...point }));
  server.areas.alerting.policies = policies();
  server.areas.alerting.rules = [{ ...RULE }];
  setup?.(server);
  return { server, ...renderApp(path) };
}

afterEach(() => window.localStorage.clear());

describe("the policy tree's second line (board Redesign089, frame 16)", () => {
  it("says the times as a sentence where they differ, else whose times it takes", () => {
    const root = buildTree(policies() as unknown as Policy[]);
    const at = (id: string) => {
      const node = findNode(root, id);
      if (node === undefined) throw new Error(id);
      return node;
    };
    const points = POINTS as never;
    expect(timingSentence(de, at("org-root"), points)).toBe(
      "Gebündelt nach Regel · erste Nachricht nach 30\u00a0s, weitere alle 5\u00a0min, Wiederholung alle 4\u00a0h",
    );
    expect(timingSentence(de, at("p-lager"), points)).toBe(
      "Erste Nachricht nach 2\u00a0min · 1 aktive Gruppe",
    );
    expect(timingSentence(de, at("p-vertrieb"), points)).toBe(
      "Zeiten wie „Standard“ · 3 aktive Gruppen · eskaliert nach 30\u00a0min an #lager-alerts",
    );
  });
});

describe("a policy deeper than the tree indents (board Redesign089, frames 16 and 18)", () => {
  it("shows its way down as a line from the fifth level on", () => {
    const deep = [
      fakeRoot({}),
      fakePolicy("p1", "org-root", 0, { name: "Lager" }),
      fakePolicy("p2", "p1", 0, { name: "Nord" }),
      fakePolicy("p3", "p2", 0, { name: "Halle 2" }),
      fakePolicy("p4", "p3", 0, { name: "Kühlung" }),
      fakePolicy("p5", "p4", 0, { name: "Nachts" }),
      fakePolicy("p6", "p5", 0, { name: "Wochenende" }),
    ];
    const root = buildTree(deep as unknown as Policy[]);
    const at = (id: string) => {
      const node = findNode(root, id);
      if (node === undefined) throw new Error(id);
      return node;
    };
    expect(pathLine(at("org-root"))).toBeNull();
    expect(pathLine(at("p4"))).toBeNull();
    expect(pathLine(at("p5"))).toBe("Standard › … › Kühlung › Nachts");
    expect(pathLine(at("p6"))).toBe("Standard › … › Nachts › Wochenende");
  });

  it("keeps the fourth level's indent below it, with the line in the row", async () => {
    open("/alerting/policies", "admin", (s) => {
      s.areas.alerting.policies = [
        fakeRoot({}),
        fakePolicy("p1", "org-root", 0, { name: "Lager" }),
        fakePolicy("p2", "p1", 0, { name: "Nord" }),
        fakePolicy("p3", "p2", 0, { name: "Halle 2" }),
        fakePolicy("p4", "p3", 0, { name: "Kühlung" }),
        fakePolicy("p5", "p4", 0, { name: "Nachts" }),
      ];
    });
    const tree = await screen.findByRole("tree");
    const rows = await within(tree).findAllByRole("treeitem");
    expect(rows.map((row) => row.getAttribute("data-depth"))).toEqual([
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    const nachts = within(tree).getByRole("treeitem", { name: "Nachts" });
    expect(within(nachts).getByText("Standard › … › Kühlung › Nachts")).toBeTruthy();
    expect(
      within(within(tree).getByRole("treeitem", { name: "Kühlung" })).queryByText(/›/),
    ).toBeNull();
  });
});

describe("the policies with the alerting switch (board Redesign089, frame 16)", () => {
  it("shows the tree with what each policy matches and whom it notifies", async () => {
    open("/alerting/policies", "admin");
    const tree = await screen.findByRole("tree", { name: t("alerting.policies.treeLabel") });
    const rows = await within(tree).findAllByRole("treeitem");
    expect(rows.map((row) => row.getAttribute("aria-level"))).toEqual(["1", "2", "2"]);
    const [standard, lager, vertrieb] = rows as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(standard).getByText(t("alerting.policyTree.rootMatches"))).toBeTruthy();
    expect(within(lager).getByText("team = lager")).toBeTruthy();
    expect(within(lager).getByText("#lager-alerts")).toBeTruthy();
    // Named by the name on screen; what it matches and whom it notifies is read after it.
    const named = document.getElementById(lager.getAttribute("aria-labelledby") ?? "");
    expect(named?.textContent).toBe("Lager");
    const read = (lager.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent)
      .join(" ");
    expect(read).toContain(`${t("alerting.policyTree.matches")}: team = lager`);
    const notifies = read.split(`${t("alerting.policyTree.notifies")}: `)[1];
    expect(notifies).toContain("#lager-alerts");
    // Vertrieb sets no contact point: it takes the root's, and says so.
    expect(within(vertrieb).getByText("Bereitschaft")).toBeTruthy();
    expect(within(vertrieb).getByText(t("alerting.policies.inherited"))).toBeTruthy();
    expect(within(vertrieb).getByText(/^Timing as in “Standard”/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /New policy/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Actions for “Lager”" })).toBeTruthy();
  });

  it("checks a route beside the tree, tints its policies and marks where it ends", async () => {
    const { user } = open("/alerting/policies", "admin");
    const tree = await screen.findByRole("tree");
    await within(tree).findAllByRole("treeitem");
    const check = screen.getByRole("region", { name: t("alerting.policyTree.check") });
    await user.type(
      within(check).getByLabelText(t("alerting.policies.check.labels")),
      "team=lager",
    );
    expect(
      await within(check).findByText(t("alerting.policyTree.endsHere"), { exact: false }),
    ).toBeTruthy();
    const steps = within(check).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      `Standard: ${t("alerting.policyTree.stepRootOn")}`,
      "Lager: matches team = lager.",
      "The route ends here. Notified: #lager-alerts.",
    ]);
    const lager = within(tree).getByRole("treeitem", { name: "Lager" });
    expect(lager.getAttribute("data-way")).toBe("end");
    const end = within(lager)
      .getByText(t("alerting.policyTree.end"))
      .closest(".tag") as HTMLElement;
    expect((lager.getAttribute("aria-describedby") ?? "").split(" ")).toContain(end.id);
    expect(end.id).not.toBe("");
    expect(within(tree).getByRole("treeitem", { name: "Standard" }).getAttribute("data-way")).toBe(
      "on",
    );
    expect(
      within(tree).getByRole("treeitem", { name: "Vertrieb" }).getAttribute("data-way"),
    ).toBeNull();
  });

  it("fills the check with the rule from the address", async () => {
    const { server } = open("/alerting/policies?check=r1", "admin");
    const check = await screen.findByRole("region", { name: t("alerting.policyTree.check") });
    await waitFor(() =>
      expect(
        (within(check).getByLabelText(t("alerting.policyTree.ruleOrLabels")) as HTMLSelectElement)
          .value,
      ).toBe("r1"),
    );
    await waitFor(() =>
      expect(server.areas.alerting.policyRequests).toContainEqual(
        expect.objectContaining({ body: { ruleId: "r1" } }),
      ),
    );
    expect(await within(check).findByText(/The route ends here\./)).toBeTruthy();
    // One instance: no word about which one is shown.
    expect(within(check).queryByText(/^First of/)).toBeNull();
  });

  it("says that it shows the first of several instances", async () => {
    open("/alerting/policies?check=r1", "admin", (s) => {
      s.areas.alerting.ruleInstanceLabels = {
        r1: [
          { alertname: "Lager-API Latenz p95", team: "lager", region: "nord" },
          { alertname: "Lager-API Latenz p95", team: "lager", region: "ost" },
          { alertname: "Lager-API Latenz p95", team: "lager", region: "west" },
        ],
      };
    });
    const check = await screen.findByRole("region", { name: t("alerting.policyTree.check") });
    expect(
      await within(check).findByText(t("alerting.policyTree.firstOf", { count: 3 })),
    ).toBeTruthy();
    expect(within(check).getByText("region=nord")).toBeTruthy();
    expect(de("alerting.policyTree.firstOf", { count: 3 })).toBe("Erste von 3 Alert-Instanzen.");
  });

  it("shows editors the tree to read, without the new policy and the row menus", async () => {
    open("/alerting/policies", "editor");
    const tree = await screen.findByRole("tree");
    await within(tree).findAllByRole("treeitem");
    expect(screen.getByText(/^View only\./)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /New policy/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    expect(screen.getByRole("region", { name: t("alerting.policyTree.check") })).toBeTruthy();
  });

  it("saves a policy through the bar and asks before leaving with changes", async () => {
    const { server, user } = open("/alerting/policies/p-vertrieb", "admin");
    const name = await screen.findByDisplayValue("Vertrieb");
    expect(screen.queryByRole("region", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("link", { name: t("alerting.editor.cancel") })).toBeNull();
    await user.type(name, " Nord");
    const bar = await screen.findByRole("region", { name: "Save" });
    expect(within(bar).getByText("1 unsaved change: Name.")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Policies" }));
    const ask = await screen.findByRole("dialog", { name: t("dashboards.leave.title") });
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    await user.click(within(bar).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.alerting.policyRequests.at(-1)).toMatchObject({
        method: "PUT",
        body: { name: "Vertrieb Nord", version: 1 },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Save" })).toBeNull());
  });
});
