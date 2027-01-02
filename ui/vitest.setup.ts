import { cleanup, configure, getConfig } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { DEFERRED_AREAS } from "./src/i18n/deferred";
import {
  getLanguage,
  loadAllLanguages,
  loadArea,
  setLanguage,
  whenAreasLoaded,
} from "./src/i18n/i18n";
import { setDefaultRegionalFormat, setRegionalFormat } from "./src/lib/regionalFormat";
import { setTimeZone, setWeekStart } from "./src/lib/timeSettings";
import { dismissToast } from "./src/lib/toasts";
import { resetInputModality } from "./src/shell/inputModality";
import { forgetPrimed } from "./src/shell/primedOrgs";
import { finishConsoleGuard, startConsoleGuard } from "./src/test/console";
import { finishDialogCloseGuard, startDialogCloseGuard } from "./src/test/dialogClose";
import { setTheme } from "./src/theme/theme";

// jsdom has no layout and reports scrollTo as "not implemented"; the router's scroll restoration
// calls it on every navigation, for the window and for the main area (the page's scroll container
// next to the sidebar). Scrolling has no observable effect without layout anyway.
window.scrollTo = () => undefined;
Element.prototype.scrollTo ??= () => undefined;

// Nor does it draw: what lets the browser draw first goes on at once (painted.test.ts tests the
// real one).
vi.mock("./src/lib/painted", () => ({ painted: () => Promise.resolve() }));

// A query that finds nothing throws an error with a print of the whole page in its message.
// `findBy*` and `waitFor` run their query again after every change of the page and keep only the
// last error, printed once more when they time out; every miss before that built a print that
// was thrown away. On a dashboard that was the larger part of a wait (measured: a third of the
// 20-panel budget test), and under load it pushed tests past their 5 s. While such a wait polls
// (Testing Library marks it with `_disableExpensiveErrorDiagnostics`), the error holds the
// message alone; the print is added when the wait gives up, from the page at that moment, and a
// query outside a wait still prints the page at once.
const printingElementError = getConfig().getElementError;
configure({
  getElementError: (message, container) => {
    const polling = (getConfig() as { _disableExpensiveErrorDiagnostics?: boolean })
      ._disableExpensiveErrorDiagnostics;
    if (polling === true) {
      const error = new Error(message ?? "");
      error.name = "TestingLibraryElementError";
      return error;
    }
    return printingElementError(message, container);
  },
});

// The browser's regional format is the UI language's own, as in a browser set to that language;
// tests of other formats choose one.
Object.defineProperty(window.navigator, "languages", {
  configurable: true,
  get: () => [getLanguage()],
});

// The app loads a language's catalog when it is first shown; tests switch languages at will and
// expect the texts at once, so both are loaded before any test runs.
await loadAllLanguages();
// The areas that load with their pages (deferred.ts) too.
await Promise.all(DEFERRED_AREAS.map(loadArea));
await whenAreasLoaded();

beforeEach(() => {
  startConsoleGuard();
  startDialogCloseGuard();
  setLanguage("en");
  setTheme("system");
  setTimeZone(null);
  setWeekStart(null);
  setRegionalFormat(null);
  setDefaultRegionalFormat(null);
  dismissToast();
  resetInputModality();
  // Every test is a new page load: the sidebar's data loads before its first frame again.
  forgetPrimed();
  // Setting the defaults above stores them; start every test with nothing remembered.
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  // Every guard runs, whatever an earlier one found; their findings fail the test together.
  const errors: unknown[] = [];
  const run = (step: () => void) => {
    try {
      step();
    } catch (error) {
      errors.push(error);
    }
  };
  // Before cleanup: the dialogs still open at the end of the test are checked too.
  run(finishDialogCloseGuard);
  cleanup();
  run(finishConsoleGuard);
  if (errors.length === 1) {
    throw errors[0];
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, errors.map(String).join("\n"));
  }
});
