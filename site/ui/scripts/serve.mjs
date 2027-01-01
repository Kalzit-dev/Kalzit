// Serves the built site for the browser checks, as a static host would: a folder's index.html,
// /404.html for an unknown address (/de/404.html below /de/), and the right types. Only on the
// loopback address. Never port 3000 (reserved).
//
//   node scripts/serve.mjs [port]     default 8792; the folder is KALZIT_UI_SITE_OUT or dist

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
const dist = resolve(root, process.env.KALZIT_UI_SITE_OUT ?? "dist");
const port = Number(process.argv[2] ?? 8792);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".png": "image/png",
};

function fileFor(pathname) {
  const path = normalize(join(dist, decodeURIComponent(pathname)));
  if (!path.startsWith(dist)) return null;
  if (existsSync(path) && statSync(path).isFile()) return path;
  const index = join(path, "index.html");
  if (existsSync(index)) return index;
  return null;
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  let file = fileFor(pathname);
  let status = 200;
  if (file === null) {
    status = 404;
    const german = pathname.startsWith("/de/")
      ? (fileFor("/de/404.html") ?? fileFor("/de/404/"))
      : null;
    file = german ?? fileFor("/404.html");
  }
  if (file === null) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(status, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    // The build names these files by their content, so a page with many examples loads them once.
    ...(status === 200 && pathname.startsWith("/_astro/")
      ? { "cache-control": "public, max-age=31536000, immutable" }
      : {}),
  });
  createReadStream(file).pipe(response);
}).listen(port, "127.0.0.1", () => {
  console.log(`Serving ${dist} at http://127.0.0.1:${port}/`);
});
