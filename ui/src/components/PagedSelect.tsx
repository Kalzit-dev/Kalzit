import type { ReactNode } from "react";
import { useI18n } from "../i18n/i18n";
import { Button } from "./Button";
import { Hint } from "./Hint";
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
  /** The chosen option's id; "" for the first option of `anyLabel`, or nothing chosen. */
  value: string;
  onChange: (value: string) => void;
  /** The pages loaded so far; undefined while the first one loads or after it failed. */
  options: readonly PagedSelectOption[] | undefined;
  /** Why the first page could not be loaded, in plain words. */
  error?: ReactNode;
  onRetry: () => void;
  hasMore: boolean;
  onMore: () => void;
  loadingMore: boolean;
  /** An empty first option ("Anyone"), for filters. */
  anyLabel?: string | undefined;
}

/**
 * A select over a list the server hands out page by page (people, teams, organizations): "Show
 * more" next to it loads the next page into the same select, and its search looks through the
 * pages loaded so far. It says when the list is loading, when it could not be loaded (with
 * Retry) and when it is empty.
 */
export function PagedSelect({
  id,
  value,
  onChange,
  options,
  error,
  onRetry,
  hasMore,
  onMore,
  loadingMore,
  anyLabel,
}: PagedSelectProps) {
  const { t } = useI18n();
  if (options === undefined) {
    if (error === undefined || error === null) {
      return <Hint role="status">{t("common.loading")}</Hint>;
    }
    return (
      <Notice
        tone="danger"
        icon={null}
        role="alert"
        actions={
          <Button variant="link" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        }
      >
        {error}
      </Notice>
    );
  }
  return (
    <div className="paged-select">
      <Select id={id} value={value} onChange={onChange}>
        {anyLabel === undefined ? null : <option value="">{anyLabel}</option>}
        {anyLabel === undefined && options.length === 0 ? (
          <option value="" hidden>
            {t("common.pagedSelect.empty")}
          </option>
        ) : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </Select>
      {hasMore ? (
        <Button
          variant="link"
          aria-disabled={loadingMore}
          onClick={() => {
            if (!loadingMore) {
              onMore();
            }
          }}
        >
          {t("common.pagedSelect.more")}
        </Button>
      ) : null}
    </div>
  );
}
