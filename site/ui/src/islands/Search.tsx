import {
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Dialog } from "../../../../ui/src/components/Dialog";
import { Icon } from "../../../../ui/src/components/Icon";
import { Kbd } from "../../../../ui/src/components/Kbd";
import { TextField } from "../../../../ui/src/components/TextField";
import { KitReady } from "./kit";
import { type Entry, grouped, type Kind, type Prepared, prepare, search } from "./searchMatch";

export interface SearchText {
  open: string;
  title: string;
  label: string;
  hint: string;
  loading: string;
  failed: string;
  none: string;
  overview: string;
  results: string;
  result: string;
  choose: string;
  enter: string;
  go: string;
  groups: Readonly<Record<Kind, string>>;
}

export interface SearchProps {
  locale: "en" | "de";
  text: SearchText;
  /** The address of the component overview, for "nothing found". */
  overview: string;
  /**
   * "header": the button in the header, which also listens for / and Ctrl+K on the whole page.
   * "page": a larger button in a page (the 404 page), without the keys.
   */
  variant: "header" | "page";
}

/** The index of each language, loaded once on the first opening and kept for the page's life. */
const indexes = new Map<string, Promise<Prepared[]>>();

function loadIndex(locale: string): Promise<Prepared[]> {
  let index = indexes.get(locale);
  if (index === undefined) {
    index = fetch(`/search.${locale}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`search index: ${response.status}`);
        return response.json() as Promise<Entry[]>;
      })
      .then(prepare);
    // A failed load may be tried again at the next opening.
    index.catch(() => indexes.delete(locale));
    indexes.set(locale, index);
  }
  return index;
}

/** Whether a key press happens while the person types somewhere. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * The search (board UiSite, frame 9): / or Ctrl+K opens it as the kit's dialog. The index loads
 * at the first opening. Results stand in groups; the chosen one has a quiet fill, and the arrow
 * keys move it while the focus stays in the field (a combobox with a listbox). Enter opens it.
 */
export function Search({ locale, text, overview, variant }: SearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<Prepared[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Before the button is painted: whoever sees it can use its shortcut.
  useLayoutEffect(() => {
    if (variant !== "header") return;
    function onKey(event: globalThis.KeyboardEvent) {
      const ctrlK =
        (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k";
      const slash =
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !typing(event.target);
      if (!ctrlK && !slash) return;
      // Ctrl+K is always the site's: the browser's own search never opens over the page.
      if (ctrlK) event.preventDefault();
      // Inside an open dialog the keys belong to the dialog's field; a second dialog never opens.
      if (document.querySelector("[role='dialog'], [role='alertdialog']") !== null) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant]);

  useEffect(() => {
    if (!open || index !== null) return;
    let alive = true;
    setFailed(false);
    loadIndex(locale).then(
      (loaded) => {
        if (alive) setIndex(loaded);
      },
      () => {
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [open, index, locale]);

  const hits = useMemo(() => (index === null ? [] : search(index, query)), [index, query]);
  // The groups, each with the place of its first option among all of them.
  const groups = useMemo(() => {
    let start = 0;
    return grouped(hits).map((group) => {
      const placed = { ...group, start };
      start += group.hits.length;
      return placed;
    });
  }, [hits]);
  // The order of the options on screen, group after group.
  const ordered = useMemo(() => groups.flatMap((group) => group.hits), [groups]);
  const chosen = Math.min(active, Math.max(ordered.length - 1, 0));
  const optionId = (at: number) => `${listId}-option-${at}`;

  function close() {
    setOpen(false);
    setQuery("");
    setActive(0);
  }

  function go(at: number) {
    const hit = ordered[at];
    if (hit !== undefined) window.location.assign(hit.entry.h);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (ordered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((chosen + 1) % ordered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((chosen - 1 + ordered.length) % ordered.length);
    } else if (event.key === "Home" && event.ctrlKey) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End" && event.ctrlKey) {
      event.preventDefault();
      setActive(ordered.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(chosen);
    }
  }

  // Keep the chosen option in view while the arrows move it.
  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(chosen))?.scrollIntoView({ block: "nearest" });
  });

  const trimmed = query.trim();
  let status = "";
  if (failed) status = text.failed;
  else if (index === null) status = text.loading;
  else if (trimmed !== "" && ordered.length === 0) status = text.none.replace("{query}", trimmed);
  else if (trimmed !== "")
    status =
      ordered.length === 1 ? text.result : text.results.replace("{count}", String(ordered.length));

  return (
    <KitReady>
      <button
        type="button"
        className={
          variant === "header" ? "s-search-button" : "s-button s-button--quiet s-search-page"
        }
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts={variant === "header" ? "/ Control+K" : undefined}
      >
        <Icon name="search" />
        <span className={variant === "header" ? "s-search-button__label" : undefined}>
          {variant === "header" ? text.open : text.label}
        </span>
        {variant === "header" && (
          <span className="s-search-button__key" aria-hidden="true">
            <Kbd>/</Kbd>
          </span>
        )}
      </button>
      {open && (
        <Dialog
          title={text.title}
          onClose={close}
          size="medium"
          className="s-search"
          initialFocus={inputRef}
          backGuard={false}
          escapeKeepsInput={false}
        >
          <TextField
            ref={inputRef}
            label={text.label}
            hint={text.hint}
            value={query}
            onValueChange={(value) => {
              setQuery(value);
              setActive(0);
            }}
            type="search"
            role="combobox"
            aria-expanded={ordered.length > 0}
            aria-controls={ordered.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={ordered.length > 0 ? optionId(chosen) : undefined}
            autoComplete="off"
            spellCheck={false}
            onKeyDown={onKeyDown}
          />
          <p className="s-search__status" role="status">
            {status}
          </p>
          {trimmed !== "" && index !== null && ordered.length === 0 && (
            <p className="s-search__none">
              <a href={overview}>{text.overview}</a>
            </p>
          )}
          {ordered.length > 0 && (
            <div id={listId} role="listbox" aria-label={text.title} className="s-search__list">
              {groups.map((group) => (
                // biome-ignore lint/a11y/useSemanticElements: a group of a listbox, not of a form
                <div key={group.kind} role="group" aria-labelledby={`${listId}-${group.kind}`}>
                  <div
                    id={`${listId}-${group.kind}`}
                    className="s-search__group"
                    role="presentation"
                  >
                    {text.groups[group.kind]}
                  </div>
                  {group.hits.map((hit, offset) => {
                    const mine = group.start + offset;
                    return (
                      // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the field (aria-activedescendant)
                      // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled on the field
                      <div
                        key={`${hit.entry.k}:${hit.entry.h}:${hit.entry.t}`}
                        id={optionId(mine)}
                        role="option"
                        aria-selected={mine === chosen}
                        className="s-search__option"
                        onClick={() => go(mine)}
                        onMouseMove={() => {
                          if (mine !== chosen) setActive(mine);
                        }}
                      >
                        <span className="s-search__title">
                          {hit.entry.t}
                          {hit.via !== null && <span className="s-search__via"> · {hit.via}</span>}
                        </span>
                        <span className="s-search__detail">{hit.entry.d}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          <p className="s-search__keys" aria-hidden="true">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {text.choose} <Kbd>{text.enter}</Kbd> {text.go}
          </p>
        </Dialog>
      )}
    </KitReady>
  );
}
