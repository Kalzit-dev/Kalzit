import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RELOAD_MARK } from "../lib/staleBuild";
import { PanelErrorBoundary } from "../panels/PanelErrorBoundary";
import { expectConsoleOutput } from "../test/console";
import {
  LazyPiece,
  PieceLoadError,
  pieceSource,
  preloadPiece,
  usePieceSettled,
} from "./LazyPiece";

function Hello({ name }: { name: string }) {
  return <p>Hello {name}</p>;
}

/** A piece that loads and then fails to draw. */
function Broken(): never {
  throw new Error("bug in the piece");
}

let mounts = 0;

/** Counts how often it was mounted. */
function Counted() {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <p>Counted</p>;
}

/** A loader whose first `failures` imports reject, as a chunk a deploy replaced does. */
function flaky(failures: number) {
  let left = failures;
  return vi.fn(async () => {
    if (left > 0) {
      left -= 1;
      throw new Error("chunk gone");
    }
    return { default: Hello };
  });
}

describe("usePieceSettled", () => {
  it("asks anew for another piece, and waits for none where there is none", async () => {
    const first = pieceSource(flaky(0));
    const second = pieceSource(flaky(1));
    const { result, rerender } = renderHook(({ source }) => usePieceSettled(source), {
      initialProps: { source: null as typeof first | null },
    });
    expect(result.current).toBe(true);
    rerender({ source: first });
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ source: second });
    expect(result.current).toBe(false);
    // Its import fails: nothing more comes, so what waits for it shows.
    await waitFor(() => expect(result.current).toBe(true));
  });
});

