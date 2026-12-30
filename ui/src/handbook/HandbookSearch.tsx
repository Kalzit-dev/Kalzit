import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Combobox, ComboboxField, ComboboxList, ComboboxPopup } from "../components/Combobox";
import { type ComboboxGroup, useCombobox } from "../components/useCombobox";
import { type Language, useI18n } from "../i18n/i18n";
import { setOverlay } from "../shell/overlay";
import { Keys } from "../shortcuts/Keys";
import { shortcutProps } from "../shortcuts/registry";
import { loadSearchIndex, pageBySlug, pageLabel, versionOf } from "./content";
import { type Hit, search } from "./search";
import "../shell/shellUx.css";
import "./handbook.css";

/**
 * The handbook's search (frame 6): a combobox over both languages, the language of the interface
 * first and the other below, marked. Before the first letter it offers what was read recently in
 * this session and three fixed ways in. Searching happens in the browser; the indexes load on the
 * first search.
 */

const RECENT_KEY = "kalzit.handbook.recent";
const FREQUENT = ["getting-started", "query-languages", "glossary"];
const OWN_LIMIT = 8;
const OTHER_LIMIT = 5;

export interface RecentEntry {
  slug: string;
  anchor: string;
}

export function readRecent(): RecentEntry[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is RecentEntry =>
        typeof entry?.slug === "string" && typeof entry?.anchor === "string",
    );
  } catch {
    return [];
  }
}

/** Remembers a page (and section) as read, for this session in this browser only. */
export function rememberRead(entry: RecentEntry): void {
  try {
    const rest = readRecent().filter((old) => old.slug !== entry.slug);
    sessionStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...rest].slice(0, 3)));
  } catch {
    // Storage may be blocked; the list stays empty then.
  }
}

interface Option {
  key: string;
  slug: string;
  anchor: string;
  /** Set when the option opens the page in the other language. */
  language: Language | undefined;
  page: string;
  section: string;
  /** The language's mark ("EN") on a hit in the other language. */
  mark?: string | undefined;
  hit?: Hit | undefined;
}

type Results =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "failed" }
  | { state: "done"; query: string; own: Hit[]; other: Hit[] };

