// Temporary: SW-3 and SW-16 in the runner's own Safari, through safaridriver (port 4444).
import { mkdirSync, writeFileSync } from "node:fs";
import { bareServer } from "./bare.mjs";

const call = async (method, path, body) => {
  const answer = await fetch(`http://127.0.0.1:4444${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { value } = await answer.json();
  if (!answer.ok) throw new Error(JSON.stringify(value).slice(0, 300));
  return value;
};
const server = await bareServer();
const session = await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } });
const at = `/session/${session.sessionId}`;
console.log(`Safari ${session.capabilities.browserVersion}`);
mkdirSync("probe-shots", { recursive: true });
const run = (script) => call("POST", `${at}/execute/sync`, { script, args: [] });
await call("POST", `${at}/timeouts`, { pageLoad: 20_000 });
for (const query of ["ancestors=none", "ancestors=self", "ancestors=none&kind=url"]) {
  await call("POST", `${at}/url`, { url: `${server.url}/pdf?${query}` });
  await new Promise((done) => setTimeout(done, 6_000));
  console.log(`PDF ${query}`);
  for (const one of (await run("return window.__note")) ?? []) console.log("  ", JSON.stringify(one));
  const shot = await call("GET", `${at}/screenshot`);
  writeFileSync(`probe-shots/safari-${query.replace(/\W/g, "-")}.png`, Buffer.from(shot, "base64"));
}
let hung = 0;
const views = 500;
for (let n = 1; n <= views; n += 1) {
  const path = `/view/safari/${n}`;
  const { handle } = await call("POST", `${at}/window/new`, { type: "tab" });
  const before = await call("GET", `${at}/window`);
  await call("POST", `${at}/window`, { handle });
  try {
    await call("POST", `${at}/url`, { url: server.url + path });
  } catch (error) {
    hung += 1;
    console.log(`view ${n}: ${error.message}; arrived at the server ${server.arrived.get(path) ?? 0} times`);
  }
  await call("DELETE", `${at}/window`);
  await call("POST", `${at}/window`, { handle: before });
}
console.log(`BARE safari: ${hung} of ${views} views hung`);
await call("DELETE", at);
server.close();
process.exit(0);
