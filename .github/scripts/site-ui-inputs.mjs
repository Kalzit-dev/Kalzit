// The files of ui/src the component docs site (site/ui) builds from, one repository path per
// line: every file of the site is read and its imports are followed into ui/src and on from
// there (static and dynamic imports, re-exports, CSS @import and url()). changes.test.sh checks
// with it that changes.sh starts the job `site-ui` for each of them, so a new import cannot slip
// past the list there. Nothing is installed; type-only imports count too, since the site's type
// check reads them.
//
//   node .github/scripts/site-ui-inputs.mjs
//
// Not followed: what the site only counts or lists (which files of ui/src use a component,
// site/ui/src/data/usage.ts).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const site = join(root, "site", "ui");
const ui = join(root, "ui", "src");
const SOURCE = /\.(astro|css|ts|tsx|mts|mjs|js)$/;
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|@import\s+(?:url\(\s*)?|\burl\(\s*)(?:"([^"\n]+)"|'([^'\n]+)'|([^"'()\s]+)(?=\)))/g;

/** The file a relative specifier names, as the bundler finds it; undefined when there is none. */
function find(from, specifier) {
  const base = resolve(dirname(from), specifier.replace(/[?#].*$/, ""));
  const names = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")];
  return names.find((name) => existsSync(name) && statSync(name).isFile());
}

const seen = new Set();
const queue = readdirSync(site, { recursive: true })
  .map((name) => join(site, name))
  .filter((path) => SOURCE.test(path) && !/[\\/](node_modules|dist|generated|\.astro)[\\/]/.test(path));
if (queue.length === 0) throw new Error(`No sources in ${site}`);

for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
  if (seen.has(path)) continue;
  seen.add(path);
  if (!SOURCE.test(path)) continue;
  for (const match of readFileSync(path, "utf8").matchAll(SPECIFIER)) {
    const specifier = match[1] ?? match[2] ?? match[3];
    if (!specifier.startsWith(".")) continue;
    const target = find(path, specifier);
    if (target !== undefined) queue.push(target);
  }
}

const inputs = [...seen].filter((path) => path.startsWith(ui + sep));
if (inputs.length === 0) throw new Error("The site imports nothing from ui/src: is the search broken?");
console.log(
  inputs
    .map((path) => relative(root, path).split(sep).join("/"))
    .sort()
    .join("\n"),
);