export function HandbookSearch({
  inputRef,
  onShowContents,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** "Show the contents" when nothing is found. */
  onShowContents: () => void;
}) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>({ state: "idle" });
  const other: Language = language === "de" ? "en" : "de";

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === "") {
      setResults({ state: "idle" });
      return undefined;
    }
    let current = true;
    setResults((previous) => (previous.state === "done" ? previous : { state: "loading" }));
    Promise.all([loadSearchIndex(language), loadSearchIndex(other)]).then(
      ([ownIndex, otherIndex]) => {
        if (!current) return;
        const own = search(ownIndex, trimmed, OWN_LIMIT);
        // The other language adds what the own one does not have: pages only it has, and
        // sections found there by a word of that language.
        const seen = new Set(own.map((hit) => `${hit.entry.p}#${hit.entry.a}`));
        const otherHits = search(otherIndex, trimmed, OTHER_LIMIT * 3)
          .filter((hit) => !seen.has(`${hit.entry.p}#${hit.entry.a}`))
          .filter((hit) => {
            // A page in both languages is found under its own name already when the words match.
            const page = pageBySlug(hit.entry.p);
            return page === undefined || page.en.file !== page.de?.file;
          })
          .slice(0, OTHER_LIMIT);
        setResults({ state: "done", query: trimmed, own, other: otherHits });
      },
      () => {
        if (current) setResults({ state: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [query, language, other]);

  const optionOf = (hit: Hit, hitLanguage: Language | undefined): Option => ({
    key: `${hitLanguage ?? language}:${hit.entry.p}#${hit.entry.a}`,
    slug: hit.entry.p,
    anchor: hit.entry.a,
    language: hitLanguage,
    page: hit.entry.t,
    section: hit.entry.h === "" ? t("handbook.pageStart") : hit.entry.h,
    mark: hitLanguage === undefined ? undefined : t(`handbook.mark.${hitLanguage}`),
    hit,
  });

  const pageOption = (slug: string, anchor: string, prefix: string): Option | undefined => {
    const page = pageBySlug(slug);
    if (page === undefined) return undefined;
    const { version } = versionOf(page, language);
    const heading = version.headings.find((candidate) => candidate.id === anchor);
    return {
      key: `${prefix}:${slug}#${anchor}`,
      slug,
      anchor,
      language: undefined,
      page: pageLabel(page, language),
      section: heading?.text ?? "",
    };
  };

  const groups: ComboboxGroup<Option>[] = [];
  if (results.state === "done") {
    if (results.own.length > 0) {
      groups.push({
        key: "own",
        heading: t(`handbook.search.hits.${results.own.length === 1 ? "one" : "other"}`, {
          count: results.own.length,
        }),
        options: results.own.map((hit) => optionOf(hit, undefined)),
      });
    }
    if (results.other.length > 0) {
      const count = results.other.length === 1 ? "one" : "other";
      groups.push({
        key: "other",
        heading: t(`handbook.search.hitsIn.${other}.${count}`, { count: results.other.length }),
        options: results.other.map((hit) => optionOf(hit, other)),
      });
    }
  } else if (query.trim() === "") {
    const recent = readRecent()
      .map((entry) => pageOption(entry.slug, entry.anchor, "recent"))
      .filter((option): option is Option => option !== undefined);
    if (recent.length > 0) {
      groups.push({ key: "recent", heading: t("handbook.search.recent"), options: recent });
    }
    groups.push({
      key: "frequent",
      heading: t("handbook.search.frequent"),
      options: FREQUENT.map((slug) => pageOption(slug, "", "frequent")).filter(
        (option): option is Option => option !== undefined,
      ),
    });
  }
  const nothing = results.state === "done" && groups.length === 0;
  const total = results.state === "done" ? results.own.length + results.other.length : 0;

  function choose(option: Option) {
    setOpen(false);
    setQuery("");
    void navigate({
      to: "/handbook/$page",
      params: { page: option.slug },
      search: option.language === undefined ? {} : { lang: option.language },
      ...(option.anchor === "" ? {} : { hash: option.anchor }),
    });
  }

  const combobox = useCombobox({
    groups,
    onChoose: choose,
    search: query,
    open,
    onOpen: () => setOpen(true),
    onEscape:
      open || query !== ""
        ? () => {
            setOpen(false);
            setQuery("");
          }
        : undefined,
  });

  const announcement =
    results.state === "done"
      ? nothing
        ? t("handbook.search.none.title", { query: results.query })
        : t(`handbook.search.hits.${total === 1 ? "one" : "other"}`, { count: total })
      : "";

  return (
    <Combobox onLeave={() => setOpen(false)}>
      <ComboboxField
        combobox={combobox}
        ref={inputRef}
        label={t("handbook.search.label")}
        value={query}
        {...shortcutProps("handbook.search")}
        onValueChange={(value) => {
          setQuery(value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        end={
          <span className="hb-search__key keyboard-only" aria-hidden="true">
            <Keys id="handbook.search" />
          </span>
        }
      />
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      {open ? (
        <ComboboxPopup className="hb-search__popup">
          {results.state === "loading" ? (
            <p className="hb-search__state">{t("handbook.search.loading")}</p>
          ) : results.state === "failed" ? (
            <p className="hb-search__state">{t("handbook.stale.text")}</p>
          ) : null}
          {nothing && results.state === "done" ? (
            <div className="hb-search__none">
              <p className="hb-search__none-title">
                {t("handbook.search.none.title", { query: results.query })}
              </p>
              <p className="hb-search__state">{t("handbook.search.none.text")}</p>
              <div className="hb-search__ways">
                <Button
                  size="small"
                  onClick={() => {
                    setOpen(false);
                    onShowContents();
                  }}
                >
                  {t("handbook.search.none.contents")}
                </Button>
                <Button
                  size="small"
                  onClick={() => choose({ ...emptyOption, slug: "glossary", key: "glossary" })}
                >
                  {t("handbook.search.none.glossary")}
                </Button>
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => {
                    setOpen(false);
                    setOverlay("palette");
                  }}
                >
                  {t("handbook.search.none.kalzit")}
                </Button>
              </div>
            </div>
          ) : null}
          <ComboboxList
            combobox={combobox}
            label={t("handbook.search.results")}
            renderOption={(option) => (
              <>
                <span className="hb-search__where" lang={option.language}>
                  <span className="hb-search__page">{option.page}</span>
                  {option.section === "" ? null : (
                    <span className="hb-search__section">{option.section}</span>
                  )}
                  {option.mark === undefined ? null : (
                    <span className="hb-mark">{option.mark}</span>
                  )}
                </span>
                {option.hit?.snippet == null ? null : (
                  <span className="hb-search__snippet" lang={option.language}>
                    {option.hit.snippet.before}
                    {option.hit.snippet.match === "" ? null : (
                      <mark>{option.hit.snippet.match}</mark>
                    )}
                    {option.hit.snippet.after}
                  </span>
                )}
              </>
            )}
          />
          <p className="hb-search__keys keyboard-only" aria-hidden="true">
            <span>
              <Keys id="palette.move" /> {t("handbook.search.keys.select")}
            </span>
            <span>
              <Keys id="palette.run" /> {t("handbook.search.keys.open")}
            </span>
            <span>
              <Keys id="layer.close" /> {t("handbook.search.keys.close")}
            </span>
          </p>
        </ComboboxPopup>
      ) : null}
    </Combobox>
  );
}

const emptyOption: Option = {
  key: "",
  slug: "",
  anchor: "",
  language: undefined,
  page: "",
  section: "",
};
