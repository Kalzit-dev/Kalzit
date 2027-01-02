import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { SourceMark } from "../../../components/SourceMark";
import { useI18n } from "../../../i18n/i18n";
import { useResultWords } from "./AnswerResult";
import { queryResultOf } from "./result";
import { type Step, shownRecord } from "./turn";
import "./ask.css";

interface Asked {
  id: string;
  name: string;
  kind: string | undefined;
  dashboard: boolean;
  /** What came back, one per query. */
  sizes: string[];
}

/**
 * "Sources of this answer" beside the conversation on a large window (board FullWidth, frame 9):
 * every source and dashboard the last answer asked, and how much came back from it.
 */
export function AnswerSources({
  steps,
  kindOf,
}: {
  steps: readonly Step[];
  kindOf: (datasourceId: string) => string | undefined;
}) {
  const { t } = useI18n();
  const headingId = useId();
  const words = useResultWords();
  const asked = new Map<string, Asked>();
  for (const step of steps) {
    const record = step.kind === "call" ? shownRecord(step.call) : undefined;
    if (step.kind !== "call" || record?.status !== "ok" || record.results === undefined) {
      continue;
    }
    const place = record.dashboard ?? record.datasource;
    if (place === undefined) {
      continue;
    }
    const entry = asked.get(place.id) ?? {
      id: place.id,
      name: "title" in place ? place.title : place.name,
      kind: kindOf(place.id),
      dashboard: "title" in place,
      sizes: [],
    };
    for (const result of record.results) {
      const shown = queryResultOf(result.data);
      if (shown !== undefined) {
        entry.sizes.push(words(shown));
      }
    }
    asked.set(place.id, entry);
  }
  if (asked.size === 0) {
    return null;
  }
  return (
    <section className="ask-side" aria-labelledby={headingId}>
      <h2 id={headingId} className="ask-label">
        {t("ai.chat.answerSources")}
      </h2>
      <ul className="ask-plain">
        {[...asked.values()].map((one) => (
          <li key={one.id} className="ask-item">
            {one.kind === undefined ? null : <SourceMark type={one.kind} size="small" />}
            <div className="ask-item__text">
              {one.dashboard ? (
                <Link to="/dashboards/$dashboardId" params={{ dashboardId: one.id }} search={{}}>
                  {one.name}
                </Link>
              ) : (
                one.name
              )}
              {one.sizes.length === 0 ? null : (
                <p className="ask-quiet">{one.sizes.join(" · ")}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="ask-quiet">{t("ai.chat.rightsText")}</p>
    </section>
  );
}
