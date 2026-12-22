import type { Page } from "@playwright/test";
import { Api, unique } from "./api";
import { openAiProviders, openSignInProviders, openSourceDetails } from "./filled-lists";
import { GLITCH_WIDTHS, WRAP_MIN_WIDTH } from "./glitch-rules";
import { readGuardSeed } from "./guard-server";
import { type Language, t } from "./i18n";
import { BINARY as PLUGIN_BINARY, publisherKey, testPluginPackage } from "./plugin";
import { readRouteSeed } from "./routeSeed";
import { expect, signInOwner, type World } from "./test";
import { openTopNodes, startEditing } from "./ui";

/**
 * The opened states the glitch rules check beyond the pages of the sweep (glitch-rules.spec.ts):
 * the ones a person opens and the generic trigger walk does not reach, the ones where the owner
 * found a glitch by eye (the Add pane's search, the graph canvas' "Most important nodes" and its
 * pane), and the graph canvas with its tools. Every page of the sweep also gets its menus,
 * pickers and popovers opened one by one (`TRIGGERS` in the spec).
 */
export interface GlitchState {
  name: string;
  /** In the fast gate (@smoke) besides the full suite. */
  smoke?: boolean;
  /** Needs the test plugin (KALZIT_E2E_PLUGIN_BINARY): the graph comes from it. */
  plugin?: boolean;
  /**
   * The widths the state has. It must open at each of them: one where it does not fails the test
   * with the reason, so a state never counts as checked where nobody saw it.
   */
  widths: readonly number[];
  /** Opens the state on a signed-in page (the guard owner, in this language). */
  open: (page: Page, world: World, language: Language) => Promise<void>;
}

const STEP_MS = 30_000;
const GRAPH_TITLE = "Network";
/** The lists' own layout on a phone is the phone rules' matter, on the pages of the sweep. */
const DESKTOP_WIDTHS = GLITCH_WIDTHS.filter((width) => width >= WRAP_MIN_WIDTH);

/**
 * A dashboard with one graph panel whose graph comes from the test plugin (no database), made by
 * the guard seed (guard.setup.ts) once for the run: the plugin, its trusted key and its source
 * are server-wide, and the plugin pages the guard specs measure show them.
 */
export async function graphDashboard(title: string = GRAPH_TITLE): Promise<string> {
  const id = "dev.e2etest.glitchgraph";
  const owner = await Api.owner();
  try {
    const key = publisherKey();
    const trusted = await owner.context.post("/api/admin/plugin-keys", {
      data: { name: unique("Glitch rules publisher"), publicKey: key.publicKey },
    });
    expect(trusted.ok(), await trusted.text()).toBe(true);
    const host = (await (await owner.context.get("/api/admin/plugin-host")).json()) as {
      landlockAvailable?: boolean;
    };
    // As in graph.spec.ts, plugins.spec.ts and context-menus.spec.ts: the trusted key and the
    // host switch stay for the run (the plugin's process starts with the first query, later),
    // on a server that exists only for this run.
    if (process.platform === "linux" && host.landlockAvailable === false) {
      await owner.context.patch("/api/admin/plugin-host", { data: { allowWithoutLandlock: true } });
    }
    const installed = await owner.context.post("/api/admin/plugins", {
      headers: { "Content-Type": "application/zip" },
      data: testPluginPackage({ id, name: "E2E glitch graph" }, key),
    });
    expect(installed.ok(), await installed.text()).toBe(true);
    for (const [step, data] of [
      ["approve", { version: "1.0.0" }],
      ["enable", undefined],
    ] as const) {
      const answer = await owner.context.post(
        `/api/admin/plugins/${id}/${step}`,
        data === undefined ? {} : { data },
      );
      expect(answer.ok(), await answer.text()).toBe(true);
    }
    const sourceId = await owner.createSource(unique("Graph (plugin, glitch rules)"), id, {
      host: "graph.example.test",
    });
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Glitch rules graph"),
      timeRange: { from: "now-6h", to: "now" },
      panels: [
        {
          id: "g",
          type: "network",
          title,
          grid: { x: 0, y: 0, w: 24, h: 24 },
          targets: [{ refId: "A", datasourceId: sourceId, query: { do: "graph" } }],
        },
      ],
    });
  } finally {
    await owner.dispose();
  }
}

/** Opens the guard seed's graph dashboard and waits for the drawing. */
async function openGraph(page: Page, language: Language): Promise<void> {
  const id = readGuardSeed().graphDashboardId;
  if (id === null) {
    throw new Error("the guard seed made no graph dashboard: the test plugin was not built");
  }
  await page.goto(`/dashboards/${id}`, { timeout: STEP_MS });
  const panel = page.getByRole("article", { name: GRAPH_TITLE, exact: true });
  const drawing = panel.getByRole("application", { name: GRAPH_TITLE, exact: true });
  const noWebgl = panel.getByText(t("graph.notice.noWebgl", {}, language), { exact: true });
  // The plugin's process starts with the first query.
  await expect(drawing.or(noWebgl)).toBeVisible({ timeout: STEP_MS });
  if (await noWebgl.isVisible()) {
    throw new Error("this browser cannot draw graphs: the graph states need WebGL");
  }
}

