import type { Page, TestInfo } from "@playwright/test";
import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { markPng, png } from "./support/png";
import { expect, test } from "./support/test";

/**
 * The freely designed sign-in page (board SignIn09.dc.html, docs/api/sign-in-page.md): every
 * layout at a phone's, a laptop's and an ultrawide width, light and dark, with a picture for the
 * report. The server's answers are changed on the way to the page, so the other tests keep their
 * sign-in page; `signin-picture-server.spec.ts` arranges a real server.
 */

const PICTURE = { contentType: "image/png", sha256: "ab".repeat(32), x: 70, y: 35, dim: 30 };

/** A harbor in the evening: bright and dark areas behind everything that stands on it. */
const harbor = png(960, 540, (x, y) => {
  if (y > 340) {
    return [20, 40, 70 + ((x + y) % 60), 255];
  }
  return Math.hypot(x - 670, y - 190) < 60 ? [255, 240, 180, 255] : [240 - y / 3, 150, 90, 255];
});

const LOGO_HASH: Record<string, string> = {
  "on its own ground": "c1".repeat(32),
  "see-through": "c2".repeat(32),
  "see-through and black": "c3".repeat(32),
  "see-through and white": "c4".repeat(32),
};

async function arrange(page: Page, signIn: Record<string, unknown>): Promise<void> {
  await page.route(/\/api\/branding(\?|$)/, async (route) => {
    const answer = await route.fetch();
    const body = (await answer.json()) as { signIn?: Record<string, unknown> };
    await route.fulfill({
      response: answer,
      json: { ...body, signIn: { ...body.signIn, ...signIn } },
    });
  });
  await page.route(/\/api\/branding\/sign-in-picture(\?|$)/, (route) =>
    route.fulfill({ body: harbor, contentType: "image/png" }),
  );
}

async function methods(page: Page, answer: Record<string, unknown>): Promise<void> {
  await page.route(/\/api\/auth\/providers(\?|$)/, (route) => route.fulfill({ json: answer }));
}

async function attach(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await testInfo.attach(name, {
    body: await page.screenshot({ caret: "hide" }),
    contentType: "image/png",
  });
}

async function fits(page: Page): Promise<void> {
  const overflow = await findOverflow(page);
  expect(overflow.offenders).toEqual([]);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width);
}

const LINKS = [
  { kind: "imprint", label: "", target: "/seite/imprint" },
  { kind: "privacy", label: "", target: "https://example.org/privacy" },
  { kind: "support", label: "", target: "mailto:help@example.org" },
  { kind: "own", label: "House rules", target: "https://example.org/rules" },
];

const LAYOUTS = [
  {
    name: "split, form right, own picture",
    signIn: { layout: "split", formSide: "right", picture: PICTURE, logoPosition: "panel" },
  },
  {
    name: "full, form centered, own picture",
    signIn: { layout: "full", formSide: "center", picture: PICTURE, logoSize: "large" },
  },
  {
    name: "full, form left, drawing",
    signIn: { layout: "full", formSide: "left", logoPosition: "corner" },
  },
  {
    name: "no picture, form centered",
    signIn: { layout: "none", formSide: "center", logoSize: "medium" },
  },
] as const;

