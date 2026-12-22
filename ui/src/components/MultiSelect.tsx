import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";
import { useFloatingMenu } from "../shell/useFloatingMenu";
import { useMenuButton } from "../shell/useMenuButton";
import { controlId, useFieldControl } from "./Field";
import { Icon } from "./Icon";
import { MenuHeading, MenuItem, MenuSeparator } from "./Menu";
import "./select.css";
import "./multiSelect.css";

/** More options than this get a search field in the menu. */
const SEARCH_FROM = 8;

export interface MultiSelectOption {
  value: string;
  label: string;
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
  const labels = value.map((v) => options.find((o) => o.value === v)?.label ?? v);
  if (options.length > 1 && options.every((o) => value.includes(o.value))) {
    return truncated ? text.count(value.length) : text.all;
  }
  const shown = labels.slice(0, 2).join(", ");
  return labels.length > 2 ? `${shown} ${text.more(labels.length - 2)}` : shown;
}

export interface MultiSelectProps {
  /** The control's id, for a label outside; inside a `Field` it is the field's. */
  id?: string | undefined;
  /** What is chosen ("Region"): with the summary the control's name, and the menu's. */
  label: string;
  value: readonly string[];
  /** The chosen values in the options' order; values the options no longer list come first. */
  onChange: (value: string[]) => void;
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
  describedBy?: string | undefined;
  disabled?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}

/**
 * Several values out of a list: a button with a summary that opens a menu of checkboxes, with
 * "Select all" (or an entry of its own for all), "None" and, for a long list, a search that has
 * the focus on opening. With typed values allowed, a search that matches no value offers to use
 * it. The menu stays open while values are toggled; Escape closes it and returns focus to the
 * button. A few choices that fit the form are `Checkbox`es in a `FieldGroup`.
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
  describedBy,
  disabled = false,
  className,
}: MultiSelectProps) {
  const { t } = useI18n();
  const field = useFieldControl();
  const menu = useMenuButton();
  const { open, anchorRef, buttonRef, menuRef, menuId } = menu;
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // Values the options no longer list (a stored value, a value set by a click) stay choosable.
  const allChosen = all !== undefined && value.includes(all.value);
  const listed = new Set(options.map((o) => o.value));
  const entries: MultiSelectOption[] = [
    ...value.filter((v) => v !== all?.value && !listed.has(v)).map((v) => ({ value: v, label: v })),
    ...options,
  ];
  const searchable = entries.length > SEARCH_FROM || allowCustom;
  const needle = query.trim().toLowerCase();
  const shown =
    needle === ""
      ? entries
      : entries.filter(
          (o) => o.label.toLowerCase().includes(needle) || o.value.toLowerCase().includes(needle),
        );
  const summary = multiSelectSummary(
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

  // A typed value that no entry has yet, offered as an entry of its own.
  const typed = query.trim();
  const offerTyped = allowCustom && typed !== "" && !entries.some((o) => o.value === typed);

  function toggle(toggled: string) {
    // Choosing a value leaves "All"; it is a choice of its own, not one more value.
    const chosen = value.filter((v) => v !== all?.value);
    const next = chosen.includes(toggled)
      ? chosen.filter((v) => v !== toggled)
      : [...chosen, toggled];
    // Keep the options' order, not the order of clicking.
    const order = entries.map((o) => o.value);
    onChange(next.sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  }

  function takeTyped() {
    toggle(typed);
    setQuery("");
  }

  // Placed next to the button, closed on resize or scroll; Tab leaves it back at the button.
  const floatingKeyDown = useFloatingMenu(menu);

  // Opening a searchable menu puts the focus in the search; Down leads on to the entries.
  useEffect(() => {
    if (open && searchable) {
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
          [field?.["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined
        }
        onClick={() => {
          setQuery("");
          menu.toggle();
        }}
        onKeyDown={menu.onButtonKeyDown}
      >
        <span className="multi-select__summary">{summary}</span>
        {framed ? null : <Icon name="chevronDown" className="multi-select__chevron" />}
      </button>
      {open
        ? createPortal(
            // biome-ignore lint/a11y/useSemanticElements: a popup of a search and a menu, not a field set
            <div
              ref={menuRef}
              role="group"
              aria-label={label}
              className="menu multi-select__menu"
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
              <div id={menuId} role="menu" aria-label={label} className="multi-select__options">
                {/* biome-ignore lint/a11y/useSemanticElements: a group of menu items, not a field set */}
                <div role="group" aria-label={t("common.multiSelect.quick")}>
                  {all !== undefined ? (
                    <MenuItem
                      kind="checkbox"
                      checked={allChosen}
                      label={all.label}
                      onSelect={() => onChange(allChosen ? [] : [all.value])}
                    />
                  ) : truncated ? null : (
                    <MenuItem
                      label={t("common.multiSelect.selectAll")}
                      onSelect={() => onChange(options.map((o) => o.value))}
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
                  {shown.length === 0 && !offerTyped ? (
                    <MenuHeading>
                      {t(
                        entries.length === 0
                          ? "common.multiSelect.empty"
                          : "common.multiSelect.noMatches",
                      )}
                    </MenuHeading>
                  ) : (
                    shown.map((option) => (
                      <MenuItem
                        key={option.value}
                        kind="checkbox"
                        checked={value.includes(option.value)}
                        label={option.label}
                        onSelect={() => toggle(option.value)}
                      />
                    ))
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
