import { type KeyboardEventHandler, type ReactNode, type Ref, useId, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { Button } from "./Button";
import { CutText } from "./CutText";
import { Drawer } from "./Drawer";
import { Icon } from "./Icon";
import { Select } from "./Select";
import "./listToolbar.css";

/**
 * The row above a list that searches, filters and sorts it (listToolbar.css), after the data
 * source list: the search field first, then selects with their label inside the frame
 * (`LabelledSelect`), then what acts on the whole list at the end (`ListToolbarEnd`). The row
 * wraps as a whole on narrow screens; on a phone the search takes the whole width.
 */
export function ListToolbar({
  label,
  className,
  children,
}: {
  /** Names the row for screen readers (a group) where the heading above does not. */
  label?: string | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  children: ReactNode;
}) {
  const classes = className === undefined ? "list-toolbar" : `list-toolbar ${className}`;
  if (label === undefined) {
    return <div className={classes}>{children}</div>;
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of controls named as a group, not a form's field set
    <div className={classes} role="group" aria-label={label}>
      {children}
    </div>
  );
}

/** The search field of a list: a magnifier in the field, its label for screen readers only. */
export function ListSearch({
  label,
  value,
  onChange,
  placeholder,
  id,
  ref,
  onKeyDown,
  autoComplete,
  spellCheck,
  "aria-controls": controls,
}: {
  /** What it searches ("Name oder Art suchen"); also the placeholder unless one is given. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  id?: string | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
  /** Keys of the field, for a search that moves in a list below it. */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement> | undefined;
  /** The browser's own suggestions; `off` where the list below is the suggestion. */
  autoComplete?: string | undefined;
  /** `false` for names and keys that no dictionary knows. */
  spellCheck?: boolean | undefined;
  /** The id of the list it searches, where that does not follow right after it. */
  "aria-controls"?: string | undefined;
}) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <div className="list-toolbar__search">
      <Icon name="search" />
      <label className="visually-hidden" htmlFor={fieldId}>
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        type="search"
        className="input list-toolbar__search-input"
        placeholder={placeholder ?? label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        aria-controls={controls}
      />
    </div>
  );
}

/**
 * A select with its label inside the same frame ("Sortieren | Name A–Z"): the label in the muted
 * text color, a hairline, then the kit's `Select` without a frame of its own.
 */
export function LabelledSelect({
  label,
  value,
  onChange,
  id,
  className,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  /** `<option>` elements, as for the kit's `Select`. */
  children: ReactNode;
}) {
  const generated = useId();
  const selectId = id ?? generated;
  return (
    <div className={className === undefined ? "labelled-select" : `labelled-select ${className}`}>
      <label className="labelled-select__label" htmlFor={selectId}>
        {label}
      </label>
      <Select id={selectId} className="labelled-select__select" value={value} onChange={onChange}>
        {children}
      </Select>
    </div>
  );
}

/**
 * The filters of a page behind one button on a phone (phone audit D5 and D7): "Filter", with the
 * number of those set ("Filter (2)") or the name of the only one, opens a sheet from below that holds the same controls the
 * wide row shows. They apply at once, behind the sheet; the X, Escape, Back or a tap beside it
 * closes it. A page renders it only on a phone (`usePhone`), in place of the controls.
 */
export function FilterSheet({
  count,
  chosen,
  onReset,
  className,
  children,
}: {
  /** How many filters are set; 0 shows the plain word. */
  count: number;
  /** The name of the filter where exactly one is set: it stands in place of the number. */
  chosen?: string | undefined;
  /** Clears the filters; the sheet then closes. Left out where there is nothing to clear to. */
  onReset?: (() => void) | undefined;
  /** Further classes on the button, for the place it sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        className={
          className === undefined ? "filter-sheet-button" : `filter-sheet-button ${className}`
        }
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {count === 1 && chosen !== undefined ? (
          <CutText className="truncate" text={t("common.filter.named", { name: chosen })} />
        ) : count === 0 ? (
          t("common.filter.title")
        ) : (
          t("common.filter.count", { count })
        )}
      </Button>
      <Drawer
        edge="bottom"
        title={t("common.filter.title")}
        open={open}
        onClose={() => {
          // Back and Escape leave a text field without a blur, and the filters apply on it.
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          setOpen(false);
        }}
      >
        {/* The focus starts on the group, not in a search field, whose on-screen keyboard would
            cover the other filters. */}
        <div className="filter-sheet" tabIndex={-1} data-autofocus="">
          {children}
          {onReset === undefined || count === 0 ? null : (
            <Button
              onClick={() => {
                setOpen(false);
                onReset();
              }}
            >
              {t("common.filter.reset")}
            </Button>
          )}
        </div>
      </Drawer>
    </>
  );
}

/** What acts on the whole list (test all, export): at the end of the row. */
export function ListToolbarEnd({ children }: { children: ReactNode }) {
  return <div className="list-toolbar__end">{children}</div>;
}
