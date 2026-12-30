import type { Locator, Page } from "@playwright/test";

/** A system color keyword (`CanvasText`, `LinkText`, ...) as the browser resolves it now. */
export function systemColor(page: Page, keyword: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.setProperty("forced-color-adjust", "none");
    probe.style.setProperty("color", name);
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, keyword);
}

/**
 * How much of the picture behind and between an element's words is drawn in a system color, 0 to
 * 1. What the browser puts between a fill and its text in forced colors stands in no computed
 * style, only in the picture.
 */
export async function shareBehindText(element: Locator, keyword: string): Promise<number> {
  const page = element.page();
  const color = await systemColor(page, keyword);
  // A phone's selection color lets the page through: it is compared as it looks on the page.
  const ground = await systemColor(page, "Canvas");
  await element.scrollIntoViewIfNeeded();
  const clip = await element.evaluate((node) => {
    const words = document.createRange();
    words.selectNodeContents(node);
    const { x, y, width, height } = words.getBoundingClientRect();
    return { x, y, width, height };
  });
  const picture = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(
    async ({ picture, color, ground }) => {
      const bytes = Uint8Array.from(atob(picture), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) {
        return 0;
      }
      for (const layer of [ground, color]) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let hits = 0;
      for (let i = 0; i < data.length; i += 4) {
        const near =
          Math.abs((data[i] ?? 0) - r) < 24 &&
          Math.abs((data[i + 1] ?? 0) - g) < 24 &&
          Math.abs((data[i + 2] ?? 0) - b) < 24;
        if (near) hits += 1;
      }
      return hits / (data.length / 4);
    },
    { picture, color, ground },
  );
}
