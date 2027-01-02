import type { Locator, Page } from "@playwright/test";
import { WIDTHS, type Width } from "./variants";

/**
 * The kit gallery in the visual comparison (board KitCss087, frames 9 and 13): one page with every
 * component of the UI kit in every state (ui/src/kitGallery), taken per group of components in
 * light and dark at 360, 1280 and 1280@2x, and once more at 1280 in each of the four themes
 * beyond Light and Dark (Papier, Kalzit, Graphit, Nacht). The page exists only in a build with
 * KALZIT_KIT_GALLERY=1 (scripts/kit-gallery.mjs), which the e2e and visual builds set.
 */

/** The page, below the server's root: its own small build next to the app's. */
export const GALLERY_PATH = "/__kit/index.html";

/** The widths of the gallery (the Playwright projects `kit <width>`, visual.config.ts). */
export const KIT_WIDTHS: readonly Width[] = WIDTHS.filter((width) =>
  ["360", "1280", "1280@2x"].includes(width.name),
);

/** The project of a width. */
export const kitProject = (width: Width): string => `kit ${width.name}`;

/** The group of the page that each picture is of: the id of its section. */
export const GROUPS = [
  "buttons",
  "icon-buttons",
  "fields",
  "composer",
  "choices",
  "menus",
  "navigation",
  "overlays",
  "feedback",
  "steps",
  "data",
  "prose",
  "misc",
  "results",
  "parts",
  "reading",
  "layout",
  "entries",
  "colors",
  "files",
  "pickers",
  "forms",
  "cut",
  "settings",
  "values",
  "legends",
  "choice-cards",
  "rows",
  "inputs",
  "combobox",
  "tag-inputs",
  "triggers",
  "toggles",
  "toolbar",
  "editor-frame",
  "calendar",
  "wide-lists",
  "focus-point",
  "notice-strip",
  "popovers",
  "pictures",
  "start",
] as const;
export type Group = (typeof GROUPS)[number];

export const sectionOf = (page: Page, group: Group): Locator => page.locator(`#kit-${group}`);

/** The themes beyond Light and Dark, taken once, at 1280: the variant and the side it belongs to. */
export const EXTRA_THEMES = [
  { name: "paper", scheme: "light" },
  { name: "calcite", scheme: "light" },
  { name: "graphite", scheme: "dark" },
  { name: "night", scheme: "dark" },
] as const;

/** Scrolls a part of the page to the top of the window, a whole pixel. */
async function partToTop(part: Locator): Promise<void> {
  await part.evaluate((box) => {
    window.scrollTo(0, Math.round(box.getBoundingClientRect().top + window.scrollY));
  });
}

/** Brings a group to the top of the window, as the pictures of open parts show it. */
export async function toTop(page: Page, group: Group): Promise<void> {
  await partToTop(sectionOf(page, group));
}

/** Brings a group to the lower edge of the window, for what opens upwards there. */
async function toEnd(page: Page, group: Group): Promise<void> {
  await sectionOf(page, group).evaluate((section) => {
    // As far from the edge as the page's own end leaves it.
    const gap = Number.parseFloat(getComputedStyle(section.parentElement as Element).paddingLeft);
    const end = Math.ceil(section.getBoundingClientRect().bottom + window.scrollY);
    window.scrollTo(0, end + gap - window.innerHeight);
  });
}

/**
 * Leaves one group on the page, with a window's height of room above and below it, so it reaches
 * the top and the lower edge. Its place on the page and in the window is then the same whatever
 * the other groups hold: the browser draws the corners and the dotted lines of a part a shade
 * lighter or darker by where on the page it is, even a whole pixel away. Called before the steps,
 * since hiding what stands above moves the group.
 */
export async function onlyGroup(page: Page, group: Group): Promise<void> {
  await page.locator(".kit-gallery").evaluate((gallery, id) => {
    (gallery as HTMLElement).style.paddingBlock = "100vh";
    for (const part of gallery.children) {
      (part as HTMLElement).style.display = part.id === id ? "" : "none";
    }
  }, `kit-${group}`);
}

/** Keyboard focus on an element, so `:focus-visible` shows (a script's focus alone may not). */
async function focusByKey(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
}

/**
 * A state taken after the page is at rest: the group it is in, the picture's name, and the steps
 * that bring the page to it. Hover, keyboard focus and what opens on a click, which the page at
 * rest cannot show; each is a picture of the window with the group at its top (or its end) and
 * nothing of the other groups.
 */
export interface Step {
  group: Group;
  name: string;
  run: (page: Page) => Promise<void>;
}

