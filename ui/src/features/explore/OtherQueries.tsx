import { Hint } from "../../components/Hint";
import { useI18n } from "../../i18n/i18n";
import type { DatasourceSummary } from "../datasources/api";
import { KindMark } from "../datasources/kindMarks";
import "./otherQueries.css";

/**
 * One line above the editor for a saved analysis with more than one query (board Explore091,
 * frame 11, D9): which queries there are and from which source, that only the first is edited
 * here, and that the others stay as they are.
 */
export function OtherQueries({
  first,
  source,
  others,
  sources,
}: {
  /** The name of the query in the editor. */
  first: string;
  source: DatasourceSummary;
  others: readonly { refId: string; datasourceId: string }[];
  /** The sources the person may query; another one is not named. */
  sources: readonly DatasourceSummary[];
}) {
  const { t, language } = useI18n();
  if (others.length === 0) {
    return null;
  }
  const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
    others.map((one) => one.refId),
  );
  return (
    <section className="other-queries" aria-label={t("explore.queries.label")}>
      <ul className="other-queries__list">
        <li className="other-queries__item">
          <strong>{first}</strong>
          <KindMark kind={source.kind} small />
          <span className="other-queries__source">{source.name}</span>
          <Hint>{t("explore.queries.here")}</Hint>
        </li>
        {others.map((one) => {
          const of = sources.find((candidate) => candidate.id === one.datasourceId);
          return (
            <li className="other-queries__item" key={one.refId}>
              <strong>{one.refId}</strong>
              {of === undefined ? (
                <Hint>{t("explore.queries.hidden")}</Hint>
              ) : (
                <>
                  <KindMark kind={of.kind} small />
                  <span className="other-queries__source">{of.name}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <Hint>
        {t(others.length === 1 ? "explore.queries.staysOne" : "explore.queries.staysMany", {
          names,
        })}
      </Hint>
    </section>
  );
}