const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
  { width: 3440, height: 1440 },
] as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const size of SIZES) {
    test.describe(`the designed sign-in page at ${size.width}, ${colorScheme}`, () => {
      test.use({ viewport: size, colorScheme, locale: "en-US" });

      for (const layout of LAYOUTS) {
        test(layout.name, async ({ page }, testInfo) => {
          await arrange(page, {
            links: LINKS,
            banner: { text: "Maintenance on **Saturday** from 22:00", kind: "warning" },
            ...layout.signIn,
          });
          await page.goto("/login");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await expect(page.getByRole("region", { name: t("access.banner.label") })).toBeVisible();
          const footer = page.getByRole("navigation", { name: t("access.legal.label") });
          await expect(footer.getByRole("link")).toHaveCount(LINKS.length);
          await page.waitForLoadState("networkidle");
          await fits(page);
          if (size.width >= 1024) {
            // The announcement takes its height from the page, so nothing has to be scrolled.
            await expect(footer).toBeInViewport({ ratio: 1 });
          }

          // The form stands where the admin put it; a phone has one column.
          const flow = await page.locator(".access__flow").boundingBox();
          if (flow === null) {
            throw new Error("the form has no box");
          }
          const middle = flow.x + flow.width / 2;
          const side = size.width < 1024 ? "center" : layout.signIn.formSide;
          if (side === "left") {
            expect(middle).toBeLessThan(size.width / 2);
          } else if (side === "right") {
            expect(middle).toBeGreaterThan(size.width / 2);
          } else {
            expect(Math.abs(middle - size.width / 2)).toBeLessThanOrEqual(12);
          }

          // The own picture is loaded, fills its place and keeps its shape.
          const photo = page.locator(".access-photo__img");
          if ("picture" in layout.signIn && (await photo.isVisible())) {
            expect(
              await photo.evaluate((img) => [
                (img as HTMLImageElement).naturalWidth,
                getComputedStyle(img).objectFit,
                getComputedStyle(img).objectPosition,
              ]),
            ).toEqual([960, "cover", "70% 35%"]);
          }

          // Text over a picture has its own surface: axe measures the contrast.
          expect(await seriousViolations(page)).toEqual([]);
          await attach(page, testInfo, `${layout.name} ${size.width} ${colorScheme}`);
        });
      }
    });
  }
}

