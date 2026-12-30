import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { asSteps } from "../../analysis/steps";
import type { TimeRange } from "../../api/generated/shapes";
import { Button, buttonClass } from "../../components/Button";
import { ComboboxField, ComboboxList } from "../../components/Combobox";
import { FieldHint } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { SegmentedControl, type SegmentedOption } from "../../components/SegmentedControl";
import { useCombobox } from "../../components/useCombobox";
import { useI18n } from "../../i18n/i18n";
import { loadFailure } from "../../lib/loadFailure";
import { PanelHostContext } from "../../panels/host";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import type { PanelModel } from "../dashboards/model";
import { PanelBody } from "../dashboards/PanelCard";
import { outcomesOf } from "../dashboards/results";
import { intervalFor, MAX_DATA_POINTS } from "../dashboards/timeRange";
import { errorMessage } from "../dashboards/ui/errors";
import { panelDistribution } from "../dashboards/usePanelResults";
import { datasourcesQuery } from "../datasources/api";
import { KindMark } from "../datasources/kindMarks";
import { ANALYSES_KEY, type Analysis, analysisQuery, fetchAnalyses, runAnalysis } from "./api";
import { visualizationName } from "./visualization";
import "./analyses.css";

/** Linked: the panel follows the analysis's saves. Copy: the panel holds its own queries. */
export type ApplyMode = "linked" | "copy";

type Scope = "all" | "team" | "mine";

/** Pause in typing after which the search runs. */
const SEARCH_DELAY_MS = 200;
/** The picker shows the best matches; a search narrows the rest. */
const PICK_LIMIT = 50;

interface AnalysisPickerProps {
  orgId: string;
  meId: string;
  /** The dashboard's owner team: offered as a scope of its own. */
  team?: { id: string; name: string } | null | undefined;
  /** The dashboard's range, which the preview and a linked panel run with. */
  range: TimeRange;
  onApply: (analysis: Analysis, mode: ApplyMode) => void;
}

/** Why an analysis cannot go into this dashboard's panel, or null when it can. */
function blockedReason(t: ReturnType<typeof useI18n>["t"], analysis: Analysis): string | null {
  if (analysis.teamOnly) {
    return t("analyses.picker.teamOnly");
  }
  if (!analysis.mayQuery) {
    return t("analyses.picker.noQueryRight");
  }
  return null;
}

/**
 * "From saved analysis" in the panel editor: a searchable list on the left, the chosen analysis
 * with a live preview on the right, and how it joins the panel (linked by default, or a copy).
 */
