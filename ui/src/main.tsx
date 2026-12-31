import "./styles/index.css";
// Applies the stored theme and language to <html> before the first render.
import "./theme/theme";
import "./appearance/look";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, createApp } from "./app/app";
import { dismissBootWhenRendered } from "./app/boot";
import { loadCodeWhenIdle } from "./app/idleCode";
import { loadInitialLanguage, loadLanguage } from "./i18n/i18n";
import { hasUnsavedChanges, installStaleBuildReload, watchLeaving } from "./lib/staleBuild";
import { removeRetiredPreferences } from "./lib/storage";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("index.html is missing the #root element");
}

removeRetiredPreferences();
const app = createApp();
// A tab opened before an update: a page whose code is gone loads the new version (lib/staleBuild.ts).
const stay = watchLeaving();
// A redirect replaces the address: only a way the person took means that they stayed.
app.router.history.subscribe(({ action }) => {
  if (action.type !== "REPLACE") stay();
});
installStaleBuildReload(() => app.router.state.isLoading && !hasUnsavedChanges(app.router.history));
const root = createRoot(container);
// The boot state of index.html stays over the page until the first page has rendered.
dismissBootWhenRendered(app.router);
loadCodeWhenIdle(app.router, app.queryClient);

function render() {
  root.render(
    <StrictMode>
      <App app={app} />
    </StrictMode>,
  );
}

// Only the language the page starts in is fetched (its own chunk); the first render waits for it,
// so no text ever shows as its key. Should that fetch fail, English is tried, and the page renders
// in any case rather than staying blank.
loadInitialLanguage()
  .catch(() => loadLanguage("en"))
  .then(render, render);