const inGroup = (page: Page, group: Group) => sectionOf(page, group);

export const STEPS: readonly Step[] = [
  {
    group: "buttons",
    name: "hover",
    run: async (page) => {
      await toTop(page, "buttons");
      await inGroup(page, "buttons")
        .getByRole("button", { name: "Primary", exact: true })
        .first()
        .hover();
    },
  },
  {
    group: "buttons",
    name: "focus",
    run: async (page) => {
      await toTop(page, "buttons");
      await focusByKey(
        page,
        inGroup(page, "buttons").getByRole("button", { name: "Secondary", exact: true }).first(),
      );
    },
  },
  {
    group: "icon-buttons",
    name: "blocked, tooltip",
    run: async (page) => {
      await toTop(page, "icon-buttons");
      await focusByKey(
        page,
        inGroup(page, "icon-buttons").getByRole("button", { name: "Send, blocked", exact: true }),
      );
      await page.locator(".tip").waitFor();
    },
  },
  {
    group: "fields",
    name: "focus",
    run: async (page) => {
      await toTop(page, "fields");
      await focusByKey(page, inGroup(page, "fields").getByLabel("Name", { exact: true }));
    },
  },
  {
    group: "composer",
    name: "focus",
    run: async (page) => {
      await toTop(page, "composer");
      await focusByKey(
        page,
        inGroup(page, "composer").getByRole("textbox", { name: "Question, empty", exact: true }),
      );
    },
  },
  {
    group: "choices",
    name: "select open",
    run: async (page) => {
      await toTop(page, "choices");
      await inGroup(page, "choices").getByRole("combobox", { name: "Kind", exact: true }).click();
      await page.getByRole("listbox", { name: "Kind", exact: true }).waitFor();
    },
  },
  {
    group: "choices",
    name: "focus",
    run: async (page) => {
      await toTop(page, "choices");
      await focusByKey(
        page,
        inGroup(page, "choices").getByRole("checkbox", { name: "On", exact: true }),
      );
    },
  },
  {
    group: "menus",
    name: "toolbar menu open",
    run: async (page) => {
      await toTop(page, "menus");
      await inGroup(page, "menus").getByRole("button", { name: "Actions", exact: true }).click();
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "menus",
    name: "context menu open",
    run: async (page) => {
      await toTop(page, "menus");
      await inGroup(page, "menus").locator("#kit-context-row").click({ button: "right" });
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "navigation",
    name: "focus",
    run: async (page) => {
      await toTop(page, "navigation");
      await focusByKey(page, inGroup(page, "navigation").getByRole("tab", { name: "Query" }));
    },
  },
  {
    group: "overlays",
    name: "popover open",
    run: async (page) => {
      await toTop(page, "overlays");
      await inGroup(page, "overlays").getByRole("button", { name: "Open popover" }).click();
      await page.getByRole("heading", { name: "Popover", exact: true }).waitFor();
    },
  },
  {
    group: "overlays",
    name: "drawer open",
    run: async (page) => {
      await toTop(page, "overlays");
      await inGroup(page, "overlays").getByRole("button", { name: "Open drawer" }).click();
      await page.getByRole("dialog", { name: "Drawer" }).waitFor();
    },
  },
  {
    group: "overlays",
    name: "dialog open",
    run: async (page) => {
      await toTop(page, "overlays");
      await inGroup(page, "overlays").getByRole("button", { name: "Open dialog" }).click();
      await page.getByRole("dialog", { name: "Dialog" }).waitFor();
    },
  },
  {
    group: "overlays",
    name: "confirmation open",
    run: async (page) => {
      await toTop(page, "overlays");
      await inGroup(page, "overlays").getByRole("button", { name: "Open confirmation" }).click();
      await page.getByRole("dialog", { name: "Delete the dashboard?" }).waitFor();
    },
  },
  {
    group: "reading",
    name: "drawer with a pin",
    run: async (page) => {
      await toTop(page, "reading");
      await inGroup(page, "reading").getByRole("button", { name: "Show past chats" }).click();
      await page.getByRole("dialog", { name: "Past chats" }).waitFor();
    },
  },
  {
    group: "reading",
    name: "sources open",
    run: async (page) => {
      await toTop(page, "reading");
      await inGroup(page, "reading")
        .getByRole("button", { name: /^Sources: / })
        .click();
      await page.getByRole("menu", { name: "Sources" }).waitFor();
    },
  },
  {
    group: "overlays",
    name: "tooltip",
    run: async (page) => {
      await toTop(page, "overlays");
      await focusByKey(
        page,
        inGroup(page, "overlays").getByRole("button", { name: "Help for this page" }),
      );
      await page.locator(".tip").waitFor();
    },
  },
  {
    group: "feedback",
    name: "toast",
    run: async (page) => {
      await toTop(page, "feedback");
      await inGroup(page, "feedback").getByRole("button", { name: "Show a toast" }).click();
      const toast = page.getByText("Dashboard saved");
      await toast.waitFor();
      // A toast under the pointer stays; one left alone would leave on its own after a while.
      await toast.hover();
    },
  },
  {
    group: "steps",
    name: "focus",
    run: async (page) => {
      await toTop(page, "steps");
      await focusByKey(
        page,
        inGroup(page, "steps").getByRole("button", { name: /^How that was done/ }),
      );
    },
  },
  {
    group: "data",
    name: "sorted",
    run: async (page) => {
      await toTop(page, "data");
      const header = inGroup(page, "data").getByRole("columnheader", { name: "Name" }).first();
      await header.getByRole("button").click();
      await header.getByRole("button").click();
    },
  },
  {
    group: "data",
    name: "row hover",
    run: async (page) => {
      await toTop(page, "data");
      await inGroup(page, "data").getByText("Interactive row").hover();
    },
  },
  {
    group: "prose",
    name: "whole query open",
    run: async (page) => {
      await toTop(page, "prose");
      await inGroup(page, "prose").getByRole("button", { name: "Show the whole query" }).click();
    },
  },
  {
    group: "colors",
    name: "focus",
    run: async (page) => {
      await toTop(page, "colors");
      await focusByKey(page, inGroup(page, "colors").getByRole("radio", { checked: true }).first());
    },
  },
  {
    group: "files",
    name: "focus",
    run: async (page) => {
      await toTop(page, "files");
      await focusByKey(page, inGroup(page, "files").locator('input[type="file"]').first());
    },
  },
  {
    group: "files",
    name: "file over",
    run: async (page) => {
      await toTop(page, "files");
      await inGroup(page, "files").locator(".file-drop__box").first().dispatchEvent("dragover");
    },
  },
  {
    group: "pickers",
    name: "multi select open",
    run: async (page) => {
      await toTop(page, "pickers");
      await inGroup(page, "pickers")
        .getByRole("button", { name: "Regions: North, East", exact: true })
        .click();
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "pickers",
    name: "multi select empty",
    run: async (page) => {
      await toTop(page, "pickers");
      await inGroup(page, "pickers")
        .getByRole("button", { name: "Hosts: No value", exact: true })
        .click();
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "pickers",
    name: "multi select search",
    run: async (page) => {
      await toTop(page, "pickers");
      await inGroup(page, "pickers")
        .getByRole("button", { name: "Servers: server-01", exact: true })
        .click();
      await page.getByRole("menu").first().waitFor();
      await page.locator("[data-select-popup]").getByRole("searchbox").fill("server-1");
    },
  },
  {
    group: "pickers",
    name: "multi select no match",
    run: async (page) => {
      await toTop(page, "pickers");
      await inGroup(page, "pickers")
        .getByRole("button", { name: "Servers: server-01", exact: true })
        .click();
      await page.getByRole("menu").first().waitFor();
      await page.locator("[data-select-popup]").getByRole("searchbox").fill("db");
    },
  },
  {
    group: "inputs",
    name: "button focus",
    run: async (page) => {
      await toTop(page, "inputs");
      await focusByKey(
        page,
        inGroup(page, "inputs").getByRole("button", { name: "Show password" }).first(),
      );
    },
  },
  {
    group: "inputs",
    name: "muted link hover",
    run: async (page) => {
      await toTop(page, "inputs");
      await inGroup(page, "inputs").getByRole("button", { name: "Use a recovery code" }).hover();
    },
  },
  {
    group: "inputs",
    name: "skip link open",
    run: async (page) => {
      await toTop(page, "inputs");
      await focusByKey(page, page.getByRole("button", { name: "Skip to the target" }));
    },
  },
  {
    group: "toggles",
    name: "pressed, hover",
    run: async (page) => {
      await toTop(page, "toggles");
      await inGroup(page, "toggles").getByRole("button", { name: "Live, on", exact: true }).hover();
    },
  },
  {
    group: "toggles",
    name: "pressed, focus",
    run: async (page) => {
      await toTop(page, "toggles");
      await focusByKey(
        page,
        inGroup(page, "toggles").getByRole("button", { name: "Live, on", exact: true }),
      );
    },
  },
  {
    group: "combobox",
    name: "arrow keys",
    run: async (page) => {
      await toTop(page, "combobox");
      // The first one: the body of a command palette further down has the same name.
      const field = inGroup(page, "combobox")
        .getByRole("combobox", { name: "Find a region" })
        .first();
      await focusByKey(page, field);
      await field.press("ArrowDown");
      await field.press("ArrowDown");
    },
  },
  {
    group: "combobox",
    name: "popup open",
    run: async (page) => {
      const field = inGroup(page, "combobox").getByRole("combobox", { name: "Search the regions" });
      // Its own case at the top: the group is higher than the window.
      await partToTop(
        inGroup(page, "combobox").locator(".kit-gallery__case", {
          has: page.getByRole("combobox", { name: "Search the regions" }),
        }),
      );
      await field.fill("t");
      await page.getByRole("listbox", { name: "Found regions" }).first().waitFor();
    },
  },
  {
    group: "tag-inputs",
    name: "input focus",
    run: async (page) => {
      await toTop(page, "tag-inputs");
      await focusByKey(page, inGroup(page, "tag-inputs").getByLabel("Hidden fields").last());
    },
  },
  {
    group: "tag-inputs",
    name: "filter popup open",
    run: async (page) => {
      await toTop(page, "tag-inputs");
      await inGroup(page, "tag-inputs").getByRole("button", { name: "eu", exact: true }).click();
      await page.getByRole("dialog", { name: "Change the filter" }).waitFor();
    },
  },
  {
    group: "toolbar",
    name: "more open",
    run: async (page) => {
      await toTop(page, "toolbar");
      await inGroup(page, "toolbar")
        .getByRole("group", { name: "Query, step 2", exact: true })
        .getByRole("button", { name: "More", exact: true })
        .click();
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "toolbar",
    name: "split menu open",
    run: async (page) => {
      await toTop(page, "toolbar");
      await inGroup(page, "toolbar")
        .getByRole("button", { name: "More ways to save", exact: true })
        .first()
        .click();
      await page.getByRole("menu").first().waitFor();
    },
  },
  {
    group: "toolbar",
    name: "split focus",
    run: async (page) => {
      await toTop(page, "toolbar");
      await focusByKey(
        page,
        inGroup(page, "toolbar").getByRole("button", { name: "Save", exact: true }).first(),
      );
    },
  },
  {
    group: "editor-frame",
    name: "text focus",
    run: async (page) => {
      await toTop(page, "editor-frame");
      await focusByKey(
        page,
        inGroup(page, "editor-frame").getByRole("textbox", { name: "Text and foot", exact: true }),
      );
    },
  },
  {
    group: "editor-frame",
    name: "help open",
    run: async (page) => {
      await toTop(page, "editor-frame");
      await inGroup(page, "editor-frame")
        .getByRole("button", { name: "Editor help", exact: true })
        .click();
    },
  },
  {
    group: "popovers",
    name: "large open",
    run: async (page) => {
      await toEnd(page, "popovers");
      await inGroup(page, "popovers")
        .getByRole("button", { name: "Open the large popover" })
        .click();
      await page.getByRole("dialog", { name: "Large popover" }).waitFor();
    },
  },
  {
    group: "popovers",
    name: "opened by hover",
    run: async (page) => {
      await toEnd(page, "popovers");
      await inGroup(page, "popovers")
        .getByRole("button", { name: "Rest the pointer here" })
        .hover();
      await page.getByRole("dialog", { name: "Opened by the pointer" }).waitFor();
    },
  },
  {
    group: "start",
    name: "block menu open",
    run: async (page) => {
      await toTop(page, "start");
      // By key: with a mouse the button shows only once its block is hovered or has the focus.
      await inGroup(page, "start")
        .getByRole("button", { name: "Menu of “Needs attention”" })
        .press("Enter");
      await page.getByRole("menu").first().waitFor();
    },
  },
];

/** A picture's name: the group at rest, or a state of it. */
export const restName = (group: Group): string => `kit ${group}`;
export const stepName = (step: Step): string => `kit ${step.group} ${step.name}`;

/** Every picture name of the gallery at a width, with the themes it is taken in. */
export function kitPictures(width: Width): { name: string; themes: readonly string[] }[] {
  const wide = width.name === "1280";
  return [
    ...GROUPS.map((group) => ({
      name: restName(group),
      themes: ["light", "dark", ...(wide ? EXTRA_THEMES.map((theme) => theme.name) : [])],
    })),
    ...STEPS.map((step) => ({ name: stepName(step), themes: ["light", "dark"] })),
  ];
}