export function AnalysisPicker({ orgId, meId, team, range, onApply }: AnalysisPickerProps) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>(team === undefined || team === null ? "all" : "team");
  const [chosen, setChosen] = useState<string | null>(null);
  const [mode, setMode] = useState<ApplyMode>("linked");
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const list = useQuery({
    queryKey: [ANALYSES_KEY, orgId, "pick", q, scope],
    queryFn: ({ signal }) =>
      fetchAnalyses(
        orgId,
        {
          q,
          sort: "updated",
          limit: PICK_LIMIT,
          createdBy: scope === "mine" ? meId : undefined,
          ownerTeamId: scope === "team" ? (team?.id ?? undefined) : undefined,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });
  const sources = useQuery(datasourcesQuery(orgId));
  const items = list.data?.items ?? [];
  const failure = loadFailure(list);
  const countText = t(
    items.length === 1 ? "analyses.picker.countOne" : "analyses.picker.countMany",
    { count: items.length },
  );
  // The list still shows the search before.
  const waiting = text.trim() !== q || list.isPlaceholderData;
  const selectable = items.filter((item) => blockedReason(t, item) === null);
  const current = items.find((item) => item.id === chosen) ?? selectable[0];
  const sourceOf = (analysis: Analysis) =>
    sources.data?.find((source) => source.id === analysis.datasourceIds[0]);

  // The list marks what the preview shows: the arrow keys in the search choose at once.
  const combobox = useCombobox({
    groups: [
      {
        key: "analyses",
        options: items.map((item) => ({
          key: item.id,
          item,
          disabled: blockedReason(t, item) !== null,
        })),
      },
    ],
    onChoose: (option) => setChosen(option.key),
    search: text,
    open: failure === null && items.length > 0,
    selected: current?.id ?? null,
  });

  const scopes: SegmentedOption<Scope>[] = [
    { value: "all", label: t("analyses.picker.scopeAll") },
    ...(team === undefined || team === null
      ? []
      : [{ value: "team" as const, label: t("analyses.picker.scopeTeam") }]),
    { value: "mine", label: t("analyses.picker.scopeMine") },
  ];

  return (
    <section className="analysis-picker" aria-label={t("analyses.picker.label")}>
      <div className="analysis-picker__list">
        <div className="analysis-picker__filters">
          <ComboboxField
            combobox={combobox}
            label={t("analyses.list.search")}
            value={text}
            onValueChange={setText}
            status={waiting || !list.isSuccess ? "" : countText}
          />
          <div className="analysis-picker__scope">
            <SegmentedControl
              label={t("analyses.picker.scope")}
              value={scope}
              options={scopes}
              onChange={setScope}
            />
          </div>
        </div>
        {failure !== null ? (
          <LoadFailedNotice text={t("analyses.picker.loadFailed")} failure={failure} />
        ) : list.isPending ? (
          <p className="loading">{t("common.loading")}</p>
        ) : items.length === 0 ? (
          <FieldHint>{t("analyses.picker.empty")}</FieldHint>
        ) : (
          <ComboboxList
            combobox={combobox}
            label={t("analyses.picker.options")}
            scroll
            renderOption={({ item }) => {
              const source = sourceOf(item);
              return (
                <span className="analysis-picker__option">
                  {source === undefined ? null : <KindMark kind={source.kind} small />}
                  <span className="analysis-row__title">
                    <span className="truncate" title={item.title}>
                      {item.title}
                    </span>
                    <span className="analysis-row__detail">
                      {blockedReason(t, item) ?? source?.name ?? ""}
                    </span>
                  </span>
                </span>
              );
            }}
          />
        )}
        {failure === null ? (
          // The search field reads it out.
          <p className="analysis-picker__count" aria-hidden="true">
            {countText}
          </p>
        ) : null}
      </div>
      {current === undefined ? null : (
        <PickerPreview
          key={current.id}
          orgId={orgId}
          analysis={current}
          range={range}
          mode={mode}
          onMode={setMode}
          onApply={(full) => onApply(full, mode)}
        />
      )}
    </section>
  );
}

function PickerPreview({
  orgId,
  analysis,
  range,
  mode,
  onMode,
  onApply,
}: {
  orgId: string;
  analysis: Analysis;
  range: TimeRange;
  mode: ApplyMode;
  onMode: (mode: ApplyMode) => void;
  onApply: (analysis: Analysis) => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const full = useQuery(analysisQuery(orgId, analysis.id));
  const sources = useQuery(datasourcesQuery(orgId));
  const model = full.data?.model;
  const refIds = (model?.targets ?? []).filter((x) => x.hide !== true).map((x) => x.refId);
  const result = useQuery({
    queryKey: [ANALYSES_KEY, orgId, "preview", analysis.id, full.data?.version ?? 0, range],
    queryFn: async ({ signal }) =>
      outcomesOf(
        await runAnalysis(
          orgId,
          analysis.id,
          { timeRange: range, intervalMs: intervalFor(range), maxDataPoints: MAX_DATA_POINTS },
          signal,
        ),
        refIds,
      ),
    enabled: model !== undefined,
    staleTime: 30_000,
  });
  if (full.isPending) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  if (full.isError || model === undefined) {
    return <FormAlert>{errorMessage(t, full.error)}</FormAlert>;
  }
  const source = sources.data?.find((s) => s.id === model.targets[0]?.datasourceId);
  const panel: PanelModel = {
    id: "picker",
    type: model.visualization.type,
    title: "",
    grid: { x: 0, y: 0, w: 12, h: 8 },
    targets: model.targets,
    transformations: model.steps,
    options: model.visualization.options ?? {},
    fieldConfig: model.visualization.fieldConfig ?? {},
  };
  const steps = asSteps(model.steps).length;
  const kindOf = (datasourceId: string) => sources.data?.find((s) => s.id === datasourceId)?.kind;
  return (
    <div className="analysis-picker__preview">
      <header className="analysis-picker__head">
        <div>
          <h3 className="analysis-picker__title">{analysis.title}</h3>
          <p className="analysis-row__detail">
            {model.description === undefined ? "" : `${model.description} `}
            {t("analyses.picker.version", { version: analysis.version })}
          </p>
        </div>
        <Link
          to="/explore"
          search={{ analysis: analysis.id }}
          className={buttonClass({ variant: "ghost", size: "small" })}
        >
          {t("analyses.picker.viewInExplore")}
        </Link>
      </header>
      <div className="analysis-picker__chips">
        {source === undefined ? null : (
          <span className="analysis-chip">
            <KindMark kind={source.kind} small />
            {source.name}
          </span>
        )}
        <span className="analysis-chip">
          {t(model.targets.length === 1 ? "analyses.queriesOne" : "analyses.queriesMany", {
            count: model.targets.length,
          })}
        </span>
        <span className="analysis-chip">
          {t(steps === 1 ? "analyses.stepsOne" : "analyses.stepsMany", { count: steps })}
        </span>
        <span className="analysis-chip">
          {t("analyses.save.visualization", {
            name: visualizationName(t, model.visualization.type),
          })}
        </span>
        <span className="analysis-chip">{t("analyses.picker.rangeFollows")}</span>
      </div>
      <div className="analysis-picker__viz">
        <PanelHostContext value={{ orgId }}>
          <PanelBody
            panel={panel}
            title={analysis.title}
            range={range}
            pending={result.isPending}
            error={result.error}
            outcomes={result.data ?? []}
            revision={String(result.dataUpdatedAt)}
            kindOf={kindOf}
            // Counted by the analysis's own route, which its readers may use.
            distribution={panelDistribution(
              {
                orgId,
                dashboardId: "",
                panel,
                range,
                variables: {},
                source: "stored",
                manual: 0,
                route: { kind: "analysis", analysisId: analysis.id },
              },
              kindOf,
            )}
          />
        </PanelHostContext>
      </div>
      <fieldset className="radio-group analysis-picker__mode">
        <legend className="field__label">{t("analyses.picker.applyAs")}</legend>
        <label className="analysis-picker__choice">
          <input
            type="radio"
            name={`${ids}-mode`}
            checked={mode === "linked"}
            onChange={() => onMode("linked")}
            aria-describedby={`${ids}-linked`}
          />
          <span className="analysis-row__title">
            <span>{t("analyses.picker.linked")}</span>
            <span className="analysis-row__detail" id={`${ids}-linked`}>
              {t("analyses.picker.linkedHint")}
            </span>
          </span>
        </label>
        <label className="analysis-picker__choice">
          <input
            type="radio"
            name={`${ids}-mode`}
            checked={mode === "copy"}
            onChange={() => onMode("copy")}
            aria-describedby={`${ids}-copy`}
          />
          <span className="analysis-row__title">
            <span>{t("analyses.picker.copy")}</span>
            <span className="analysis-row__detail" id={`${ids}-copy`}>
              {t("analyses.picker.copyHint")}
            </span>
          </span>
        </label>
      </fieldset>
      <div className="analysis-picker__foot">
        <span className="analysis-row__detail">{t("analyses.picker.viewers")}</span>
        <Button variant="primary" onClick={() => full.data !== undefined && onApply(full.data)}>
          {t("analyses.picker.apply")}
        </Button>
      </div>
    </div>
  );
}