test.describe("what the designed sign-in page does", () => {
  test.use({ locale: "en-US" });

  test("a fixed scheme and an accent hold for these pages only", async ({ page }) => {
    await arrange(page, { scheme: "dark", accent: "#e0a14a" });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await seriousViolations(page)).toEqual([]);
  });

  for (const side of ["left", "right"] as const) {
    test(`the notice stands on the own picture, form ${side}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await arrange(page, {
        layout: "split",
        formSide: side,
        picture: PICTURE,
        notice: "**New here?** Ask your team lead for an invitation.",
      });
      await page.goto("/login");
      await expect(page.locator(".access-photo__img")).toBeVisible();
      const notice = page.locator(".access__notice");
      await expect(notice).toBeVisible();
      // A covered notice counts as visible too, so what is painted on top is asked as well. The
      // picture takes no clicks and would not be found; here it does.
      await page.locator(".access-photo").evaluate((element) => {
        (element as HTMLElement).style.pointerEvents = "auto";
      });
      expect(
        await notice.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return top !== null && element.contains(top);
        }),
      ).toBe(true);
      await attach(page, testInfo, `notice on the picture, form ${side}`);
    });
  }

  for (const width of [390, 1280]) {
    for (const layout of ["split", "full", "none"] as const) {
      test(`an announcement is one strip from edge to edge, ${layout} at ${width}`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 800 });
        await arrange(page, {
          layout,
          picture: PICTURE,
          banner: { text: "Maintenance on Saturday", kind: "warning" },
        });
        await page.goto("/login");
        const strip = page.getByRole("region", { name: t("access.banner.label") });
        await expect(strip).toBeVisible();
        const tinted = strip.locator(".notice");
        expect(await tinted.boundingBox()).toEqual(await strip.boundingBox());
        expect(await strip.boundingBox()).toMatchObject({ x: 0, y: 0, width });
        await expect(tinted).toHaveCSS("border-radius", "0px");
        await attach(page, testInfo, `announcement ${layout} ${width}`);
      });
    }
  }

  const MARK = [30, 90, 200, 255] as const;
  const LOGOS = [
    { name: "on its own ground", bare: true, image: markPng(256, 256, [255, 255, 255, 255], MARK) },
    { name: "see-through", bare: false, image: markPng(256, 256, MARK) },
    { name: "see-through and black", bare: false, image: markPng(256, 256, [12, 12, 14, 255]) },
    { name: "see-through and white", bare: false, image: markPng(256, 256, [250, 250, 250, 255]) },
  ] as const;
  const PHOTOS = [
    { name: "bright", image: png(96, 54, () => [255, 255, 255, 255]) },
    { name: "dark", image: png(96, 54, () => [0, 0, 0, 255]) },
  ] as const;
  for (const logo of LOGOS) {
    for (const width of [390, 1280]) {
      test(`a logo ${logo.name} has one surface on a picture at ${width}`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 800 });
        for (const photo of PHOTOS) {
          for (const scheme of ["light", "dark"] as const) {
            await page.unrouteAll({ behavior: "wait" });
            await page.route(/\/api\/branding(\?|$)/, async (route) => {
              const answer = await route.fetch();
              const body = (await answer.json()) as { signIn: Record<string, unknown> };
              await route.fulfill({
                response: answer,
                json: {
                  ...body,
                  productName: "Nordheim",
                  logo: { contentType: "image/png", sha256: LOGO_HASH[logo.name] },
                  signIn: {
                    ...body.signIn,
                    layout: "full",
                    formSide: "center",
                    logoPosition: "corner",
                    logoSize: "large",
                    picture: { ...PICTURE, dim: 0 },
                    scheme,
                  },
                },
              });
            });
            await page.route(/\/api\/branding\/logo(\?|$)/, (route) =>
              route.fulfill({ body: logo.image, contentType: "image/png" }),
            );
            await page.route(/\/api\/branding\/sign-in-picture(\?|$)/, (route) =>
              route.fulfill({ body: photo.image, contentType: "image/png" }),
            );
            await page.goto("/login");
            await expect(page.locator(".access-photo__img")).toBeVisible();
            const brand = page.locator(".access__brand--over");
            await expect(brand.locator("img[data-tone]")).toBeVisible();
            // As high as the tools opposite, on one line with them.
            const [mark, tools] = [
              await brand.boundingBox(),
              await page.locator(".access__tools").boundingBox(),
            ];
            expect([mark?.y, mark?.height]).toEqual([tools?.y, tools?.height]);
            // One surface at most: the tile inside has neither a fill nor a frame.
            const inner = brand.locator(".access__mark");
            await expect(inner).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
            await expect(inner).toHaveCSS("border-top-width", "0px");
            const bare = logo.bare && width === 390;
            if (bare) {
              await expect(brand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
              expect(await inner.boundingBox()).toMatchObject({ height: mark?.height });
            } else {
              await expect(brand).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
            }
            expect(await seriousViolations(page)).toEqual([]);
            await attach(page, testInfo, `${logo.name} ${photo.name} ${scheme} ${width}`);
          }
        }
      });
    }
  }

  test("a method that is not shown is reached with its address", async ({ page }) => {
    const provider = { slug: "corp", name: "Corp", kind: "oidc", label: "" };
    const answer = {
      providers: [provider],
      passwordForm: "hidden",
      localSignIn: true,
      passkeySignIn: false,
      arranged: true,
      methods: [{ kind: "provider", slug: "corp", label: "Corp account" }],
    };
    await methods(page, answer);
    await page.goto("/login");
    await expect(page.getByText("Corp account")).toBeVisible();
    await expect(page.getByLabel(t("access.login.password"), { exact: true })).toHaveCount(0);

    let asked = "";
    page.on("request", (request) => {
      if (request.url().includes("/api/auth/providers")) {
        asked = request.url();
      }
    });
    await page.goto("/anmelden?weg=password");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(() => asked).toContain("way=password");
  });

  test("the emergency address keeps the standard look, with the footer", async ({
    page,
  }, testInfo) => {
    await arrange(page, {
      layout: "full",
      formSide: "center",
      picture: PICTURE,
      logoSize: "large",
      links: LINKS,
      banner: { text: "Not here", kind: "note" },
    });
    await page.goto("/anmelden/lokal");
    await expect(page.getByLabel(t("access.login.email"))).toBeVisible();
    await expect(page.locator(".access.access--split.access--left")).toBeVisible();
    await expect(page.locator(".access-photo")).toHaveCount(0);
    await expect(page.getByText("Not here")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: t("access.legal.label") })).toBeVisible();
    await attach(page, testInfo, "the emergency address");
  });

  test("a website in the footer opens beside the page and learns nothing", async ({ page }) => {
    await arrange(page, { links: LINKS });
    await page.goto("/login");
    const link = page.getByRole("link", { name: "House rules" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener.*noreferrer|noreferrer/);
  });
});
