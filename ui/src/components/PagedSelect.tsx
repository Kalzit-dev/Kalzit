import {
  type MouseEvent,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n/i18n";
import { Button } from "./Button";
import { FieldError } from "./Field";
import { LabelledSelect } from "./ListToolbar";
import { Notice } from "./Notice";
import { Select } from "./Select";
import "./pagedSelect.css";

export interface PagedSelectOption {
  id: string;
  label: string;
}

export interface PagedSelectProps {
  /** The control's id, for a label outside; inside a `Field` it is the field's. */
  id?: string | undefined;
  /**
   * The label inside the control's frame, as a `LabelledSelect`: for a filter in a `ListToolbar`,
   * where no `Field` stands around it.
   */
  label?: string | undefined;
  /** The chosen option's id; "" for the first option of `anyLabel`, or nothing chosen yet. */
  value: string;
  /** Called with the id of the option that was chosen. */
  onChange: (value: string) => void;
  /** The pages loaded so far; undefined while the first one loads or after it failed. */
  options: readonly PagedSelectOption[] | undefined;
  /**
   * The chosen value's name, for one that may stand on a later page. Without it the control says
   * that the value is not loaded yet, never the name of another option.
   */
  valueLabel?: string | undefined;
  /** Why the first or the next page could not be loaded, in plain words. */
  error?: ReactNode;
  /** Loads the first page again. */
  onRetry: () => void;
  /** The server has more pages; the list ends with "Show more". */
  hasMore: boolean;
  /** Loads the next page, also again after it failed. */
  onMore: () => void;
  /** The next page is on its way. */
  loadingMore: boolean;
  /** An empty first option ("Anyone"), for filters. */
  anyLabel?: string | undefined;
  /** It cannot be opened now. */
  disabled?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The select's button, once the list is there, to bring the focus back to it. */
  ref?: Ref<HTMLButtonElement> | undefined;
}

/**
 * A select over a list the server hands out page by page (people, teams, organizations): "Show
 * more" next to it loads the next page into the same select, and its search looks through the
 * pages loaded so far. It says when the list is loading, when a page could not be loaded (with
 * "Try again"), how many entries are there after another page, and when there is none.
 */
export function PagedSelect({
  id,
  label,
  value,
  onChange,
  options,
  valueLabel,
  error,
  onRetry,
  hasMore,
  onMore,
  loadingMore,
  anyLabel,
  disabled = false,
  className,
  ref,
}: PagedSelectProps) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  // The "Show more" or "Try again" pressed last, while the focus may still be on it.
  const pressed = useRef<HTMLButtonElement | null>(null);
  // How many entries were there when "Show more" was pressed.
  const [before, setBefore] = useState<number | null>(null);

  // The pressed button may go away (the last page came, the list loads again). The focus would
  // fall to the page, out of a dialog; it goes to the control that is there then.
  useLayoutEffect(() => {
    const button = pressed.current;
    const active = document.activeElement;
    if (button === null || active === button) {
      return;
    }
    // The page, or a dialog around it that caught the focus, is no place the person went to.
    if (button.isConnected || (active !== null && !active.contains(root.current))) {
      // The person went on by themselves.
      pressed.current = null;
      return;
    }
    const next = root.current?.querySelector<HTMLElement>("button:not(:disabled)");
    if (next !== null && next !== undefined) {
      next.focus();
      pressed.current = null;
    }
  });

  const failed = error !== undefined && error !== null && error !== false;
  const press = (act: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
    pressed.current = event.currentTarget;
    act();
  };
  const loading = options === undefined && !failed;
  const count = options?.length ?? 0;
  const status =
    loading || loadingMore
      ? t("common.loading")
      : before !== null && count > before
        ? t("common.pagedSelect.loaded", { count })
        : "";

  const missing =
    options !== undefined &&
    (value === "" ? anyLabel === undefined : options.every((option) => option.id !== value));
  // A first page without an entry is not the whole list while there is more to load.
  const missingLabel =
    value !== ""
      ? (valueLabel ?? t(hasMore ? "common.pagedSelect.later" : "common.pagedSelect.unknown"))
      : t(count === 0 && !hasMore ? "common.pagedSelect.empty" : "common.pagedSelect.choose");
  const control = {
    id,
    value,
    onChange,
    disabled: disabled || loading,
    "aria-busy": loading ? true : undefined,
    emptyText: hasMore
      ? t("common.pagedSelect.noMatchesLoaded")
      : count === 0
        ? t("common.pagedSelect.empty")
        : undefined,
    children: (
      <>
        {/* First in the list and hidden there: what the control says, no entry to choose. */}
        {loading ? <option value={value}>{t("common.loading")}</option> : null}
        {missing ? (
          <option value={value} hidden>
            {missingLabel}
          </option>
        ) : null}
        {anyLabel === undefined || loading ? null : <option value="">{anyLabel}</option>}
        {options?.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </>
    ),
  };
  const classes = [
    "paged-select",
    label === undefined ? null : "paged-select--labelled",
    className ?? null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  return (
    <div ref={root} className={classes}>
      {/* While the first page loads the select stands there already, disabled, so nothing beside or
          below it moves once the list arrives. */}
      {options === undefined && !loading ? null : label === undefined ? (
        <Select ref={ref} {...control} />
      ) : (
        <LabelledSelect ref={ref} {...control} label={label} long />
      )}
      {options !== undefined && hasMore ? (
        <Button
          variant="link"
          loading={loadingMore}
          disabled={disabled}
          onClick={press(() => {
            setBefore(count);
            onMore();
          })}
        >
          {t(failed ? "common.retry" : "common.pagedSelect.more")}
        </Button>
      ) : null}
      {/* Always there, so what changes in it is announced. */}
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {!failed || loadingMore ? null : options === undefined ? (
        <Notice
          tone="danger"
          icon={null}
          role="alert"
          actions={
            <Button variant="link" onClick={press(onRetry)}>
              {t("common.retry")}
            </Button>
          }
        >
          {error}
        </Notice>
      ) : (
        <div className="paged-select__problem">
          <FieldError>{error}</FieldError>
        </div>
      )}
    </div>
  );
}
