import type { KeyboardEventHandler, ReactNode, Ref } from "react";
import { useId } from "react";
import { Input, type InputProps } from "./Field";
import { Icon } from "./Icon";
import { SearchClear } from "./SearchClear";
import type { ComboboxOption, ComboboxState } from "./useCombobox";
import "./combobox.css";

/*
 * A search field with its list (the ARIA combobox): `useCombobox` holds the state and the keys,
 * `ComboboxField` is the field, `ComboboxList` the entries. The list stands under the field in a
 * dialog or a pane, or in a `ComboboxPopup` over the page, both inside a `Combobox`.
 */

/** The box around a field and its popup: the popup is placed against it. */
export function Combobox({
  className,
  onLeave,
  children,
}: {
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The focus left the field and its popup: the place to close it. */
  onLeave?: (() => void) | undefined;
  /** The `ComboboxField` and its `ComboboxPopup`. */
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notices that the focus left.
    <div
      className={className === undefined ? "combobox" : `combobox ${className}`}
      onBlur={
        onLeave === undefined
          ? undefined
          : (event) => {
              // The popup's own buttons keep it open.
              if (!event.currentTarget.contains(event.relatedTarget)) onLeave();
            }
      }
    >
      {children}
    </div>
  );
}

export interface ComboboxFieldProps<T extends ComboboxOption>
  extends Omit<InputProps, "value" | "onChange" | "onKeyDown" | "standalone" | "mono" | "type"> {
  /** What `useCombobox` returned. */
  combobox: ComboboxState<T>;
  /** What it searches ("Search the handbook"): its name, also the placeholder unless one is given. */
  label: string;
  /** What is typed. */
  value: string;
  /** Something else was typed. */
  onValueChange: (value: string) => void;
  /**
   * How many entries were found ("3 steps found"), read out when it changes and never shown. Give
   * it from the start, empty while there is no answer yet.
   */
  status?: string | undefined;
  /** Keys the place adds; one it handles (`preventDefault`) does not reach the list. */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement> | undefined;
  /**
   * `box` (default): a field of its own. `line`: the head of a dialog that is searched, without a
   * box, over a hairline that takes the focus color; what stands at the end stays while typing.
   */
  look?: "box" | "line" | undefined;
  /** `text`: Escape leaves what is typed and reaches the dialog around the field. */
  type?: "search" | "text" | undefined;
  /** At the end of the field, not for the pointer: the keys that lead here (`Keys`). */
  end?: ReactNode;
  /**
   * A button at the end empties the field while something is typed, a tab stop of its own: for a
   * `box` that stands on a page. In a dialog Escape does it.
   */
  clearable?: boolean | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The input, for the place that puts the focus there. */
  ref?: Ref<HTMLInputElement> | undefined;
}

/** The search field of a combobox: a magnifier in the field, its label for screen readers only. */
export function ComboboxField<T extends ComboboxOption>({
  combobox,
  label,
  value,
  onValueChange,
  onKeyDown,
  status,
  end,
  placeholder,
  look = "box",
  type = "search",
  clearable = false,
  className,
  id,
  ref,
  ...rest
}: ComboboxFieldProps<T>) {
  const generated = useId();
  const fieldId = id ?? generated;
  const { open, active, listId, optionId } = combobox;
  const base = look === "line" ? "combobox-field combobox-field--line" : "combobox-field";
  return (
    <div className={className === undefined ? base : `${base} ${className}`}>
      <Icon name="search" />
      <label className="visually-hidden" htmlFor={fieldId}>
        {label}
      </label>
      <Input
        autoComplete="off"
        spellCheck={false}
        {...rest}
        ref={ref}
        id={fieldId}
        // Its own label names it, also in a field of a form.
        standalone
        type={type}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && active !== undefined ? optionId(active) : undefined}
        placeholder={placeholder ?? label}
        value={value}
        onChange={(event) => onValueChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          combobox.onKeyDown(event);
        }}
      />
      {clearable ? (
        <SearchClear fieldId={fieldId} value={value} onClear={() => onValueChange("")} />
      ) : null}
      {end === undefined ? null : <span className="combobox-field__end">{end}</span>}
      {status === undefined ? null : (
        <span className="visually-hidden" role="status">
          {status}
        </span>
      )}
    </div>
  );
}

