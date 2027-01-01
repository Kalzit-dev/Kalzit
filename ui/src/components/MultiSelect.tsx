import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";
import { useFloatingMenu } from "../shell/useFloatingMenu";
import { useMenuButton } from "../shell/useMenuButton";
import { usePhone } from "../styles/breakpoints";
import { controlId, useFieldControl } from "./Field";
import { Icon } from "./Icon";
import { MenuHeading, MenuItem, MenuSeparator } from "./Menu";
import { useEllipsisTitle } from "./useEllipsisTitle";
import "./select.css";
import "./multiSelect.css";

/** More options than this get a search field in the menu. */
const SEARCH_FROM = 8;
/** From this many options on, the menu is a sheet from the bottom edge on a phone, as a select's. */
const SHEET_FROM = 8;

/** A text as the search compares it: whatever the case, and however its accents are stored. */
const folded = (text: string) => text.normalize("NFC").toLocaleLowerCase();

export interface MultiSelectOption {
  value: string;
  label: string;
  /** A mark before the label (a source's `SourceMark`), decorative. */
  leading?: ReactNode;
  /** A quiet word at the end of the entry: what kind of thing it is. */
  detail?: ReactNode;
  /**
   * Why it cannot be chosen, in a line under the label. The entry stays in the arrow-key order, so
   * the reason is read out; one that is chosen already can still be taken away.
   */
  disabledReason?: string | undefined;
}

/**
 * What the control shows for the chosen values: "All", "North", or "North, East +2". When the
 * list is cut short the chosen values are not all there is, so "All" is never claimed and a pick
 * of every listed value reads as a count.
 */
export function multiSelectSummary(
  value: readonly string[],
  options: readonly MultiSelectOption[],
  truncated: boolean,
  text: {
    all: string;
    none: string;
    more: (count: number) => string;
    count: (count: number) => string;
  },
  allValue?: string,
): string {
  if (value.length === 0) {
    return text.none;
  }
  if (allValue !== undefined && value.includes(allValue)) {
    return text.all;
  }
  const chosen = new Set(value);
  if (options.length > 1 && options.every((o) => chosen.has(o.value))) {
    // Only when it is exactly the options: a value the list no longer has is not "all".
    return truncated || chosen.size > options.length ? text.count(value.length) : text.all;
  }
  const shown = value
    .slice(0, 2)
    .map((v) => options.find((o) => o.value === v)?.label ?? v)
    .join(", ");
  return value.length > 2 ? `${shown} ${text.more(value.length - 2)}` : shown;
}

export interface MultiSelectProps {
  /** The control's id, for a label outside; inside a `Field` it is the field's. */
  id?: string | undefined;
  /** What is chosen ("Region"): with the summary the control's name, and the menu's. */
  label: string;
  /** The values that are chosen. */
  value: readonly string[];
  /** The chosen values in the options' order; values the options no longer list come first. */
  onChange: (value: string[]) => void;
  /** What can be chosen, in the order it stands in. */
  options: readonly MultiSelectOption[];
  /** There are more values than `options` lists: "All" is not claimed, nothing selects them all. */
  truncated?: boolean;
  /** An entry of its own that stands for every value; chosen, it is the only value. */
  all?: { value: string; label: string } | undefined;
  /** Values outside the list may be typed into the search and used. */
  allowCustom?: boolean;
  /**
   * `field`: the look of the kit's `Select`, for forms. `inline`: no frame, for a box that already
   * has one around the label and the control (a dashboard's variables).
   */
  appearance?: "field" | "inline";
  /**
   * At most this many values: then the others cannot be chosen, and `maxHint` says so. `all` is
   * offered only while the list has no more than that.
   */
  max?: number | undefined;
  /** The sentence for it ("At most 5 sources."), announced when the number is reached. */
  maxHint?: string | undefined;
  /** What the control shows, where the usual words do not fit ("2 sources"). */
  summary?: string | undefined;
  /** With nothing to choose (one entry, and it is chosen) it is that entry as text. */
  soleAsText?: boolean;
  /** The id of a text outside that describes it (a hint, an error). */
  describedBy?: string | undefined;
  /** It cannot be opened now. */
  disabled?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The button, to bring the focus back to it. */
  ref?: Ref<HTMLButtonElement> | undefined;
}

