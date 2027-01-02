import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTheme, setTheme } from "../theme/theme";
import { usePreferenceChange } from "./preferences";

const SAVED = {
  language: null,
  theme: "dark",
  defaults: { language: "en", theme: "light", themeLight: "light", themeDark: "dark" },
};

/** Changes the theme to dark; the server answers when `answer` is called. */
async function changeTheme() {
  let answer: () => void = () => undefined;
  const fetched = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        answer = () =>
          resolve(
            new Response(JSON.stringify(SAVED), {
              headers: { "Content-Type": "application/json" },
            }),
          );
      }),
  );
  vi.stubGlobal("fetch", fetched);
  const queryClient = new QueryClient();
  const onSaved = vi.fn();
  const { result } = renderHook(() => usePreferenceChange("u1", { onSaved }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  act(() => result.current.mutate({ theme: "dark" }));
  await waitFor(() => expect(fetched).toHaveBeenCalled());
  const answered = async () => {
    answer();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  };
  return { queryClient, answered };
}

describe("the answer to a changed preference", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setTheme("light");
  });

  it("applies what was saved", async () => {
    const { answered } = await changeTheme();
    setTheme("light");
    await answered();
    expect(getTheme()).toBe("dark");
  });

  it("changes nothing when the session ended meanwhile", async () => {
    const { queryClient, answered } = await changeTheme();
    // Signed out: the changes on their way are forgotten, and the next person has their theme.
    queryClient.clear();
    setTheme("light");
    await answered();
    expect(getTheme()).toBe("light");
  });
});
