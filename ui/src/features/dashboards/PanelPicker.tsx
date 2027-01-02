import { useId } from "react";
import { Checkbox } from "../../components/Checkbox";
import { Field, FieldError } from "../../components/Field";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import { useI18n } from "../../i18n/i18n";
import { isMissing } from "../../lib/loadFailure";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import type { PanelModel } from "./model";
import type { PanelSource } from "./panelSource";
import "./panelPicker.css";

/** One panel of the dashboard (a block on the Start page). */
export interface OnePanel {
  kind: "one";
  /** Empty while none is chosen. */
  panelId: string;
  onPanel: (panelId: string) => void;
}

/** The whole dashboard or some of its panels (a report). */
export interface SeveralPanels {
  kind: "several";
  all: boolean;
  /** The chosen panels, in the dashboard's order; kept while `all` is on. */
  panelIds: readonly string[];
  onAll: (all: boolean) => void;
  onPanels: (panelIds: string[]) => void;
}

interface PanelPickerProps {
  /** From `usePanelSource(orgId, dashboardId)`. */
  source: PanelSource;
  /** Empty while none is chosen. */
  dashboardId: string;
  /**
   * Another dashboard was chosen. Its panels are others, so the caller lets go of the panels it
   * holds in the same step.
   */
  onDashboard: (dashboardId: string) => void;
  /** The chosen dashboard's stored name, for one the list does not hold (deleted, not readable). */
  storedTitle?: string | undefined;
  pick: OnePanel | SeveralPanels;
  /** What is wrong with the dashboard and with the panels, at their fields. */
  dashboardError?: string | undefined;
  panelError?: string | undefined;
  /**
   * The id base, for a form that puts the focus on the first wrong field: the dashboard is
   * `<id>-dashboardId`, the panels are `<id>-panelIds`.
   */
  id?: string | undefined;
}

/**
 * A dashboard and what to take of it: one panel, or the whole dashboard or some of its panels.
 * Only dashboards the person can read are offered; the server checks again whatever is stored.
 */
export function PanelPicker({
  source,
  dashboardId,
  onDashboard,
  storedTitle,
  pick,
  dashboardError,
  panelError,
  id: givenId,
}: PanelPickerProps) {
  const { t } = useI18n();
  const generated = useId();
  const id = givenId ?? generated;
  const { dashboards, dashboardsFailure, dashboardFailure } = source;
  return (
    <>
      <Field
        id={`${id}-dashboardId`}
        label={t("dashboards.picker.dashboard")}
        error={dashboardError}
        announceError
      >
        <Select value={dashboardId} onChange={onDashboard}>
          <option value="" hidden>
            {t("dashboards.picker.choose")}
          </option>
          {dashboards.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
          {dashboardId !== "" && !dashboards.some((item) => item.id === dashboardId) ? (
            <option value={dashboardId}>{source.title ?? storedTitle ?? ""}</option>
          ) : null}
        </Select>
      </Field>
      {dashboardsFailure === null ? null : (
        <LoadFailedNotice
          text={t("dashboards.picker.dashboardsFailed")}
          failure={dashboardsFailure}
        />
      )}
      {dashboardFailure === null ? null : isMissing(dashboardFailure.error) ? (
        <FieldError>{t("dashboards.picker.missing")}</FieldError>
      ) : (
        <LoadFailedNotice text={t("dashboards.picker.panelsFailed")} failure={dashboardFailure} />
      )}
      {dashboardId === "" ? null : pick.kind === "one" ? (
        // Nothing to choose from a dashboard that could not be read: the message above says why.
        dashboardFailure === null ? (
          <PanelSelect id={`${id}-panelIds`} source={source} pick={pick} error={panelError} />
        ) : null
      ) : (
        <PanelChecks id={`${id}-panelIds`} source={source} pick={pick} error={panelError} />
      )}
    </>
  );
}

interface PartProps<Pick> {
  id: string;
  source: PanelSource;
  pick: Pick;
  error: string | undefined;
}

function PanelSelect({ id, source, pick, error }: PartProps<OnePanel>) {
  const { t } = useI18n();
  const nameOf = usePanelName();
  const { model, panels } = source;
  const known = panels.some((panel) => panel.id === pick.panelId);
  return (
    <Field id={id} label={t("dashboards.picker.panel")} error={error}>
      <Select value={pick.panelId} disabled={model === undefined} onChange={pick.onPanel}>
        <option value="" hidden>
          {t("dashboards.picker.choosePanel")}
        </option>
        {panels.map((panel) => (
          <option key={panel.id} value={panel.id}>
            {nameOf(panel)}
          </option>
        ))}
        {/* The stored panel while the dashboard loads, or one that is no longer on it. */}
        {pick.panelId === "" || known ? null : (
          <option value={pick.panelId} hidden>
            {t(model === undefined ? "common.loading" : "dashboards.picker.panelGone")}
          </option>
        )}
      </Select>
    </Field>
  );
}

function PanelChecks({ id, source, pick, error }: PartProps<SeveralPanels>) {
  const { t } = useI18n();
  const nameOf = usePanelName();
  const { model, panels, dashboardFailure } = source;
  return (
    <>
      <div className="panel-picker__scope">
        <SegmentedControl
          label={t("dashboards.picker.scope")}
          value={pick.all ? "all" : "some"}
          options={[
            { value: "all", label: t("dashboards.picker.all") },
            { value: "some", label: t("dashboards.picker.some") },
          ]}
          onChange={(value) => pick.onAll(value === "all")}
        />
      </div>
      {pick.all ? null : (
        <fieldset
          className="panel-picker__panels"
          id={id}
          tabIndex={-1}
          aria-describedby={error === undefined ? undefined : `${id}-error`}
        >
          <legend className="visually-hidden">{t("dashboards.picker.some")}</legend>
          {model === undefined && dashboardFailure === null ? (
            <p className="loading">{t("common.loading")}</p>
          ) : null}
          <ul className="panel-picker__list">
            {panels.map((panel) => (
              <li key={panel.id} className="panel-picker__item">
                <Checkbox
                  className="panel-picker__choice"
                  label={<span className="panel-picker__name">{nameOf(panel)}</span>}
                  checked={pick.panelIds.includes(panel.id)}
                  onChange={(event) => {
                    const chosen = event.currentTarget.checked
                      ? [...pick.panelIds, panel.id]
                      : pick.panelIds.filter((other) => other !== panel.id);
                    // In the dashboard's order, as a report shows them.
                    pick.onPanels(
                      panels.map((item) => item.id).filter((other) => chosen.includes(other)),
                    );
                  }}
                />
              </li>
            ))}
          </ul>
          {error === undefined ? null : <FieldError id={`${id}-error`}>{error}</FieldError>}
        </fieldset>
      )}
    </>
  );
}

function usePanelName() {
  const { t } = useI18n();
  return (panel: PanelModel) =>
    panel.title === "" ? t("dashboards.picker.untitled") : panel.title;
}