/**
 * Several values out of a list: a button with a summary that opens a menu of checkboxes, with
 * "Select all" (or an entry of its own for all), "None" and, for a long list, a search that has
 * the focus on opening. With typed values allowed, a search that matches no value offers to use
 * it. The menu stays open while values are toggled; Escape closes it and returns focus to the
 * button. On a phone a long list is a sheet from below. A few choices that fit the form are
 * `Checkbox`es in a `FieldGroup`.
 */
export function MultiSelect({
  id,
  label,
  value,
  onChange,
  options,
  truncated = false,
  all,
  allowCustom = false,
  appearance = "field",
  max,
  maxHint,
  summary: ownSummary,
  soleAsText = false,
  describedBy,
  disabled = false,
  className,
  ref,
}: MultiSelectProps) {
  const { t } = useI18n();
  const field = useFieldControl();
  const [query, setQuery] = useState("");
  // Values outside the options that were chosen since the menu opened: they keep their row until
  // it closes, so one unticked by mistake can be ticked again and the focus stays on it.
  const [kept, setKept] = useState<readonly string[]>([]);
  const listed = new Set(options.map((o) => o.value));
  const isOutside = (v: string) => v !== all?.value && !listed.has(v);
  const menu = useMenuButton({
    // A menu starts without a search, and with a row for each chosen value.
    onOpen: () => {
      setQuery("");
      setKept(value.filter(isOutside));
    },
  });
  const { open, anchorRef, buttonRef, menuRef, menuId } = menu;
  const requiredId = useId();
  const searchRef = useRef<HTMLInputElement>(null);

  // Values the options no longer list (a stored value, a value set by a click) stay choosable.
  const allChosen = all !== undefined && value.includes(all.value);
  const chosen = new Set(value);
  const entries: MultiSelectOption[] = [
    ...[...new Set([...kept, ...value])].filter(isOutside).map((v) => ({ value: v, label: v })),
    ...options,
  ];
  const searchable = entries.length > SEARCH_FROM || allowCustom;
  const sheet = usePhone() && entries.length >= SHEET_FROM;
  const needle = folded(query.trim());
  const shown =
    needle === ""
      ? entries
      : entries.filter((o) => folded(o.label).includes(needle) || folded(o.value).includes(needle));
  const usualSummary = multiSelectSummary(
    value,
    options,
    truncated,
    {
      all: all?.label ?? t("common.multiSelect.all"),
      none: t("common.multiSelect.none"),
      more: (count) => t("common.multiSelect.more", { count }),
      count: (count) => t("common.multiSelect.count", { count }),
    },
    all?.value,
  );
  const summary = ownSummary ?? usualSummary;
  // "All" is one value that stands for many: it does not count, and choosing one leaves it.
  const full = max !== undefined && !allChosen && value.length >= max;
  const allFits = max === undefined || (!truncated && options.length <= max);
  /** What "Select all" would choose: what can be chosen, and what is chosen already. */
  const choosable = (list: readonly MultiSelectOption[]) =>
    list.filter((o) => o.disabledReason === undefined || chosen.has(o.value)).map((o) => o.value);
  const everything =
    needle === "" ? choosable(options) : [...new Set([...value, ...choosable(shown)])];
  const tooMany = max !== undefined && everything.length > max;
  // The mark of the one value chosen stands before its name.
  const only = value.length === 1 ? options.find((o) => o.value === value[0]) : undefined;

  // A typed value that no entry has yet, offered as an entry of its own.
  const typed = query.trim();
  const offerTyped =
    allowCustom && !full && typed !== "" && !entries.some((o) => o.value === typed);

  /** Passes values on in the options' order, not the order of clicking. */
  function pass(next: readonly string[]) {
    const order = new Map(entries.map((o, index) => [o.value, index]));
    onChange([...next].sort((a, b) => (order.get(a) ?? -1) - (order.get(b) ?? -1)));
  }

  function toggle(toggled: string) {
    if (isOutside(toggled)) {
      setKept((current) => (current.includes(toggled) ? current : [...current, toggled]));
    }
    // Choosing a value leaves "All"; it is a choice of its own, not one more value.
    const others = value.filter((v) => v !== all?.value && v !== toggled);
    pass(chosen.has(toggled) ? others : [...others, toggled]);
  }

  function takeTyped() {
    toggle(typed);
    setQuery("");
    // The entry for the typed value goes with the text; the next one can be typed right away.
    searchRef.current?.focus();
  }

  /** Exactly the options; while searching, the matches on top of what is chosen. */
  function selectAll() {
    if (needle === "") {
      onChange(everything);
    } else {
      pass(everything);
    }
  }

  // Placed next to the button, closed on resize or scroll; Tab leaves it back at the button.
  const floatingKeyDown = useFloatingMenu(menu, sheet ? "sheet" : "below");
  const cutSummary = useEllipsisTitle<HTMLSpanElement>(summary);

  useImperativeHandle(ref, () => buttonRef.current as HTMLButtonElement);

  // Why the list is empty: nothing there, no match, or none in the part that is loaded.
  const nothing =
    shown.length > 0
      ? null
      : t(
          entries.length === 0
            ? "common.multiSelect.empty"
            : truncated
              ? "common.multiSelect.noMatchesLoaded"
              : "common.multiSelect.noMatches",
        );
  const required = field?.["aria-required"] === true;

  // Opening a searchable menu puts the focus in the search; Down leads on to the entries. A list
  // that arrives later and brings the search with it leaves the focus on the entry it is on.
  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    const onEntry = document.activeElement?.closest('[role="menu"]') != null;
    if (open && searchable && (opening || !onEntry)) {
      searchRef.current?.focus();
    }
  }, [open, searchable]);

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Home, End and Up stay the field's: the caret moves, the menu's entries are not skipped to.
    if (event.key === "Home" || event.key === "End" || event.key === "ArrowUp") {
      event.stopPropagation();
    }
    // Enter uses a typed value where typed values are allowed.
    if (event.key === "Enter" && offerTyped && !isComposingKey(event)) {
      event.preventDefault();
      takeTyped();
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Up from the first entry goes back to the search.
    if (event.key === "ArrowUp" && searchable) {
      const first = menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]');
      if (first !== null && document.activeElement === first) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
    }
    floatingKeyDown(event);
  }

  // One look or the other, never both on the button.
  const framed = appearance === "field";
  const look = framed ? { className: "select" } : { className: "multi-select__button" };
  const root = ["multi-select", `multi-select--${appearance}`, className ?? null]
    .filter((name) => name !== null)
    .join(" ");
  const mark =
    only?.leading === undefined ? null : (
      <span className="multi-select__leading">{only.leading}</span>
    );
  if (soleAsText && only !== undefined && options.length === 1 && !truncated && !allowCustom) {
    // An `output` can be labelled: a Field's label and hint belong to it as to any control.
    return (
      <output
        id={controlId(field, id)}
        className={`${root} multi-select--sole`}
        aria-live="off"
        aria-describedby={
          [field?.["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined
        }
      >
        {field === null ? <span className="visually-hidden">{`${label}: `}</span> : null}
        {mark}
        <span className="multi-select__summary">{summary}</span>
      </output>
    );
  }
  return (
    <div className={root} ref={anchorRef}>
      <button
        ref={buttonRef}
        id={controlId(field, id)}
        type="button"
        {...look}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("common.multiSelect.value", { label, value: summary })}
        aria-describedby={
          [required ? requiredId : null, field?.["aria-describedby"], describedBy]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onClick={menu.toggle}
        onKeyDown={menu.onButtonKeyDown}
      >
        {mark}
        <span ref={cutSummary.ref} className="multi-select__summary" title={cutSummary.title}>
          {summary}
        </span>
        {framed ? null : <Icon name="chevronDown" className="multi-select__chevron" />}
      </button>
      {required ? (
        <span id={requiredId} hidden>
          {t("common.multiSelect.required")}
        </span>
      ) : null}
      {open
        ? createPortal(
            // biome-ignore lint/a11y/useSemanticElements: a popup of a search and a menu, not a field set
            <div
              ref={menuRef}
              role="group"
              aria-label={label}
              className="menu multi-select__menu"
              data-layout="popup"
              data-select-popup=""
              data-sheet={sheet ? "" : undefined}
              onKeyDown={onMenuKeyDown}
              // A click in the menu is the menu's, not a click outside that closes it.
              onPointerDown={(event) => event.stopPropagation()}
            >
              {searchable ? (
                <input
                  ref={searchRef}
                  type="search"
                  className="input multi-select__search"
                  value={query}
                  placeholder={t("common.multiSelect.search")}
                  aria-label={t("common.multiSelect.search")}
                  // A search typed here is not input a surrounding dialog has to keep.
                  onInput={(event) => event.stopPropagation()}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={onSearchKeyDown}
                />
              ) : null}
              {/* What the search finds, for a screen reader; the menu itself says nothing. */}
              <p className="visually-hidden" role="status">
                {needle === ""
                  ? ""
                  : (nothing ?? t("common.multiSelect.matches", { count: shown.length }))}
              </p>
              {max === undefined || maxHint === undefined ? null : (
                <p className={full ? "multi-select__hint" : "visually-hidden"} role="status">
                  {full ? maxHint : ""}
                </p>
              )}
              <div id={menuId} role="menu" aria-label={label} className="multi-select__options">
                {/* biome-ignore lint/a11y/useSemanticElements: a group of menu items, not a field set */}
                <div role="group" aria-label={t("common.multiSelect.quick")}>
                  {all !== undefined ? (
                    allFits || allChosen ? (
                      <MenuItem
                        kind="checkbox"
                        checked={allChosen}
                        label={all.label}
                        onSelect={() => onChange(allChosen ? [] : [all.value])}
                      />
                    ) : null
                  ) : truncated || tooMany || nothing !== null ? null : (
                    <MenuItem
                      label={t(
                        needle === ""
                          ? "common.multiSelect.selectAll"
                          : "common.multiSelect.selectMatches",
                      )}
                      onSelect={selectAll}
                    />
                  )}
                  <MenuItem label={t("common.multiSelect.clear")} onSelect={() => onChange([])} />
                </div>
                <MenuSeparator />
                {/* biome-ignore lint/a11y/useSemanticElements: a group of menu items, not a field set */}
                <div role="group" aria-label={label}>
                  {offerTyped ? (
                    <MenuItem
                      label={t("common.multiSelect.useTyped", { value: typed })}
                      onSelect={takeTyped}
                    />
                  ) : null}
                  {nothing !== null && !offerTyped ? (
                    <MenuHeading>{nothing}</MenuHeading>
                  ) : (
                    shown.map((option) => {
                      const on = chosen.has(option.value);
                      const off = !on && option.disabledReason !== undefined;
                      return (
                        <MenuItem
                          key={option.value}
                          kind="checkbox"
                          checked={on}
                          label={
                            option.leading === undefined ? (
                              option.label
                            ) : (
                              <span className="multi-select__entry">
                                {option.leading}
                                <span>{option.label}</span>
                              </span>
                            )
                          }
                          note={option.detail}
                          description={
                            !off ? undefined : option.leading === undefined ? (
                              option.disabledReason
                            ) : (
                              <span className="multi-select__reason">{option.disabledReason}</span>
                            )
                          }
                          disabled={off || (full && !on)}
                          reason={full && !on && !off ? maxHint : undefined}
                          onSelect={() => toggle(option.value)}
                        />
                      );
                    })
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
