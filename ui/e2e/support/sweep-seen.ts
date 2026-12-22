import type { SweepBrowser } from "./sweep-mode";

/**
 * How the UI sweep decides what was looked at: when a page is opened once more, when a menu may
 * stay closed, and which results have to be there. Without a browser and without files, so the
 * decisions a green sweep rests on have unit tests (sweep-seen.test.ts).
 */

/**
 * Why a page did not open: the browser never began with it although the server answers others, the
 * server answers nobody, or the page itself hung or failed.
 */
export type Cause = "browser" | "server" | "page";

const CAUSES: Readonly<Record<Cause, string>> = {
  browser: "the browser never began with it, the server answered others",
  server: "the server gave no answer, to another client neither",
  page: "the page hung or failed",
};

/** A look that did not work out and was made again. */
export interface Retry {
  /** What was opened, for a sign-in; a page's own retries go without. */
  what?: string;
  kind: string;
  cause: Cause;
}

/** Whose fault it is, from what the page's log holds; `answers` is unknown when nobody asked. */
export function causeOf(began: boolean, answers: boolean | undefined): Cause {
  if (answers === false) return "server";
  return began ? "page" : "browser";
}

/** The looks a page gets before it counts as not looked at. */
export const LOOKS = 2;
/**
 * How often WebKit may lose a page before it counts as not looked at. On Linux it now and then
 * never begins with a document whose request the server answered, also with a bare server without
 * any Kalzit code (docs/quality/ui/glitch-triage-089.md, SW-16), about one view in fifty.
 */
export const WEBKIT_LOOKS = 5;

/** The looks a page gets that did not open for this cause. */
export const looksFor = (browser: SweepBrowser, cause: Cause): number =>
  browser === "webkit" && cause === "browser" ? WEBKIT_LOOKS : LOOKS;

export interface Line {
  text: string;
  at: string;
}

/** The summary's lines for what opened only on a later look, or not at all. */
export const retryLines = (page: string, at: string, retried: readonly Retry[]): Line[] =>
  retried.map(({ what, kind, cause }) => ({
    text: `${what ?? page}: ${CAUSES[cause]}: ${kind}`,
    at,
  }));

/** What `whyBlocked` (glitch-rules.spec.ts) answers. */
export type Blocked = "" | "off" | "covered";

export type MenuVerdict =
  | { kind: "press" }
  /** Something an earlier menu left behind may be in the way: judged on the page opened anew. */
  | { kind: "again" }
  /** `blocked`: nobody could open it, which is not applicable; else it was not looked at. */
  | { kind: "missed"; reason: string; blocked: boolean };

/**
 * What to do with a menu that may be out of reach. Only the page as it opens (`fresh`) tells, and
 * only a page that is a dialog (`ownDialog`) may cover its menus.
 */
export function judgeMenu(why: Blocked, fresh: boolean, ownDialog: boolean): MenuVerdict {
  if (why === "") return { kind: "press" };
  if (!fresh) return { kind: "again" };
  if (why === "off") return { kind: "missed", reason: "it is switched off here", blocked: true };
  return ownDialog
    ? { kind: "missed", reason: "the page's open dialog covers it", blocked: true }
    : { kind: "missed", reason: "a dialog that is not the page's own covers it", blocked: false };
}

/** The names of the list that `seen` does not hold, one line per part. */
export function absent(part: string, wanted: readonly string[], seen: ReadonlySet<string>): Line[] {
  return wanted
    .filter((name) => !seen.has(name))
    .map((name) => ({ text: `${name}: no result came`, at: part }));
}

/** What a guard has to have looked at: the names, and the widths each has to have a result for. */
export interface GuardList {
  names: readonly string[];
  /** A width of each run; none when the guard makes one run of all its widths. */
  runs: readonly number[];
}

/** What a guard has no result of. */
export function guardGaps(
  part: string,
  list: GuardList,
  results: readonly { page: string; widths: readonly number[] }[],
): Line[] {
  if (results.length === 0) return [{ text: "no page of this guard", at: part }];
  const names = (own: readonly { page: string }[]) => new Set(own.map((one) => one.page));
  if (list.runs.length === 0) return absent(part, list.names, names(results));
  return list.runs.flatMap((width) =>
    absent(
      `${part}, ${width} px`,
      list.names,
      names(results.filter((one) => one.widths.includes(width))),
    ),
  );
}
