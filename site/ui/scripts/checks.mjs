// The checks on the finished site (board UiSite, frame 11), run by the build after Astro:
//
//   Nothing from outside   no page or stylesheet loads a file from another address: no font, no
//                          script, no image, no frame. Links to other sites are fine.
//   Links and anchors      every internal link leads to a page of the site, every #anchor to an
//                          element with that id, and every page names its counterpart in the other
//                          language, which exists.
//
// Each check returns a list of problems; empty means it holds.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse } from "node-html-parser";

const SITE = "https://ui.kalzit.dev";

/** The files below `dir`. */
function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Whether an address points to another host (absolute with a scheme, or protocol-relative). */
export function isExternal(address) {
  const value = address.trim();
  if (value === "" || value.startsWith("#") || value.startsWith("data:")) return false;
  if (value.startsWith("//")) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return !value.startsWith(`${SITE}/`) && value !== SITE;
  }
  return false;
}

/** Link relations that load a file; canonical and alternate only name an address. */
const LOADING_RELS = new Set([
  "stylesheet",
  "preload",
  "modulepreload",
  "prefetch",
  "preconnect",
  "dns-prefetch",
  "icon",
  "apple-touch-icon",
  "manifest",
]);

/** What a page or a stylesheet loads from another address. */
export function externalLoads(kind, text) {
  const found = [];
  if (kind === "html") {
    const root = parse(text);
    for (const element of root.querySelectorAll("[src], [srcset], [poster], [data]")) {
      for (const name of ["src", "poster", "data"]) {
        const value = element.getAttribute(name);
        if (value !== undefined && isExternal(value)) found.push(value);
      }
      const srcset = element.getAttribute("srcset");
      if (srcset !== undefined) {
        for (const candidate of srcset.split(",")) {
          const url = candidate.trim().split(/\s+/)[0] ?? "";
          if (isExternal(url)) found.push(url);
        }
      }
    }
    for (const link of root.querySelectorAll("link[href]")) {
      const rels = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
      const href = link.getAttribute("href") ?? "";
      if (rels.some((rel) => LOADING_RELS.has(rel)) && isExternal(href)) found.push(href);
    }
    for (const style of root.querySelectorAll("style")) {
      found.push(...externalLoads("css", style.text));
    }
    for (const element of root.querySelectorAll("[style]")) {
      found.push(...externalLoads("css", element.getAttribute("style") ?? ""));
    }
  } else if (kind === "css") {
    for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
      if (isExternal(match[2] ?? "")) found.push(match[2]);
    }
    for (const match of text.matchAll(/@import\s+(['"])([^'"]+)\1/g)) {
      if (isExternal(match[2] ?? "")) found.push(match[2]);
    }
  } else if (kind === "js") {
    // A script that imports or fetches from another host. Addresses inside messages (React's
    // error links) are text, not loads.
    for (const match of text.matchAll(
      /\b(?:import|fetch|importScripts|new\s+(?:URL|Worker|EventSource|WebSocket))\s*\(\s*(['"`])((?:https?:|wss?:)?\/\/[^'"`]+)\1/g,
    )) {
      found.push(match[2]);
    }
  }
  return found;
}

/** The page file an internal address leads to, relative to dist, or null for a non-page. */
function pageFile(pathname) {
  if (pathname.endsWith("/")) return `${pathname}index.html`;
  return pathname;
}

/** Problems of a built site: external loads, dead internal links and anchors, missing counterparts. */
export function checkDist(dist) {
  const problems = [];
  const files = listFiles(dist);
  const rel = (path) => `/${relative(dist, path).split(sep).join("/")}`;
  const existing = new Set(files.map(rel));
  const pages = new Map();

  for (const path of files) {
    const kind = path.endsWith(".html")
      ? "html"
      : path.endsWith(".css")
        ? "css"
        : /\.m?js$/.test(path)
          ? "js"
          : null;
    if (kind === null) continue;
    const text = readFileSync(path, "utf8");
    for (const address of externalLoads(kind, text)) {
      problems.push(`External request in ${rel(path)}: ${address}`);
    }
    if (kind === "html") pages.set(rel(path), parse(text));
  }

  const ids = new Map(
    [...pages].map(([path, root]) => [
      path,
      new Set(root.querySelectorAll("[id]").map((element) => element.getAttribute("id"))),
    ]),
  );

  for (const [path, root] of pages) {
    const isExample = path.startsWith("/example/");
    for (const anchor of root.querySelectorAll("a[href]")) {
      const href = anchor.getAttribute("href") ?? "";
      if (isExternal(href) || href.startsWith("mailto:")) continue;
      const url = new URL(href, `${SITE}${path}`);
      if (url.origin !== SITE) continue;
      const target = pageFile(url.pathname);
      if (!existing.has(target)) {
        problems.push(`Dead link in ${path}: ${href}`);
        continue;
      }
      const hash = decodeURIComponent(url.hash.slice(1));
      if (hash !== "" && !ids.get(target)?.has(hash)) {
        problems.push(`Missing anchor in ${path}: ${href}`);
      }
    }
    if (isExample || path.endsWith("/404.html") || path.endsWith("/404/index.html")) continue;
    const alternates = root.querySelectorAll('link[rel="alternate"][hreflang]');
    const languages = new Set(alternates.map((link) => link.getAttribute("hreflang")));
    for (const language of ["en", "de"]) {
      if (!languages.has(language)) problems.push(`No ${language} counterpart named in ${path}`);
    }
    for (const link of alternates) {
      const url = new URL(link.getAttribute("href") ?? "", SITE);
      if (!existing.has(pageFile(url.pathname))) {
        problems.push(`Missing ${link.getAttribute("hreflang")} page for ${path}: ${url.pathname}`);
      }
    }
  }
  return problems;
}
