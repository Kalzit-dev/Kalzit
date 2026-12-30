import { createBrowserHistory } from "@tanstack/react-router";

/**
 * A real browser history (jsdom's) with one page before `path`, so a test can press Back and the
 * router sees a popstate, as with the browser's or mouse's Back button. (The memory history does
 * not ask blockers about Back.) Call `destroy` at the end of the test.
 */
export function browserHistoryAt(before: string, path: string) {
  enter([before, path]);
  return started();
}

/** The same with pages on both sides: as after going back to the page `at` of `paths`. */
export async function browserHistoryAmong(paths: readonly string[], at: number) {
  enter(paths);
  await new Promise<void>((done) => {
    window.addEventListener("popstate", () => done(), { once: true });
    window.history.go(at - (paths.length - 1));
  });
  return started();
}

function enter(paths: readonly string[]) {
  paths.forEach((path, index) => {
    const state = { __TSR_index: index, __TSR_key: `page-${index}` };
    if (index === 0) {
      window.history.replaceState(state, "", path);
    } else {
      window.history.pushState(state, "", path);
    }
  });
}

function started() {
  const history = createBrowserHistory();
  return {
    history,
    destroy: () => {
      history.destroy();
      window.history.replaceState(null, "", "/");
    },
  };
}
