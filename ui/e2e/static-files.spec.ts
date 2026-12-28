import { type IncomingHttpHeaders, request } from "node:http";
import { gunzipSync } from "node:zlib";
import { baseUrl } from "./support/api";
import { expect, test } from "./support/test";

/**
 * The server sends the UI's own files in gzip, as the build packed them (ui/scripts/pack.mjs,
 * server/src/web.rs), and unpacked to a client that takes no gzip. Asked with Node's plain HTTP
 * client, which shows the bytes as they arrive.
 */

function ask(
  path: string,
  options: { method?: string; accept?: string } = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  const { method = "GET", accept } = options;
  return new Promise((resolve, reject) => {
    const headers = accept === undefined ? {} : { "accept-encoding": accept };
    const sent = request(new URL(path, baseUrl()), { method, headers }, (answer) => {
      const parts: Buffer[] = [];
      answer.on("data", (part: Buffer) => parts.push(part));
      answer.on("error", reject);
      answer.on("end", () =>
        resolve({
          status: answer.statusCode ?? 0,
          headers: answer.headers,
          body: Buffer.concat(parts),
        }),
      );
    });
    sent.on("error", reject);
    sent.end();
  });
}

test("the UI's files arrive in gzip, or unpacked for a client without it", async () => {
  // index.html is written per request and stays as it is.
  const shell = await ask("/", { accept: "gzip" });
  expect(shell.status).toBe(200);
  expect(shell.headers["content-encoding"]).toBeUndefined();
  const script = /<script type="module" crossorigin src="([^"]+)"/.exec(shell.body.toString())?.[1];
  expect(script).toBeDefined();

  for (const path of [script ?? "", "/layers.css", "/manifest.webmanifest"]) {
    const packed = await ask(path, { accept: "gzip, deflate, br" });
    expect(packed.status, path).toBe(200);
    expect(packed.headers["content-encoding"], path).toBe("gzip");
    expect(packed.headers.vary, path).toContain("Accept-Encoding");
    expect(packed.headers["content-length"], path).toBe(String(packed.body.length));

    const plain = await ask(path);
    expect(plain.headers["content-encoding"], path).toBeUndefined();
    expect(plain.headers.vary, path).toContain("Accept-Encoding");
    expect(plain.headers["content-type"], path).toBe(packed.headers["content-type"]);
    expect(plain.headers["cache-control"], path).toBe(packed.headers["cache-control"]);
    expect(gunzipSync(packed.body).equals(plain.body), path).toBe(true);

    // HEAD says the same without the body.
    const head = await ask(path, { method: "HEAD", accept: "gzip" });
    expect(head.body.length, path).toBe(0);
    expect(head.headers["content-encoding"], path).toBe("gzip");
    expect(head.headers["content-length"], path).toBe(packed.headers["content-length"]);
  }
  expect((await ask(script ?? "", { accept: "gzip" })).body.length).toBeLessThan(
    (await ask(script ?? "")).body.length / 2,
  );

  // The packed form has no address of its own, and pictures have one form.
  expect((await ask(`${script}.gz`)).status).toBe(404);
  const icon = await ask("/icon-192.png", { accept: "gzip" });
  expect(icon.headers["content-encoding"]).toBeUndefined();
  expect(icon.headers.vary ?? "").not.toContain("Accept-Encoding");
});
