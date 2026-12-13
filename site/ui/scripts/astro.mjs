// Astro's dev and preview servers with its telemetry off, the same on Windows and Linux (an
// environment variable in the npm script would need a shell of one kind). The build has its own
// script (build.mjs), which turns it off as well.
//
//   node scripts/astro.mjs dev        the dev server on 127.0.0.1:8792
//   node scripts/astro.mjs preview    the built site on 127.0.0.1:8792

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.env.ASTRO_TELEMETRY_DISABLED = "1";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
process.chdir(root);

const command = process.argv[2];
const server = { host: "127.0.0.1", port: 8792 };
const astro = await import("astro");
if (command === "dev") {
  await astro.dev({ root, server });
} else if (command === "preview") {
  await astro.preview({ root, server });
} else {
  console.error("Usage: node scripts/astro.mjs dev|preview");
  process.exit(2);
}
