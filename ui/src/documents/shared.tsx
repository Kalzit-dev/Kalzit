import { useId } from "react";
import type { DocumentSet } from "../api/generated/shapes";
import { useI18n } from "../i18n/i18n";
import { usePanelHost } from "../panels/host";
import { plural } from "./labels";
import "./documents.css";
import { Select } from "../components/Select";

/** Which result a document panel shows, when several queries answered with documents. */
export function SetPicker({
  count,
  index,
  onChange,
}: {
  count: number;
  index: number;
  onChange: (index: number) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  if (count < 2) {
    return null;
  }
  return (
    <div className="preference">
      <label htmlFor={id}>{t("dashboards.panels.result")}</label>
      <Select id={id} value={index} onChange={(next) => onChange(Number(next))}>
        {Array.from({ length: count }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one entry per result, in order
          <option key={i} value={i}>
            {t("dashboards.panels.resultNumber", { number: i + 1 })}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * How many documents the set holds, and whether the source had more. Where the page names the
 * count beside the result (Explore), the line leaves it out and says how long the query took.
 */
export function SetSummary({ set }: { set: DocumentSet }) {
  const { t, language } = useI18n();
  const beside = usePanelHost().countBeside;
  const number = new Intl.NumberFormat(language);
  const parts = [
    beside === undefined
      ? plural(t, "documents.summary.count", set.documents.length, {
          count: number.format(set.documents.length),
        })
      : "",
    set.truncated === undefined
      ? ""
      : t("documents.summary.truncated", { limit: number.format(set.truncated.limit) }),
    set.nextCursor === undefined ? "" : t("documents.summary.more"),
    beside?.ms === undefined ? "" : t("documents.summary.took", { ms: number.format(beside.ms) }),
  ].filter((part) => part !== "");
  return parts.length === 0 ? null : <p className="doc-panel__summary">{parts.join(" ")}</p>;
}
