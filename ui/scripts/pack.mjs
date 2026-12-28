// The last step of `npm run build`: every text file of the bundle becomes gzip ("a.js" is then
// "a.js.gz" and nothing else), and the server embeds and sends it that way (server/src/web.rs).
// Browsers get a fraction of the bytes, and the binary holds the packed form only. A client that
// takes no gzip gets the file unpacked by the server.
//
// index.html stays as it is: the server writes the sub-path into it on every request. Pictures
// and fonts are packed already.
//
// Packing is always done here, never in the server while it answers, and only for these files:
// they are the same for everybody and hold no secret.

import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const TEXT = /\.(js|css|json|svg|txt|md|xml|webmanifest|html)$/;

/** The gzip form of `data`, the same bytes on every system. */
export function packed(data) {
  const out = gzipSync(data, { level: 9 });
  // The header names the system it was made on (RFC 1952, OS); 255 is "unknown".
  out[9] = 255;
  return out;
}

/** Packs the text files below `dist`; the bytes before and after. */
export function pack(dist) {
  const size = { files: 0, before: 0, after: 0 };
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TEXT.test(entry.name) || entry.name === "index.html") continue;
    const path = join(entry.parentPath, entry.name);
    const data = readFileSync(path);
    const out = packed(data);
    writeFileSync(`${path}.gz`, out);
    rmSync(path);
    size.files += 1;
    size.before += data.length;
    size.after += out.length;
  }
  return size;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { files, before, after } = pack(join(fileURLToPath(import.meta.url), "..", "..", "dist"));
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  process.stdout.write(`packed: ${files} files, ${mb(before)} as ${mb(after)}\n`);
}