/**
 * The entries of a combobox, in groups with a heading or plain. `renderOption` draws what stands in
 * an entry, one line under the other; all of it is the entry's name for screen readers. The active
 * entry has the neutral tint; the pointer moves it too, so there is one mark, not two.
 */
export function ComboboxList<T extends ComboboxOption>({
  combobox,
  label,
  renderOption,
  layout = "rows",
  scroll = false,
  multiple = false,
}: {
  /** What `useCombobox` returned. */
  combobox: ComboboxState<T>;
  /** Names the list for screen readers. */
  label: string;
  /** What stands in an entry. */
  renderOption: (option: T) => ReactNode;
  /**
   * `grid`: as many columns as fit, for short entries in a wide dialog. `commands`: the list of a
   * command palette, the body of its dialog: one line per entry (icon, name, detail, keys),
   * headings that stay at the top while their entries scroll.
   */
  layout?: "rows" | "grid" | "commands" | undefined;
  /** The list scrolls on its own from a set height on; in a popup it always does. */
  scroll?: boolean | undefined;
  /**
   * Several entries can be chosen: the `chosen` ones have a check mark and are announced as
   * selected, the active entry keeps the tint, and the list stays open.
   */
  multiple?: boolean | undefined;
}) {
  const { groups, active, selects, listId, optionId, choose, point } = combobox;
  const classes = [
    "combobox-list",
    layout === "grid" ? "combobox-list--grid" : null,
    layout === "commands" ? "combobox-list--commands" : null,
    scroll ? "combobox-list--scroll" : null,
    selects ? "combobox-list--selects" : null,
    multiple ? "combobox-list--multiple" : null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  const entry = (option: T) => (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field takes the keys (aria-activedescendant).
    <div
      key={option.key}
      id={optionId(option)}
      role="option"
      tabIndex={-1}
      className="combobox-list__option"
      aria-selected={multiple ? option.chosen === true : option.key === active?.key}
      aria-disabled={option.disabled === true ? true : undefined}
      aria-keyshortcuts={option.keyshortcuts}
      data-active={option.key === active?.key ? "true" : undefined}
      data-dim={option.dim === true ? "true" : undefined}
      onPointerMove={() => point(option)}
      onClick={() => choose(option)}
    >
      {multiple ? (
        <>
          <span className="combobox-list__check" aria-hidden="true">
            {option.chosen === true ? <Icon name="check" /> : null}
          </span>
          <span className="combobox-list__content">{renderOption(option)}</span>
        </>
      ) : (
        renderOption(option)
      )}
    </div>
  );
  return (
    <div
      id={listId}
      role="listbox"
      // A box that scrolls would be a tab stop of its own; the field leads the list.
      tabIndex={-1}
      aria-label={label}
      aria-multiselectable={multiple ? true : undefined}
      className={classes}
      // A click chooses; the focus stays in the field.
      onMouseDown={(event) => event.preventDefault()}
    >
      {groups.map((group) => {
        if (group.options.length === 0) {
          return null;
        }
        const entries = <div className="combobox-list__options">{group.options.map(entry)}</div>;
        if (group.heading === undefined) {
          return (
            <div key={group.key} role="presentation">
              {entries}
            </div>
          );
        }
        const headingId = `${listId}-${encodeURIComponent(group.key)}`;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a group of options inside a listbox
          <div key={group.key} role="group" aria-labelledby={headingId}>
            <div className="combobox-list__heading" id={headingId} role="presentation">
              {group.heading}
            </div>
            {entries}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The list over the page, right below the field of its `Combobox`, with what belongs to it (a line
 * for "nothing found", the keys). It stays inside the window: the list scrolls, the rest stays.
 */
export function ComboboxPopup({
  open = true,
  className,
  children,
}: {
  /** Off: out of sight but in the page, so a status line inside can announce. */
  open?: boolean | undefined;
  /** Further classes for its place (a width of its own); never a new look. */
  className?: string | undefined;
  /** The `ComboboxList` and what belongs to it. */
  children: ReactNode;
}) {
  return (
    <div
      className={className === undefined ? "combobox-popup" : `combobox-popup ${className}`}
      hidden={!open}
    >
      {children}
    </div>
  );
}
