// Runs as a classic, render-blocking script in the head of every page, before the stylesheets
// apply, so the chosen theme never flashes another one (board UiSite, frame 9). A file, not an
// inline script, for the CSP.
//
// The site keeps one choice, "kalzit-ui.theme": Light, Dark, High contrast or System (the default).
// A variant stored by an earlier version of the site counts as its side. It sets data-theme, data-light and data-dark on <html> exactly as Kalzit
// does, so the kit's tokens resolve in the live examples and in the kit components of the header.
// A live example (/example/<name>/) may carry its own choice in the address (?theme=night), which
// changes only that example; it follows the site's choice otherwise, also when it changes later.
//
// The kit's catalogs read the language from "kalzit.language" when they load; this site's storage
// is its own (another origin than any Kalzit server), so the page's language is put there first.
(() => {
  const KEY = "kalzit-ui.theme";
  const LIGHT = ["light", "paper", "calcite"];
  const DARK = ["dark", "graphite", "night"];
  const CHOICES = [...LIGHT, ...DARK, "contrast", "system"];
  const root = document.documentElement;
  const params = new URLSearchParams(window.location.search);
  const isExample = window.location.pathname.includes("/example/");

  const stored = () => {
    try {
      const value = window.localStorage.getItem(KEY);
      if (LIGHT.includes(value)) return "light";
      if (DARK.includes(value)) return "dark";
      return value === "contrast" ? "contrast" : "system";
    } catch {
      return "system";
    }
  };

  const apply = (choice) => {
    if (LIGHT.includes(choice)) {
      root.dataset.theme = "light";
      root.dataset.light = choice;
      root.dataset.dark = "dark";
    } else if (DARK.includes(choice)) {
      root.dataset.theme = "dark";
      root.dataset.light = "light";
      root.dataset.dark = choice;
    } else {
      root.dataset.theme = choice;
      root.dataset.light = "light";
      root.dataset.dark = "dark";
    }
    root.dataset.choice = choice;
  };

  // An example's own theme: from the address, or chosen later at the example (hold / release).
  let own = isExample && CHOICES.includes(params.get("theme")) ? params.get("theme") : null;
  apply(own ?? stored());

  if (isExample) {
    const lang = params.get("lang") === "de" ? "de" : "en";
    root.lang = lang;
    try {
      window.localStorage.setItem("kalzit.language", lang);
    } catch {
      // Storage blocked: the kit falls back to the browser's language for its own words.
    }
  } else {
    try {
      window.localStorage.setItem("kalzit.language", root.lang === "de" ? "de" : "en");
    } catch {
      // As above.
    }
  }

  // A choice made in another page or in the header reaches this page at once; an example with
  // its own choice keeps it.
  window.addEventListener("storage", (event) => {
    if (event.key === KEY && own === null) apply(stored());
  });
  const hold = (choice) => {
    if (!CHOICES.includes(choice)) return;
    own = choice;
    apply(choice);
  };
  const release = () => {
    own = null;
    apply(stored());
  };
  const isOwn = () => own !== null;
  window.kalzitUiTheme = { apply, stored, hold, release, isOwn, KEY, LIGHT, DARK, CHOICES };
})();
