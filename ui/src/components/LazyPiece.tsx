import {
  type ComponentType,
  type ReactNode,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
} from "react";
import { isStaleBuildError, reloadForNewBuild } from "../lib/staleBuild";

/**
 * A piece of a page that loads on first use (a dialog, a badge, a section's body) and may fail
 * to: a deploy replaced its chunk, the network dropped. Without a boundary of its own such a
 * failure reaches the root error page and takes the whole page with it. Here the piece alone
 * falls back, the page is told, and the next attempt fetches again.
 *
 * A piece that has not arrived does not suspend: it is mounted when its import arrives. Through
 * React's `lazy` it would suspend, and React then holds what arrives back until 300 ms have
 * passed (`FALLBACK_THROTTLE_MS`), however fast the import was.
 *
 * Only a failed import is handled here. A piece that loaded and then fails to draw has a bug:
 * that error goes on to the page's own error handling, never read as a lost connection.
 */

type Loader<P> = () => Promise<{ default: ComponentType<P> }>;

/** The import of a piece failed; `cause` is what the import threw. */
export class PieceLoadError extends Error {
  constructor(cause: unknown) {
    super("a lazily loaded piece could not be imported", { cause });
    this.name = "PieceLoadError";
  }
}

/** Where a piece comes from. */
export interface PieceSource<P> {
  /** Imports it. Also called ahead of the first mount, on the intent to open it (`preload`). */
  load: Loader<P>;
  /** The component once an import of it has arrived; a mount draws it at once. */
  loaded: ComponentType<P> | undefined;
}

/**
 * Starts a piece's import before it is needed, for the handlers of what opens it (the pointer
 * over a button, its focus). A failure is left to the mount, which imports anew and says so.
 */
export function preloadPiece<P>(source: PieceSource<P>): void {
  if (source.loaded === undefined) {
    source.load().catch(() => undefined);
  }
}

/** The handlers of a button that opens a piece: its code loads as someone reaches for it. */
export function preloadOnIntent<P>(source: PieceSource<P>) {
  const preload = () => preloadPiece(source);
  return { onPointerEnter: preload, onPointerDown: preload, onFocus: preload };
}

/** Every piece named so far, for `loadAllPieces`. */
const PIECES: { load: () => Promise<unknown> }[] = [];

/** Names a piece once, at module level, as `lazy` does: `const DIALOG = pieceSource(() => import(...))`. */
export function pieceSource<P>(load: Loader<P>): PieceSource<P> {
  // A failed import is marked as such and not kept: the next mount imports anew.
  const again: Loader<P> = () =>
    load().then(
      (module) => {
        source.loaded = module.default;
        return module;
      },
      (error: unknown) => {
        throw new PieceLoadError(error);
      },
    );
  const source: PieceSource<P> = { load: again, loaded: undefined };
  PIECES.push(source);
  return source;
}

/**
 * Imports every piece named so far, and the pieces those name in turn. For tests, which load the
 * app's lazy code before they run (src/test/renderApp.tsx), so no test waits on an import.
 */
export async function loadAllPieces(): Promise<void> {
  let done = 0;
  while (done < PIECES.length) {
    const next = PIECES.slice(done);
    done = PIECES.length;
    await Promise.all(next.map((piece) => piece.load()));
  }
}

/**
 * Whether a piece has arrived, or failed to: for a page that shows what stands below the piece
 * only once its height is known. True from the start for a piece loaded before, and without one
 * (`null`: the page has no such piece now).
 */
export function usePieceSettled<P>(source: PieceSource<P> | null): boolean {
  const [arrived, setArrived] = useState<PieceSource<P> | null>(null);
  const settled = source === null || source.loaded !== undefined || arrived === source;
  useEffect(() => {
    if (settled) return;
    let live = true;
    const done = () => {
      if (live) setArrived(source);
    };
    source.load().then(done, done);
    return () => {
      live = false;
    };
  }, [source, settled]);
  return settled;
}

/**
 * Draws a lazily loaded piece once its import arrived. A failed import shows `failed` (or
 * nothing) in its place and never leaves the page; mounting the piece again, or `retry`, imports
 * it anew. Each mounted piece keeps what it drew, so one that fails or retries never remounts
 * another that is drawn from the same source.
 *
 * A piece whose file is gone after an update (a tab older than the server) never arrives by
 * importing it again: there `retry` loads the page anew for the new version, once
 * (lib/staleBuild.ts). The piece does not reload by itself, under the person's pointer; the
 * person asks for it.
 */
export function LazyPiece<P extends object>({
  source,
  props,
  pending = null,
  onLoadError,
  failed,
}: {
  source: PieceSource<P>;
  props: P;
  /** Shown while the piece loads; nothing when left out. */
  pending?: ReactNode;
  /** Told when the piece could not be imported, after it fell back. */
  onLoadError?: (error: unknown) => void;
  /** What takes the piece's place after a failed import; `retry` loads it again. Nothing when left out. */
  failed?: (retry: () => void) => ReactNode;
}) {
  // What this mount's import brought: the component, or why it failed; null while it is on its way.
  const [arrived, setArrived] = useState<{ Piece: ComponentType<P> } | { failure: unknown } | null>(
    () => (source.loaded === undefined ? null : { Piece: source.loaded }),
  );
  const tell = useEffectEvent((failure: unknown) => onLoadError?.(failure));
  const waiting = arrived === null;
  useLayoutEffect(() => {
    if (!waiting) return;
    let live = true;
    source.load().then(
      (module) => {
        if (live) setArrived({ Piece: module.default });
      },
      (error: unknown) => {
        if (!live) return;
        const failure = error instanceof PieceLoadError ? error.cause : error;
        setArrived({ failure });
        tell(failure);
      },
    );
    return () => {
      live = false;
    };
  }, [source, waiting]);
  if (arrived === null) {
    return pending;
  }
  if ("failure" in arrived) {
    const { failure } = arrived;
    const retry = () => {
      if (isStaleBuildError(failure) && reloadForNewBuild(failure)) {
        return;
      }
      setArrived(null);
    };
    return failed === undefined ? null : failed(retry);
  }
  const { Piece } = arrived;
  return (
    // For what suspends inside the piece; the piece itself never does.
    <Suspense fallback={pending}>
      <Piece {...props} />
    </Suspense>
  );
}
