import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";

/**
 * ui.kalzit.dev, the documentation of Kalzit's kit (board docs/design/blueprint/UiSite.dc.html).
 * A static site: the pages are HTML, the live examples are small pages of their own with React
 * (/example/<name>/), and every component and token comes from ../../ui/src in the same commit.
 *
 * Local builds may put their output and caches elsewhere (KALZIT_UI_SITE_OUT, KALZIT_UI_SITE_CACHE);
 * the deployment builds into site/ui/dist.
 */
const outDir = process.env.KALZIT_UI_SITE_OUT ?? "./dist";
const cacheDir = process.env.KALZIT_UI_SITE_CACHE ?? "./node_modules/.vite";
const kit = fileURLToPath(new URL("../../ui/src", import.meta.url));

/** The licence texts of the faces the site ships, from the kit's font folder into /licenses/fonts/. */
const fontLicenses = {
  name: "kalzit-font-licenses",
  hooks: {
    "astro:build:done": ({ dir }) => {
      const fonts = join(kit, "assets", "fonts");
      const target = join(fileURLToPath(dir), "licenses", "fonts");
      mkdirSync(target, { recursive: true });
      for (const name of readdirSync(fonts).filter((file) => /^OFL-.*\.txt$/.test(file))) {
        copyFileSync(join(fonts, name), join(target, name));
      }
    },
  },
};

export default defineConfig({
  site: "https://ui.kalzit.dev",
  trailingSlash: "always",
  output: "static",
  outDir,
  build: {
    format: "directory",
    // Inline <style> blocks would need CSP hashes; external files are cached and need none.
    inlineStylesheets: "never",
  },
  prefetch: false,
  devToolbar: { enabled: false },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "frame-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
    },
  },
  vite: {
    cacheDir,
    define: { __KALZIT_VERSION__: JSON.stringify("ui-site") },
    resolve: {
      // The kit's files import react and the router; they resolve from this project, so the site
      // builds without ui/node_modules and every island shares one React.
      dedupe: ["react", "react-dom", "@tanstack/react-router"],
    },
    server: { fs: { allow: [".", kit] } },
    build: {
      // Every file is external, cacheable and covered by the CSP without hashes.
      assetsInlineLimit: 0,
    },
  },
  // Code in the guides is plain `<pre>`: no highlighter with inline styles (they would break the CSP).
  markdown: { syntaxHighlight: false },
  integrations: [
    fontLicenses,
    react(),
    sitemap({
      filter: (page) => !/\/(example|404)\b/.test(new URL(page).pathname),
    }),
  ],
});
