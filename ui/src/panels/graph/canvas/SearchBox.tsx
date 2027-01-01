import { useEffect, useId, useRef } from "react";
import { ComboboxField, ComboboxList } from "../../../components/Combobox";
import { IconButton } from "../../../components/IconButton";
import { Tag } from "../../../components/Tag";
import { useCombobox } from "../../../components/useCombobox";
import { useI18n } from "../../../i18n/i18n";
import { isComposingKey } from "../../../lib/ime";
import { matchesShortcut } from "../../../shortcuts/registry";
import { SEARCH_LIST, type SearchHit, type SearchScope, snippet } from "./search";
import "./canvas.css";

export interface SearchBoxProps {
  query: string;
  onQuery: (query: string) => void;
  scope: SearchScope;
  onScope: (scope: SearchScope) => void;
  hits: readonly SearchHit[];
  /** The hit jumped to last; -1 before the first jump. */
  current: number;
  /** Jumps to a hit: selects it and moves the canvas there. */
  onJump: (index: number) => void;
  onClose: () => void;
  /** What a hit needs before it can be shown: it is hidden, or inside a closed group. */
  noteOf: (hit: SearchHit) => string | null;
  /** How many nodes the panel has loaded: what the search looks through. */
  nodes: number;
}

/**
 * The search on the canvas (Graph 0.8.1 board, frame 5): a field with the count and the two
 * arrows, the hits with the place they matched underlined (not colored), and three switches for
 * what is searched. The arrow keys mark a hit of the list, Enter or a click jumps to it; without
 * another mark Enter jumps to the next hit, Shift+Enter to the one before. Escape closes and leaves
 * the selection. It sees only what the panel has loaded.
 */
export function SearchBox({
  query,
  onQuery,
  scope,
  onScope,
  hits,
  current,
  onJump,
  onClose,
  noteOf,
  nodes,
}: SearchBoxProps) {
  const { t, language } = useI18n();
  const number = new Intl.NumberFormat(language);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const searched = query.trim() !== "";
  const step = (by: 1 | -1) => {
    if (hits.length === 0) return;
    onJump(
      ((((current < 0 && by < 0 ? 0 : current) + by) % hits.length) + hits.length) % hits.length,
    );
  };
  const countText = !searched
    ? ""
    : hits.length === 0
      ? t("graphCanvas.search.none")
      : current < 0
        ? t("graphCanvas.search.hits", { count: number.format(hits.length) })
        : t("graphCanvas.search.position", {
            at: number.format(current + 1),
            count: number.format(hits.length),
          });
  const toggle = (name: keyof SearchScope) => onScope({ ...scope, [name]: !scope[name] });
  const listed = searched ? hits.slice(0, SEARCH_LIST) : [];
  const at = listed[current];
  const combobox = useCombobox({
    groups: [
      { key: "hits", options: listed.map((hit, index) => ({ key: keyOf(hit), hit, index })) },
    ],
    onChoose: ({ index }) => onJump(index),
    // After a jump the mark stands on the hit the canvas shows.
    search: `${current} ${query}`,
    open: listed.length > 0,
    // The first hit before the first jump; none where the canvas is past the end of the list.
    start: at !== undefined ? keyOf(at) : current < 0 ? undefined : null,
  });
  // A jump selects, moves the canvas and shows what was hidden, so the arrow keys only mark.
  const marked = combobox.active;
  return (
    // biome-ignore lint/a11y/useSemanticElements: older browsers do not know <search> and would name nothing
    <div className="graph-search" role="search" aria-label={t("graphCanvas.search.label")}>
      <div className="graph-search__field">
        <ComboboxField
          combobox={combobox}
          className="graph-search__input"
          ref={inputRef}
          id={inputId}
          label={t("graphCanvas.search.label")}
          placeholder={t("graphCanvas.search.placeholder")}
          value={query}
          onValueChange={onQuery}
          onKeyDown={(event) => {
            if (isComposingKey(event)) return;
            // The field's keys stay in the field: no letter reaches the canvas shortcuts.
            event.stopPropagation();
            // All hits in turn, also the ones past the end of the list.
            const next = matchesShortcut("graph.searchNext", event);
            if (next && marked !== undefined && marked.index !== current) {
              event.preventDefault();
              onJump(marked.index);
            } else if (next || matchesShortcut("graph.searchPrevious", event)) {
              event.preventDefault();
              step(next ? 1 : -1);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <output className="graph-search__count" htmlFor={inputId}>
          {countText}
        </output>
        <IconButton
          icon="chevronUp"
          label={t("graphCanvas.search.previous")}
          shortcut="graph.searchPrevious"
          disabled={hits.length === 0}
          onClick={() => step(-1)}
        />
        <IconButton
          icon="chevronDown"
          label={t("graphCanvas.search.next")}
          shortcut="graph.searchNext"
          disabled={hits.length === 0}
          onClick={() => step(1)}
        />
        <IconButton icon="close" label={t("graphCanvas.search.close")} onClick={onClose} />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: three toggle buttons, not a field set */}
      <div className="graph-search__scope" role="group" aria-label={t("graphCanvas.search.scope")}>
        {(["captions", "properties", "edges"] as const).map((name) => (
          <Tag key={name} selected={scope[name]} onToggle={() => toggle(name)}>
            {t(`graphCanvas.search.scope.${name}`)}
          </Tag>
        ))}
      </div>
      {!searched ? null : hits.length === 0 ? (
        <p className="graph-search__note">
          {t("graphCanvas.search.nothing", { count: number.format(nodes) })}
        </p>
      ) : (
        <>
          <ComboboxList
            combobox={combobox}
            label={t("graphCanvas.search.label")}
            renderOption={({ hit }) => {
              const part = snippet(hit);
              const note = noteOf(hit);
              return (
                <>
                  <span className="graph-search__name">
                    {hit.property === null ? <Marked part={part} /> : hit.caption}
                  </span>
                  <span className="graph-search__where">
                    {hit.label === "" ? t("graph.cluster.unlabelled") : hit.label}
                    {hit.property === null ? null : (
                      <>
                        {" · "}
                        {hit.property}
                        {": "}
                        <Marked part={part} />
                      </>
                    )}
                    {note === null ? null : ` · ${note}`}
                  </span>
                </>
              );
            }}
          />
          {hits.length > SEARCH_LIST ? (
            <p className="graph-search__note">
              {t("graphCanvas.search.listed", {
                shown: number.format(SEARCH_LIST),
                count: number.format(hits.length),
              })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** What tells a hit apart: its node or edge. */
const keyOf = (hit: SearchHit) => `${hit.kind}:${hit.index}`;

/** A hit's text with the place it matched underlined. */
function Marked({ part }: { part: ReturnType<typeof snippet> }) {
  return (
    <>
      {part.cutBefore ? "… " : ""}
      {part.before}
      <mark className="graph-search__mark">{part.match}</mark>
      {part.after}
      {part.cutAfter ? " …" : ""}
    </>
  );
}
