import { vi } from "vitest";

/**
 * Answers every read whose address matches `address` with `status` until `mend` is called; the
 * fake server installed before answers the rest. For a failure that lasts, where the fake's
 * `failNext` fails one request only.
 */
export function failWhile(address: RegExp, status = 500, code = "internal"): { mend: () => void } {
  let failing = true;
  const answered = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const read = (init?.method ?? "GET") === "GET";
      if (failing && read && address.test(String(input))) {
        return new Response(JSON.stringify({ error: { code, message: code } }), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return answered(input, init);
    }),
  );
  return {
    mend: () => {
      failing = false;
    },
  };
}
