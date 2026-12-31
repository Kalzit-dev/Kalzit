import { useI18n } from "../i18n/i18n";
import { Icon } from "./Icon";
import "./searchClear.css";

/**
 * The button at the end of a search field that empties it, there while something is typed
 * (`ListSearch`, `ComboboxField`). The focus goes back to the field: the button is gone then, and
 * one types on. It stands in for the browser's own cross (searchClear.css).
 */
export function SearchClear({
  fieldId,
  value,
  onClear,
}: {
  /** The id of the input it empties. */
  fieldId: string;
  /** What is typed; the button shows while it is not empty. */
  value: string;
  /** Empties what is typed. */
  onClear: () => void;
}) {
  const { t } = useI18n();
  if (value === "") {
    return null;
  }
  return (
    <button
      type="button"
      className="search-clear"
      aria-label={t("common.search.clear")}
      aria-controls={fieldId}
      onClick={() => {
        onClear();
        document.getElementById(fieldId)?.focus();
      }}
    >
      <Icon name="close" />
    </button>
  );
}
