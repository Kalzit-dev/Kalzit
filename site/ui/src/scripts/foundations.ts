/*
 * The foundations pages (board UiSite, frame 7). The values stand in the HTML; this script draws
 * them with the kit's tokens and adds what needs JavaScript: copying a name, the filters, the
 * sizes of the icons and "Play". The strict CSP allows no style attributes in the HTML, but
 * styles set from a script of the site's own origin are fine.
 */
import "./examples";

/* Controls that only work with JavaScript stand hidden in the HTML. */
for (const element of document.querySelectorAll<HTMLElement>("[data-needs-js]")) {
  element.hidden = false;
}

/* `data-css="property=value;property=value"`: a token on a property, such as font-size=var(--font-size-sm). */
for (const element of document.querySelectorAll<HTMLElement>("[data-css]")) {
  for (const pair of (element.dataset.css ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0) element.style.setProperty(pair.slice(0, at), pair.slice(at + 1));
  }
}

/* Colors worked out at build time: the fill, the text and the line of a swatch. */
for (const element of document.querySelectorAll<HTMLElement>(
  "[data-paint], [data-ink], [data-edge]",
)) {
  const { paint, ink, edge } = element.dataset;
  if (paint !== undefined) element.style.backgroundColor = paint;
  if (ink !== undefined) element.style.color = ink;
  if (edge !== undefined) element.style.borderColor = edge;
}

/* Copy: the text in data-copy-text, said once in the page's status line. */
const status = document.querySelector<HTMLElement>("[data-copy-status]");
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-copy-text]")) {
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyText ?? "");
    } catch {
      // No clipboard (an insecure address, a denied permission): the name stays to select.
      return;
    }
    if (status !== null) {
      status.textContent = "";
      // A fresh text in the next frame, so the same message is read again after a second copy.
      requestAnimationFrame(() => {
        status.textContent = button.dataset.copiedText ?? "";
      });
    }
  });
}

/** A row of toggle buttons where exactly one is pressed; calls back with the pressed one's value. */
function choice(
  buttons: readonly HTMLButtonElement[],
  key: string,
  onChange: (value: string) => void,
) {
  for (const button of buttons) {
    button.addEventListener("click", () => {
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
      onChange(button.dataset[key] ?? "");
    });
  }
}

/* Tokens: a search over name and comment, and the groups. */
const tokenFilter = document.querySelector<HTMLElement>("[data-token-filter]");
if (tokenFilter !== null) {
  const query = tokenFilter.querySelector<HTMLInputElement>("[data-token-query]");
  const count = tokenFilter.querySelector<HTMLElement>("[data-token-count]");
  const none = tokenFilter.querySelector<HTMLElement>("[data-token-none]");
  const sections = [...document.querySelectorAll<HTMLElement>("[data-token-section]")];
  const rows = [...document.querySelectorAll<HTMLElement>("[data-token-row]")];
  let group = "all";
  const apply = () => {
    const words = (query?.value ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const section of sections) {
      const inGroup = group === "all" || section.dataset.tokenSection === group;
      let visible = 0;
      for (const row of section.querySelectorAll<HTMLElement>("[data-token-row]")) {
        const text = row.dataset.search ?? "";
        const match = inGroup && words.every((word) => text.includes(word));
        row.hidden = !match;
        if (match) visible += 1;
      }
      section.hidden = visible === 0;
      shown += visible;
    }
    if (count !== null) {
      count.textContent = (count.dataset.template ?? "")
        .replace("{shown}", String(shown))
        .replace("{total}", String(rows.length));
    }
    if (none !== null) none.hidden = shown > 0;
  };
  query?.addEventListener("input", apply);
  choice(
    [...tokenFilter.querySelectorAll<HTMLButtonElement>("[data-token-group]")],
    "tokenGroup",
    (value) => {
      group = value;
      apply();
    },
  );
  apply();
}

/* Motion: "Play" moves the dot to the other end of its track, with the track's token. */
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-play-track]")) {
  button.addEventListener("click", () => {
    const track = document.getElementById(button.dataset.playTrack ?? "");
    if (track === null) return;
    track.dataset.at = track.dataset.at === "end" ? "start" : "end";
  });
}

/* Icons: search by name, the four sizes, and "Play" for the icons that move. */
const icons = document.querySelector<HTMLElement>("[data-icons]");
const iconFilter = document.querySelector<HTMLElement>("[data-icon-filter]");
if (icons !== null && iconFilter !== null) {
  const query = iconFilter.querySelector<HTMLInputElement>("[data-icon-query]");
  const none = iconFilter.querySelector<HTMLElement>("[data-icon-none]");
  const smallNote = iconFilter.querySelector<HTMLElement>("[data-icon-small-note]");
  const tiles = [...icons.querySelectorAll<HTMLElement>("[data-icon]")];
  const apply = () => {
    const words = (query?.value ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const small = icons.dataset.size === "12";
    let shown = 0;
    for (const tile of tiles) {
      const name = (tile.dataset.icon ?? "").toLowerCase();
      const match =
        words.every((word) => name.includes(word)) && (!small || tile.dataset.small === "true");
      tile.hidden = !match;
      if (match) shown += 1;
    }
    if (none !== null) none.hidden = shown > 0;
    if (smallNote !== null) smallNote.hidden = !small;
  };
  query?.addEventListener("input", apply);
  choice(
    [...iconFilter.querySelectorAll<HTMLButtonElement>("[data-icon-size]")],
    "iconSize",
    (size) => {
      icons.dataset.size = size;
      const attribute = size === "12" ? ' size="small"' : size === "24" ? ' size="xl"' : "";
      for (const tile of tiles) {
        const copy = tile.querySelector<HTMLButtonElement>("[data-icon-copy]");
        if (copy === null) continue;
        const code = `<Icon name="${tile.dataset.icon ?? ""}"${attribute} />`;
        const before = copy.dataset.copyText ?? "";
        copy.dataset.copyText = code;
        copy.dataset.copiedText = (copy.dataset.copiedText ?? "").replace(before, code);
        copy.setAttribute(
          "aria-label",
          (copy.getAttribute("aria-label") ?? "").replace(before, code),
        );
      }
      apply();
    },
  );
  // From the search: /foundations/icons/?icon=bell shows that icon.
  const asked = new URLSearchParams(window.location.search).get("icon");
  if (asked !== null && query !== null) {
    query.value = asked;
    apply();
  }

  for (const button of icons.querySelectorAll<HTMLButtonElement>("button[data-icon-play]")) {
    button.addEventListener("click", () => {
      const tile = button.closest<HTMLElement>("[data-icon]");
      for (const svg of tile?.querySelectorAll<SVGSVGElement>("svg[data-motion]") ?? []) {
        // Off and on in the next frame, so a second click plays it again.
        svg.removeAttribute("data-play");
        requestAnimationFrame(() => svg.setAttribute("data-play", ""));
      }
    });
  }
}