export const GLITCH_STATES: readonly GlitchState[] = [
  {
    name: "dashboard add pane",
    widths: GLITCH_WIDTHS,
    smoke: true,
    open: async (page, world, language) => {
      await page.goto(`/dashboards/${world.dashboardId}`);
      await expect(page.getByRole("heading", { name: world.dashboardTitle })).toBeVisible();
      // Opened again at the next width, the dashboard may still be in edit mode.
      const save = page.getByRole("button", { name: t("dashboards.save", {}, language) });
      if (!(await save.isVisible())) {
        await startEditing(page, language);
      }
      const addName = t("toolbar.add", {}, language);
      const add = page.getByRole("button", { name: addName, exact: true }).first();
      if (await add.isVisible()) {
        await add.click({ timeout: 10_000 });
        await expect(page.getByRole("dialog", { name: addName })).toBeVisible();
        return;
      }
      // On a phone Add is a group of the toolbar's overflow menu (DashboardToolbar, decision D7
      // of the phone audit): the menu open on it is the phone's Add pane.
      await page
        .getByRole("button", { name: t("toolbar.more", {}, language), exact: true })
        .first()
        .click({ timeout: 10_000 });
      await expect(
        page.getByRole("menuitem", { name: t("dashboards.addPanel", {}, language), exact: true }),
      ).toBeVisible();
    },
  },
  {
    name: "graph canvas",
    widths: GLITCH_WIDTHS,
    plugin: true,
    open: async (page, _world, language) => {
      await openGraph(page, language);
    },
  },
  {
    name: "graph most important nodes",
    widths: GLITCH_WIDTHS,
    smoke: true,
    plugin: true,
    open: async (page, _world, language) => {
      await openGraph(page, language);
      const panel = page.getByRole("article", { name: GRAPH_TITLE, exact: true });
      // In the toolbar row (board Graph082, frame 8), never floating over the drawing.
      await openTopNodes(panel, language);
      await expect(
        panel.getByRole("region", { name: t("graphCanvas.quick.top", {}, language), exact: true }),
      ).toBeVisible({ timeout: STEP_MS });
    },
  },
  {
    name: "command palette",
    widths: GLITCH_WIDTHS,
    open: async (page) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog").first()).toBeVisible();
    },
  },
  // Lists that are empty on a fresh server, with rows (support/filled-lists.ts).
  { name: "sign-in providers", widths: DESKTOP_WIDTHS, open: openSignInProviders },
  { name: "AI providers", widths: DESKTOP_WIDTHS, open: openAiProviders },
  { name: "data source details", widths: DESKTOP_WIDTHS, open: openSourceDetails },
];

/**
 * The states of the UI sweep: also what opens only from within a dialog, which the walk over a
 * page's menus does not reach. The gate's list and its known entries stay as they are.
 */
export const SWEEP_STATES: readonly GlitchState[] = [
  ...GLITCH_STATES,
  {
    name: "token dialog calendar",
    widths: GLITCH_WIDTHS,
    open: async (page, _world, language) => {
      const name = readRouteSeed().extras.serviceAccount ?? "";
      const text = (key: string) => t(key, {}, language);
      await page.goto("/admin/org/service-accounts", { timeout: STEP_MS });
      await page.getByRole("button", { name, exact: true }).click();
      const detail = page.getByRole("region", { name, exact: true });
      await detail.getByRole("button", { name: text("admin.serviceAccounts.createToken") }).click();
      const dialog = page.getByRole("dialog", {
        name: t("admin.serviceAccounts.tokenFor", { name }, language),
      });
      // On a phone the choices that do not fit are one select.
      const choice = text("admin.serviceAccounts.pickDate");
      const radio = dialog.getByRole("radio", { name: choice });
      const select = dialog.getByRole("combobox", {
        name: text("admin.serviceAccounts.expiresAfter"),
      });
      await expect(radio.or(select).filter({ visible: true }).first()).toBeVisible();
      if (await radio.isVisible()) {
        await radio.click();
      } else {
        await select.click();
        await page.getByRole("option", { name: choice }).click();
      }
      await dialog
        .getByRole("button", { name: text("serverAdmin.serviceAccounts.pickExpiry") })
        .click();
      await expect(dialog.locator(".calendar")).toBeVisible();
    },
  },
];

export { PLUGIN_BINARY, signInOwner };
