import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const UI = resolve(import.meta.dirname, "../..");

/** The answer to a request for a file of the bundle, read from disk as the server would send it. */
export function ownFile(address: string): Response {
  // "/@fs/home/x" is "/home/x" on Linux, "/@fs/E:/x" is "E:/x" on Windows.
  const file = address.startsWith("/@fs/")
    ? decodeURIComponent(address.slice("/@fs".length)).replace(/^\/(?=[A-Za-z]:)/, "")
    : resolve(UI, `.${decodeURIComponent(address)}`);
  const response = new Response(readFileSync(file, "utf8"), { status: 200 });
  // The answer comes from this origin, as the app's own files do.
  Object.defineProperty(response, "url", { value: new URL(address, location.href).href });
  return response;
}