describe("LazyPiece", () => {
  it("draws the piece once it loaded", async () => {
    const source = pieceSource(flaky(0));
    render(<LazyPiece source={source} props={{ name: "Ada" }} pending={<p>Loading</p>} />);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(await screen.findByText("Hello Ada")).toBeTruthy();
  });

  it("draws a piece whose code already arrived at once, without a round of pending", async () => {
    const source = pieceSource(flaky(0));
    await source.load();
    render(<LazyPiece source={source} props={{ name: "Ada" }} pending={<p>Loading</p>} />);
    // In the same render.
    expect(screen.getByText("Hello Ada")).toBeTruthy();
    expect(screen.queryByText("Loading")).toBeNull();
  });

  it("shows a piece as soon as its import arrives, next to other content that just came", async () => {
    // React holds a suspended piece back until 300 ms after it last showed a fallback.
    let arrive: (module: { default: typeof Hello }) => void = () => {};
    const source = pieceSource(
      () =>
        new Promise<{ default: typeof Hello }>((resolve) => {
          arrive = resolve;
        }),
    );
    render(<LazyPiece source={source} props={{ name: "Ada" }} pending={<p>Loading</p>} />);
    const asked = performance.now();
    await act(async () => arrive({ default: Hello }));
    expect(screen.getByText("Hello Ada")).toBeTruthy();
    expect(performance.now() - asked).toBeLessThan(250);
  });

  it("loads ahead once, and leaves a failure of that to the mount", async () => {
    const load = flaky(1);
    const source = pieceSource(load);
    preloadPiece(source);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    preloadPiece(source);
    await waitFor(() => expect(source.loaded).toBe(Hello));
    preloadPiece(source);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("falls back alone when its chunk fails, and tells the page", async () => {
    const source = pieceSource(flaky(1));
    const onLoadError = vi.fn();
    render(
      <div>
        <p>The page</p>
        <LazyPiece source={source} props={{ name: "Ada" }} onLoadError={onLoadError} />
      </div>,
    );
    await vi.waitFor(() => expect(onLoadError).toHaveBeenCalledTimes(1));
    // The page around it stays; the piece shows nothing.
    expect(screen.getByText("The page")).toBeTruthy();
    expect(screen.queryByText(/Hello/)).toBeNull();
  });

  it("imports again on the next mount, instead of keeping the failure for good", async () => {
    const load = flaky(1);
    const source = pieceSource(load);
    // The import fails with nothing mounted to catch it: the dialog was closed while it loaded.
    await expect(source.load()).rejects.toBeInstanceOf(PieceLoadError);
    // Opened again (the dialog, the badge of another page): a fresh import.
    render(<LazyPiece source={source} props={{ name: "Ada" }} />);
    expect(await screen.findByText("Hello Ada")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("offers a retry in the piece's place", async () => {
    const source = pieceSource(flaky(1));
    const user = userEvent.setup();
    render(
      <LazyPiece
        source={source}
        props={{ name: "Ada" }}
        failed={(retry) => (
          <button type="button" onClick={retry}>
            Try again
          </button>
        )}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Hello Ada")).toBeTruthy();
  });

  describe("whose file is gone after an update", () => {
    const reload = vi.fn();
    const location = window.location;
    const STALE = "Unable to preload CSS for http://kalzit.test/assets/Piece-1a2b.css";

    beforeEach(() => {
      sessionStorage.clear();
      reload.mockReset();
      Object.defineProperty(window, "location", {
        configurable: true,
        value: { ...location, reload },
      });
    });

    afterEach(() => {
      Object.defineProperty(window, "location", { configurable: true, value: location });
      sessionStorage.clear();
    });

    function renderStale(load: () => Promise<{ default: typeof Hello }>) {
      const source = pieceSource(load);
      render(
        <LazyPiece
          source={source}
          props={{ name: "Ada" }}
          failed={(retry) => (
            <button type="button" onClick={retry}>
              Try again
            </button>
          )}
        />,
      );
    }

    it("loads the page anew on retry, since importing the old file again cannot work", async () => {
      const load = vi.fn(async (): Promise<{ default: typeof Hello }> => {
        throw new Error(STALE);
      });
      renderStale(load);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(load).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem(RELOAD_MARK)).not.toBeNull();
      });

    it("imports again instead when such a reload was just done (no loop)", async () => {
      sessionStorage.setItem(RELOAD_MARK, String(Date.now()));
      let left = 1;
      const load = vi.fn(async () => {
        if (left > 0) {
          left -= 1;
          throw new Error(STALE);
        }
        return { default: Hello };
      });
      renderStale(load);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Hello Ada")).toBeTruthy();
      expect(reload).not.toHaveBeenCalled();
      });
  });

  it("leaves a piece that crashes while drawing to the page, not to the connection message", async () => {
    const source = pieceSource<Record<never, never>>(async () => ({ default: Broken }));
    const onLoadError = vi.fn();
    render(
      <PanelErrorBoundary resetKeys={[]}>
        <LazyPiece
          source={source}
          props={{}}
          onLoadError={onLoadError}
          failed={() => <p>Check the connection</p>}
        />
      </PanelErrorBoundary>,
    );
    // The page's own boundary has it; the piece neither says "connection" nor tells its caller.
    await vi.waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.queryByText("Check the connection")).toBeNull();
    expect(onLoadError).not.toHaveBeenCalled();
    expectConsoleOutput(/bug in the piece/);
  });

  it("keeps a drawn piece mounted when the source takes a fresh import for others", async () => {
    mounts = 0;
    const source = pieceSource<Record<never, never>>(async () => ({ default: Counted }));
    const view = render(<LazyPiece source={source} props={{}} />);
    await screen.findByText("Counted");
    expect(mounts).toBe(1);
    // The source started over, as for a mount that has nothing yet.
    source.loaded = undefined;
    view.rerender(<LazyPiece source={source} props={{}} />);
    await screen.findByText("Counted");
    expect(mounts).toBe(1);
  });

  it("marks a failed import as such, with what the import threw", async () => {
    const source = pieceSource(flaky(1));
    const failure = await source.load().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PieceLoadError);
    expect((failure as PieceLoadError).cause).toEqual(new Error("chunk gone"));
  });
});
