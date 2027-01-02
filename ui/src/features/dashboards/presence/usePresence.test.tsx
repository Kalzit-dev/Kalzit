import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PresenceSession } from "./session";
import { usePresence } from "./usePresence";

vi.mock("../../../org/useTogether", () => ({
  useTogether: () => ({ pictures: false, presence: true, comments: false }),
}));

const queries = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queries}>{children}</QueryClientProvider>
);

function open(first: { wall: boolean; readAt: number }) {
  const start = vi.spyOn(PresenceSession.prototype, "start").mockReturnValue();
  const end = vi.spyOn(PresenceSession.prototype, "end").mockReturnValue();
  const tryAgain = vi.spyOn(PresenceSession.prototype, "tryAgain").mockReturnValue();
  const hook = renderHook(({ wall, readAt }) => usePresence("o1", "d1", "me", wall, readAt), {
    wrapper,
    initialProps: first,
  });
  return { ...hook, start, end, tryAgain };
}

afterEach(() => queries.clear());

it("leaves for a wall display and joins again after it", async () => {
  const { result, rerender, start, end } = open({ wall: false, readAt: 1 });
  await waitFor(() => expect(result.current).not.toBeNull());
  rerender({ wall: true, readAt: 1 });
  expect(result.current).toBeNull();
  expect(end).toHaveBeenCalledTimes(1);
  // Time for a join that must not come.
  await import("./session");
  await new Promise((done) => setTimeout(done));
  expect(start).toHaveBeenCalledTimes(1);
  rerender({ wall: false, readAt: 1 });
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
});

it("tries an ended join again whenever the dashboard was read", async () => {
  const { result, rerender, tryAgain } = open({ wall: false, readAt: 1 });
  await waitFor(() => expect(result.current).not.toBeNull());
  const before = tryAgain.mock.calls.length;
  rerender({ wall: false, readAt: 2 });
  expect(tryAgain).toHaveBeenCalledTimes(before + 1);
});
