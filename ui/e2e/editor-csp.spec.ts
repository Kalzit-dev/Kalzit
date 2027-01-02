import { join } from "node:path";
import { Api, fixturesDir, SQL, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption } from "./support/select";
import { expect, signInOwner, test } from "./support/test";
import { fillQuery, preferExploreSource } from "./support/ui";

/**
 * CodeMirror's styles would go into a `<style>` element, which the server's CSP
 * (`style-src 'self'`) refuses; the UI has them put into a constructed style sheet instead
 * (editorStyles.ts), so no element is written and the browser reports nothing (UIP-36). This runs
 * in every engine, under the real header, and checks that the editor has its frame, layout and
 * theme.
 */
test("the query editor is styled under the server's Content-Security-Policy", async ({
  page,
  consoleGuard,
  browserName,
}) => {
  const owner = await Api.owner();
  const name = unique("CSP");
  const sourceId = await owner.createSqliteSource(name, join(fixturesDir(), "sales.db"));
  await owner.dispose();

  await signInOwner(page);
  // The policy of the document the editor runs in (loaded at the sign-in) and of Explore's own
  // address, which the server sends the same way.
  for (const path of ["/login", "/explore"]) {
    const csp = (await page.request.get(path)).headers()["content-security-policy"] ?? "";
    expect(csp, path).toContain("style-src 'self'");
    expect(csp, path).not.toContain("unsafe-inline");
  }
  // Within the app: a full page load here would cancel the start page's requests still under
  // way, which WebKit reports as console errors ("... due to access control checks"). Explore
  // opens on this source, so it asks for no other source's schema.
  await preferExploreSource(page, sourceId);
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore(\?|$)/);

  await selectOption(page.getByLabel(t("explore.datasource")), { label: name });
  const editor = page.locator(".cm-editor");
  await expect(editor).toBeVisible();

  // Explore and its editor are lazy chunks: they fetch their scripts through the import, not
  // through modulepreload links added on the way, which WebKit reports as unused when its
  // timer after the load event runs before the import asked for them (vite.config.ts).
  const html = await (await page.request.get("/explore")).text();
  // The shell itself keeps its preloads, so the first load still fetches in parallel: every
  // chunk the entry script imports statically (named, default, namespace or bare import, or a
  // re-export) has its link in index.html.
  // The floor, so this cannot pass on a form it does not know: index.html starts exactly one
  // module, the entry; the entry names at least one chunk (its lazy routes); and every chunk it
  // names is either such a static import or a lazy `import(...)` (or an entry of the dependency
  // list of one). With no static import left, the entry is the whole shell, which needs no
  // preload.
  const modules = [...html.matchAll(/<script type="module" crossorigin src="([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  expect(modules).toHaveLength(1);
  const script = await (await page.request.get(modules[0] ?? "")).text();
  // A chunk named in any quotes: "./x.js", './x.js' or `./x.js`.
  const quoted = "[\"'`]\\./([^\"'`]+\\.js)[\"'`]";
  const staticForms = new RegExp(
    `\\b(?:import|export)\\s*(?:[\\w$]+\\s*,?\\s*)?(?:\\*\\s*as\\s*[\\w$]+\\s*|\\*\\s*|\\{[^}]*\\}\\s*)?(?:from\\s*)?${quoted}`,
    "g",
  );
  const statics = [...script.matchAll(staticForms)].map((match) => ({
    file: match[1] ?? "",
    end: (match.index ?? 0) + match[0].length,
  }));
  const named = [...script.matchAll(new RegExp(quoted, "g"))];
  expect(named.length).toBeGreaterThan(0);
  const unplaced = named
    .filter((match) => {
      const at = match.index ?? 0;
      const before = script.slice(Math.max(0, at - 16), at);
      const lazy = /import\(\s*$/.test(before) || /[[,]\s*$/.test(before);
      return !lazy && !statics.some((one) => one.end === at + match[0].length);
    })
    .map((match) => match[0]);
  expect(unplaced).toEqual([]);
  for (const { file } of statics) {
    expect(html).toContain(`<link rel="modulepreload" crossorigin href="/assets/${file}">`);
  }
  const addedPreloads = await page.evaluate(
    (served) =>
      [...document.querySelectorAll('link[rel="modulepreload"]')]
        .map((link) => link.getAttribute("href") ?? "")
        .filter((href) => !served.includes(`"${href}"`)),
    html,
  );
  expect(addedPreloads).toEqual([]);

  const styles = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => root.getPropertyValue(name).trim();
    const probe = document.createElement("div");
    document.body.append(probe);
    const px = (value: string) => {
      probe.style.width = value;
      return getComputedStyle(probe).width;
    };
    const cm = document.querySelector(".cm-editor");
    const scroller = document.querySelector(".cm-scroller");
    const content = document.querySelector(".cm-content");
    const line = document.querySelector(".cm-line");
    const frame = cm?.closest(".editor-frame") ?? null;
    if (cm === null || scroller === null || content === null || line === null || frame === null) {
      throw new Error("the editor is incomplete");
    }
    const editorStyle = getComputedStyle(cm);
    const scrollerStyle = getComputedStyle(scroller);
    const frameStyle = getComputedStyle(frame);
    const result = {
      // CodeMirror's base theme.
      display: editorStyle.display,
      flexDirection: editorStyle.flexDirection,
      overflowX: scrollerStyle.overflowX,
      whiteSpace: getComputedStyle(content).whiteSpace,
      // Kalzit's theme, from the design tokens. The box is the frame's around it.
      borderWidth: frameStyle.borderTopWidth,
      expectedBorderWidth: px(token("--border-width")),
      radius: frameStyle.borderTopLeftRadius,
      expectedRadius: px(token("--radius-md")),
      linePadding: getComputedStyle(line).paddingLeft,
      expectedLinePadding: px(token("--space-3")),
      contentPadding: getComputedStyle(content).paddingTop,
      expectedContentPadding: px(token("--space-2")),
      font: scrollerStyle.fontFamily,
      expectedFont: token("--font-mono"),
      minHeight: scrollerStyle.minHeight,
      // Two lines and the room above and below them.
      expectedMinHeight: px(`calc(2 * ${scrollerStyle.lineHeight} + 2 * ${token("--space-2")})`),
    };
    probe.remove();
    return result;
  });

  expect(styles.display).toBe("flex");
  expect(styles.flexDirection).toBe("column");
  expect(styles.overflowX).toBe("auto");
  // "pre", or "break-spaces" with line wrapping; without the styles it would be "normal".
  expect(["pre", "break-spaces"]).toContain(styles.whiteSpace);
  expect(styles.borderWidth).toBe(styles.expectedBorderWidth);
  expect(styles.borderWidth).not.toBe("0px");
  expect(styles.radius).toBe(styles.expectedRadius);
  expect(styles.linePadding).toBe(styles.expectedLinePadding);
  expect(styles.linePadding).not.toBe("0px");
  expect(styles.contentPadding).toBe(styles.expectedContentPadding);
  // Engines differ in how they quote family names.
  const family = (value: string) => value.replace(/[\s"']/g, "");
  expect(family(styles.font)).toBe(family(styles.expectedFont));
  expect(Number.parseFloat(styles.minHeight)).toBeCloseTo(
    Number.parseFloat(styles.expectedMinHeight),
    0,
  );

  // CodeMirror's rules are in a constructed sheet, and no `<style>` element was written.
  const placed = await page.evaluate(() => ({
    elements: [...document.querySelectorAll("style")].filter((style) =>
      (style.textContent ?? "").includes(".cm-"),
    ).length,
    adopted: document.adoptedStyleSheets.some((sheet) =>
      [...sheet.cssRules].some((rule) => rule.cssText.includes(".cm-scroller")),
    ),
  }));
  expect(placed).toEqual({ elements: 0, adopted: true });

  // And it works: a query typed into it runs.
  await fillQuery(page, SQL.series);
  await page.getByRole("button", { name: t("explore.run") }).click();
  await expect(
    page.getByRole("region", { name: t("explore.result") }).locator(".ts__plot"),
  ).toBeVisible();

  // Typed over the highlighted query (select all, then type, as the panel editor and the
  // documents stages are filled): left to the browser, Chrome would keep the first token's colour
  // in a `<span style="...">` the policy refuses (editorInput.ts). The text arrives whole, with
  // nothing styled inside the editor's text.
  if (browserName === "chromium") {
    expect(await consoleGuard.styleNotices()).toBe(0);
  }
  await fillQuery(page, SQL.regions);
  expect(await page.locator(".cm-content [style]").count()).toBe(0);
  // The real check: CodeMirror redraws the line and drops such a span at once, so only the
  // browser's report shows it was written. Chromium reports none at all.
  if (browserName === "chromium") {
    expect(await consoleGuard.styleNotices()).toBe(0);
  }

  // The step picker opens over the editor; still nothing the policy refuses.
  await page
    .getByRole("button", { name: t("analysis.steps.add") })
    .first()
    .click();
  const catalog = page.getByRole("dialog", { name: t("analysis.steps.add") });
  await expect(catalog.getByRole("combobox", { name: t("analysis.catalog.search") })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(catalog).toBeHidden();
  // With no permitted style write left, the guard's budget is the engine's own notices at load
  // (WebKit's inspector), checked for every engine when the test ends (support/test.ts);
  // Chromium has none, so there the count is zero.
  if (browserName === "chromium") {
    expect(await consoleGuard.styleNotices()).toBe(0);
  }
});

/**
 * Probes that the console guard's allowance for CodeMirror's refused style stays narrow: any
 * other inline style the policy refuses fails the test, in every engine. The probe takes what the
 * guard found and asserts it, so it passes only when the guard caught this very style.
 */
const REFUSED_STYLES = {
  "a <style> element": {
    inject: () => {
      const style = document.createElement("style");
      style.textContent = "body { color: red; }";
      document.head.append(style);
    },
    problem: /\[inline style that is not CodeMirror's: body \{ color: red; \}\]/,
  },
  "a style attribute": {
    inject: () => {
      document.querySelector("main")?.setAttribute("style", "color: red");
    },
    // Firefox keeps the declarations of a refused attribute, so there the notice budget (none on
    // a page without the editor) catches it.
    problem:
      /\[refused style attribute: <main style="color: red">\]|\[style notice \d+, expected at most 0\]/,
  },
} as const;

for (const [name, { inject, problem }] of Object.entries(REFUSED_STYLES)) {
  test(`the console guard catches ${name} on an admin page`, async ({ page, consoleGuard }) => {
    await signInOwner(page);
    // Within the app, as above: a full page load would cancel the start page's requests. Members
    // live in Verwaltung's section list (board SettingsRedesign2).
    await page
      .getByRole("navigation", { name: t("nav.label") })
      .getByRole("link", { name: t("admin.nav"), exact: true })
      .click();
    await page
      .getByRole("navigation", { name: t("settings.frame.adminNav") })
      .getByRole("link", { name: t("admin.members.title"), exact: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/org\/members$/);
    // The page heading; the members card has a heading of the same name.
    await expect(
      page.getByRole("heading", { level: 1, name: t("admin.members.title") }),
    ).toBeVisible();
    // Nothing so far: what the guard finds below comes from the probe's style.
    expect(await consoleGuard.drain()).toEqual([]);
    await page.evaluate(inject);
    // The browser reports the refusal in its own time; the guard checks each notice it gets.
    await expect.poll(() => consoleGuard.styleNotices()).toBeGreaterThan(0);
    const found = await consoleGuard.drain();
    expect(found.length).toBeGreaterThan(0);
    for (const line of found) {
      expect(line).toMatch(problem);
    }
  });
}

/**
 * Probes that the editor gets no exemption: a refused style attribute inside CodeMirror's content
 * (what Chrome wrote when text was typed over a selection, before editorInput.ts) fails the test
 * like one anywhere else. CodeMirror redraws the line and drops the span, so only the guard's
 * record of it is left to show it was there.
 */
test("the console guard catches a style attribute inside the editor", async ({
  page,
  consoleGuard,
  browserName,
}) => {
  // Firefox keeps the declarations of a refused attribute, so the attribute check (the only
  // place the editor's exemption ever applied) cannot see it there; the notice budget, which
  // never had an exemption, is what catches it in Firefox.
  test.skip(browserName === "firefox", "the attribute check sees no refused attribute in Firefox");
  const owner = await Api.owner();
  const name = unique("CSP probe");
  const sourceId = await owner.createSqliteSource(name, join(fixturesDir(), "sales.db"));
  await owner.dispose();

  await signInOwner(page);
  // Within the app, as above: a full page load would cancel the start page's requests.
  await preferExploreSource(page, sourceId);
  await page
    .getByRole("navigation", { name: t("nav.label") })
    .getByRole("link", { name: t("explore.nav"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore(\?|$)/);
  await selectOption(page.getByLabel(t("explore.datasource")), { label: name });
  await expect(page.locator(".cm-content .cm-line").first()).toBeVisible();
  // Nothing so far: what the guard finds below comes from the probe's style.
  expect(await consoleGuard.drain()).toEqual([]);
  await page.evaluate(() => {
    const span = document.createElement("span");
    span.setAttribute("style", "color: red");
    document.querySelector(".cm-content .cm-line")?.append(span);
  });
  // The browser reports the refusal in its own time; the guard checks each notice it gets.
  await expect.poll(() => consoleGuard.styleNotices()).toBeGreaterThan(0);
  const found = await consoleGuard.drain();
  expect(found.length).toBeGreaterThan(0);
  for (const line of found) {
    expect(line).toContain('[refused style attribute: <span style="color: red">]');
  }
});

/**
 * A notice is checked a moment after it was reported; a page that goes on to another document
 * right after a style write (the panel editor, then a `page.goto`) is still checked against the
 * document that wrote it: CodeMirror's styles pass, any other inline style fails.
 */
const STYLE_THEN_LEAVE = {
  "CodeMirror's styles pass": { css: ".cm-probe { color: red; }", problem: null },
  "any other style fails": {
    css: "body { color: red; }",
    problem: "[inline style that is not CodeMirror's: body { color: red; }]",
  },
} as const;

for (const [name, { css, problem }] of Object.entries(STYLE_THEN_LEAVE)) {
  test(`the console guard checks a style written right before a navigation: ${name}`, async ({
    page,
    consoleGuard,
  }) => {
    const csp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'";
    const html = (script: string) => ({
      contentType: "text/html",
      headers: { "content-security-policy": csp },
      body: `<!doctype html><main></main><script>${script}</script>`,
    });
    await page.route("**/guard-probe/one", (route) =>
      route.fulfill(
        html(`addEventListener("load", () => setTimeout(() => {
          const style = document.createElement("style");
          style.textContent = ${JSON.stringify(css)};
          document.head.append(style);
          location.href = "two";
        }, 300));`),
      ),
    );
    await page.route("**/guard-probe/two", (route) => route.fulfill(html("")));
    await page.goto("/guard-probe/one");
    await expect(page).toHaveURL(/\/guard-probe\/two$/);
    // The browser reports the refusal in its own time; the guard checks each notice it gets.
    await expect.poll(() => consoleGuard.styleNotices()).toBeGreaterThan(0);
    const found = await consoleGuard.drain();
    if (problem === null) {
      expect(found).toEqual([]);
    } else {
      // Every notice of the refused style names it, however many the browser reports.
      expect(found.length).toBeGreaterThan(0);
      for (const line of found) {
        expect(line).toContain(problem);
      }
    }
  });
}
