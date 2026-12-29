import { act } from "@testing-library/react";
import { vi } from "vitest";

/** Holds every read whose address matches back until `answer`, then answers it or fails it. */
export function holdBack(address: RegExp): { answer: (status?: number) => void } {
  let release: (status: number | undefined) => void = () => undefined;
  const released = new Promise<number | undefined>((resolve) => {
    release = resolve;
  });
  const answered = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET" && address.test(String(input))) {
        const status = await released;
        if (status !== undefined) {
          return new Response(JSON.stringify({ error: { code: "internal", message: "no" } }), {
            status,
            headers: { "Content-Type": "application/json" },
          });
        }
      }
      return answered(input, init);
    }),
  );
  return { answer: (status) => act(() => release(status)) };
}
