import { type ReactNode, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { FieldError } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { IconButton, WithTooltip } from "../../components/IconButton";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import type { DashboardStar } from "../../shell/StarButton";
import { useWideLayout } from "../../shell/sidebarState";
import type { DashboardPin } from "../../shell/useDashboardPin";
import { useHeightVar } from "../../shell/useHeightVar";
import { WIDE_QUERY } from "../../styles/breakpoints";
import { AutoRefreshSheet, type LiveChoice, RefreshControl, refreshState } from "./RefreshControl";
import { TimeControls, useRangeSteps } from "./TimeRangePicker";
import type { TextRange } from "./timeRange";
import { useToolbarFold } from "./toolbarFold";
import "./toolbar.css";

/** What the toolbar can start; the page decides what each does. */
export interface ToolbarActions {
  edit: () => void;
  /** Leaves edit mode: asks first when something changed. */
  leaveEdit: () => void;
  save: () => void;
  addPanel: () => void;
  addRow: () => void;
  addLibraryPanel: () => void;
  settings: () => void;
  json: () => void;
  exportJson: () => void;
  /** Opens the Share dialog: the link in the organization, public links and snapshots. */
  share: () => void;
  copyLink: () => void;
  saveAs: () => void;
  history: () => void;
  access: () => void;
  /** The owner team and who else sees the dashboard. */
  owner: () => void;
  remove: () => void;
  kiosk: () => void;
  tv: () => void;
  exitMode: () => void;
  /** The dashboard's info: folder, version, tags, panels, time zone. */
  info: () => void;
}

/** The "View" menu's choices: what the dashboard shows, and full screen. */
export interface ToolbarView {
  filtersShown: boolean;
  onFilters: () => void;
  annotationsShown: boolean;
  onAnnotations: () => void;
  fullscreen: () => void;
}

interface DashboardToolbarProps {
  /** The dashboard's name: the page's heading, read by screen readers (the trail shows it). */
  title: string;
  headingId: string;
  mode: "normal" | "tv";
  /** Edit mode, and whether the draft differs from the saved dashboard. */
  editing: boolean;
  dirty: boolean;
  /** Save has something to save: changes, or a range or values that may become defaults. */
  savable?: boolean;
  /** `owner`: change the owner team and visibility (edit and share on the dashboard). */
  can: { edit: boolean; remove: boolean; access: boolean; owner: boolean; saveAs: boolean };
  /**
   * Why Edit is locked for someone who could edit otherwise (a dashboard managed by files): the
   * button stays, disabled, with this reason.
   */
  lockedReason?: string | undefined;
  /** Reports of this dashboard: creating one, and the list of those it has (their count). */
  reports?: { create?: (() => void) | undefined; open: () => void; count: number } | undefined;
  /** The playlist's controls, before the time range. */
  controls?: ReactNode;
  /**
   * The filter bar (variables and links), at the start of the row; on a phone the "Filter" button
   * after the time range, which opens the variables as a sheet.
   */
  filters?: ReactNode;
  /** On a phone: a mark of the dashboard ("aus Dateien verwaltet"), on a line below the row. */
  mark?: ReactNode;
  /** On a phone: the dashboard's links, for the overflow menu. */
  links?: readonly ToolbarMenuEntry[] | undefined;
  /** On a phone: the star, for the overflow menu, once it is loaded. */
  star?: DashboardStar | undefined;
  /** Why the range does not resolve, shown before the picker. */
  rangeError?: string | undefined;
  range: TextRange;
  onRange: (range: TextRange) => void;
  userId: string;
  dashboardZone: boolean;
  /** The dashboard's now delay, for the time picker's preview. */
  nowDelay: string | undefined;
  /** The time shortcuts listen while the toolbar is the page's. */
  shortcuts: boolean;
  refreshSeconds: number;
  onRefreshSeconds: (seconds: number) => void;
  /** Live updates: off, on, or paused by the person. */
  live: LiveChoice;
  onLive: (live: LiveChoice) => void;
  refreshIntervals: readonly number[] | undefined;
  onRefresh: () => void;
  /** While the panels' queries run: the refresh icon turns. */
  refreshing?: boolean;
  actions: ToolbarActions;
  /** Outside edit mode: the "View" menu (on a phone its entries are in the overflow menu). */
  view?: ToolbarView | undefined;
  /** While editing: whether panels snap to the grid when moved or resized, and the switch. */
  snap?: { on: boolean; onToggle: () => void } | undefined;
  /** Pin to the sidebar, once the pins are loaded. */
  pin?: DashboardPin | undefined;
  /** While editing on a wide screen: the Add button with its popover (AddPopover.tsx). */
  add?: ReactNode;
  /**
   * A panel shown alone (board Panels, frame 7; owner decision 2026-12-10: one row): `start`
   * holds the way back and the panel's title, `end` its actions after the time range and
   * refresh. Share, "View", Edit and the overflow menu of the dashboard give way; the filters
   * are left to the page.
   */
  panelView?: { start: ReactNode; end: ReactNode } | undefined;
}

/**
 * The dashboard's toolbar row, under the top bar that names the dashboard in its trail: the star
 * on the left; on the right the time range with its neighbors, refresh and share as split
 * buttons, "View" (what the dashboard shows, kiosk, TV, full screen), Edit and one overflow
 * menu (Save is the one copper button, in edit mode, after Add and the settings).
 *
 * On a phone it is one row (board MobileNav, frame 4; phone audit D7): the time range, "Filter"
 * with the count of the variables, refresh and the overflow menu, which holds everything else:
 * Edit and Add, sharing, the star, the range's steps, the automatic refresh, "View" and the links.
 */
export function DashboardToolbar({
  title,
  headingId,
  mode,
  editing,
  dirty,
  savable = dirty,
  can,
  lockedReason,
  reports,
  controls,
  filters,
  mark,
  links = [],
  star,
  rangeError,
  range,
  onRange,
  userId,
  dashboardZone,
  nowDelay,
  shortcuts,
  refreshSeconds,
  onRefreshSeconds,
  live,
  onLive,
  refreshIntervals,
  onRefresh,
  refreshing = false,
  actions,
  view,
  snap,
  pin,
  add,
  panelView,
}: DashboardToolbarProps) {
  const { t } = useI18n();
  // The toolbar sticks under the top bar; the inspector's drawer sticks under both.
  const toolbarRef = useRef<HTMLDivElement>(null);
  useHeightVar(toolbarRef, "--dash-toolbar-height", WIDE_QUERY);
  const wide = useWideLayout();
  useToolbarFold(toolbarRef, wide);
  const tv = mode === "tv";
  // A phone's row; a panel shown alone keeps a row of its own there (board Panels, frame 7).
  const phoneRow = !wide && panelView === undefined;
  const steps = useRangeSteps(range, onRange);
  const [autoRefreshOpen, setAutoRefreshOpen] = useState(false);
  const lockedId = useId();

  const shareEntries: ToolbarMenuEntry[] = [
    { key: "link", label: t("toolbar.share.copyLink"), icon: "copy", onSelect: actions.copyLink },
    {
      key: "export",
      label: t("dashboardTools.export"),
      icon: "download",
      onSelect: actions.exportJson,
    },
    {
      key: "json",
      label: editing ? t("dashboardTools.json.open") : t("dashboardTools.json.view"),
      icon: "code",
      onSelect: actions.json,
    },
  ];

  const viewEntries: ToolbarMenuEntry[] =
    view === undefined
      ? []
      : [
          { key: "show-heading", kind: "heading", label: t("toolbar.view.show") },
          {
            key: "filters",
            kind: "checkbox",
            label: t("toolbar.view.filters"),
            checked: view.filtersShown,
            onSelect: view.onFilters,
          },
          {
            key: "annotations",
            kind: "checkbox",
            label: t("toolbar.view.annotations"),
            checked: view.annotationsShown,
            onSelect: view.onAnnotations,
          },
          { key: "show-sep", kind: "separator" },
          {
            key: "kiosk",
            label: t("dashboardTools.view.kiosk"),
            icon: "expand",
            onSelect: actions.kiosk,
          },
          { key: "tv", label: t("dashboardTools.view.tv"), icon: "screen", onSelect: actions.tv },
          {
            key: "fullscreen",
            label: t("toolbar.view.fullscreen"),
            icon: "expand",
            onSelect: view.fullscreen,
          },
        ];

  // What a phone's row has no room for beside the time range and refresh.
  const phoneTime: ToolbarMenuEntry[] = [
    {
      key: "auto-refresh",
      label: t("dashboards.refresh.auto"),
      icon: "refresh",
      note: refreshState(t, refreshSeconds, live)?.text ?? t("toolbar.refresh.none"),
      onSelect: () => setAutoRefreshOpen(true),
    },
    {
      key: "time-back",
      label: t("toolbar.time.back"),
      icon: "chevronsLeft",
      onSelect: steps.back,
    },
    {
      key: "time-forward",
      label: t("toolbar.time.forward"),
      icon: "chevronsRight",
      onSelect: steps.forward,
    },
    {
      key: "time-zoomOut",
      label: t("toolbar.time.zoomOut"),
      icon: "zoomOut",
      onSelect: steps.zoomOut,
    },
  ];

  const more: ToolbarMenuEntry[] = [];
  if (!wide) {
    // Edit and Add, sharing, the star, the range's steps, "View": a phone's row has no room.
    if (editing) {
      more.push(
        {
          key: "leave",
          label: t("dashboards.doneEditing"),
          onSelect: actions.leaveEdit,
        },
        { key: "leave-sep", kind: "separator" },
        { key: "add-heading", kind: "heading", label: t("toolbar.add") },
        { key: "panel", label: t("dashboards.addPanel"), icon: "plus", onSelect: actions.addPanel },
        { key: "row", label: t("dashboardTools.rows.add"), onSelect: actions.addRow },
        { key: "library", label: t("libraryPanels.add"), onSelect: actions.addLibraryPanel },
        { key: "add-sep", kind: "separator" },
      );
    } else if (can.edit) {
      more.push({ key: "edit", label: t("dashboards.edit"), icon: "edit", onSelect: actions.edit });
    } else if (lockedReason !== undefined) {
      // Managed by files: Edit stays in its place, locked, and says why.
      more.push({
        key: "edit",
        label: t("dashboards.edit"),
        description: lockedReason,
        icon: "lock",
        disabled: true,
        onSelect: () => undefined,
      });
    }
    more.push({
      key: "share",
      label: t("toolbar.shareButton"),
      icon: "share",
      onSelect: actions.share,
    });
    if (star !== undefined) {
      more.push({
        key: "star",
        kind: "checkbox",
        label: t("shell.start.starToggle"),
        icon: "star",
        checked: star.starred,
        onSelect: star.toggle,
      });
    }
    more.push(...shareEntries, { key: "share-sep", kind: "separator" }, ...phoneTime, {
      key: "time-sep",
      kind: "separator",
    });
    if (links.length > 0) {
      more.push(...links, { key: "links-sep", kind: "separator" });
    }
    if (viewEntries.length > 0) {
      more.push(
        { key: "view-heading", kind: "heading", label: t("toolbar.view") },
        ...viewEntries.filter((entry) => entry.key !== "show-heading"),
        { key: "view-sep", kind: "separator" },
      );
    }
  }
  // While editing on a wide screen the settings are a button of their own, as on the board.
  if (can.edit && !(editing && wide)) {
    more.push({
      key: "settings",
      label: t("dashboards.settings"),
      icon: "settings",
      onSelect: actions.settings,
    });
  }
  // Kiosk and TV are in "View"; while editing there is no "View", so they stay here.
  if (view === undefined) {
    more.push(
      {
        key: "kiosk",
        label: t("dashboardTools.view.kiosk"),
        icon: "expand",
        onSelect: actions.kiosk,
      },
      { key: "tv", label: t("dashboardTools.view.tv"), icon: "screen", onSelect: actions.tv },
    );
  }
  if (editing && snap !== undefined) {
    more.push(
      {
        key: "snap",
        kind: "checkbox",
        label: t("toolbar.snap"),
        checked: snap.on,
        onSelect: snap.onToggle,
      },
      { key: "snap-sep", kind: "separator" },
    );
  }
  more.push(
    { key: "history", label: t("dashboards.versions"), icon: "history", onSelect: actions.history },
    { key: "info", label: t("toolbar.info"), icon: "info", onSelect: actions.info },
  );
  if (pin !== undefined) {
    more.push({
      key: "pin",
      kind: "checkbox",
      label: t("shell.pins.pinHere"),
      icon: "pin",
      checked: pin.pinned,
      onSelect: pin.toggle,
    });
  }
  if (can.access) {
    more.push({
      key: "access",
      label: t("dashboards.access"),
      // A key, not the people of "Team und Sichtbarkeit" below; `lock` means "managed by files".
      icon: "key",
      onSelect: actions.access,
    });
  }
  if (can.owner) {
    more.push({
      key: "owner",
      label: t("dashboards.team.ownerButton"),
      icon: "members",
      onSelect: actions.owner,
    });
  }
  if (can.saveAs) {
    more.push({
      key: "saveAs",
      label: t("dashboardTools.saveAs.button"),
      icon: "copy",
      onSelect: actions.saveAs,
    });
  }
  if (reports?.create !== undefined) {
    more.push({
      key: "report",
      label: t("dashboards.reports.create"),
      icon: "file",
      onSelect: reports.create,
    });
  }
  if (reports !== undefined && reports.count > 0) {
    more.push({
      key: "reports",
      label: t("dashboards.reports.count", { count: reports.count }),
      icon: "report",
      onSelect: reports.open,
    });
  }
  if (can.remove) {
    more.push(
      { key: "remove-sep", kind: "separator" },
      {
        key: "remove",
        label: t("dashboards.delete"),
        icon: "trash",
        danger: true,
        onSelect: actions.remove,
      },
    );
  }

  const refreshNow: ToolbarMenuEntry = {
    key: "refresh",
    label: t("dashboards.refresh"),
    icon: "refresh",
    onSelect: onRefresh,
  };

  const tvExit = tv ? (
    <button type="button" className="button button--secondary" onClick={actions.exitMode}>
      {t("dashboardTools.view.exit")}
    </button>
  ) : null;

  const className = [
    "dash-toolbar",
    tv ? "dash-toolbar--tv" : "",
    phoneRow ? "dash-toolbar--phone" : "",
    panelView === undefined ? "" : "dash-toolbar--panel",
  ]
    .filter((c) => c !== "")
    .join(" ");

  if (phoneRow) {
    return (
      <div ref={toolbarRef} className={className} data-sticky-bar="">
        <h1 className="visually-hidden" id={headingId}>
          {title}
        </h1>
        <div className="dash-toolbar__tools">
          <TimeControls
            value={range}
            onChange={onRange}
            userId={userId}
            dashboardZone={dashboardZone}
            nowDelay={nowDelay}
            shortcuts={shortcuts}
            compact
            framed
          />
          {filters}
          {/* TV mode shows the dashboard alone: what runs it stays, and the way out. That takes
              the room of the refresh button, which is in the menu there, or the range is cut. */}
          {tv ? null : (
            <RefreshControl
              onRefresh={onRefresh}
              busy={refreshing}
              seconds={refreshSeconds}
              live={live}
              compact
            />
          )}
          <ToolbarMenu
            label={t("toolbar.more")}
            icon="more"
            entries={tv ? [refreshNow, ...phoneTime] : more}
          />
          {tv ? (
            <IconButton
              icon="close"
              label={t("dashboardTools.view.exit")}
              onClick={actions.exitMode}
            />
          ) : null}
        </div>
        {rangeError === undefined ? null : <FieldError announce={false}>{rangeError}</FieldError>}
        {controls}
        {mark}
        {editing && !tv ? (
          <Button variant="primary" onClick={actions.save} disabled={!savable}>
            {t("dashboards.save")}
          </Button>
        ) : null}
        <AutoRefreshSheet
          open={autoRefreshOpen}
          onClose={() => setAutoRefreshOpen(false)}
          seconds={refreshSeconds}
          onSeconds={onRefreshSeconds}
          intervals={refreshIntervals}
          live={live}
          onLive={onLive}
        />
      </div>
    );
  }

  return (
    <div ref={toolbarRef} className={className} data-sticky-bar="">
      {/* A panel shown alone brings its own heading: the panel's title. */}
      {panelView === undefined ? (
        <h1 className="visually-hidden" id={headingId}>
          {title}
        </h1>
      ) : null}
      <div className="dash-toolbar__start">
        {panelView === undefined ? filters : panelView.start}
        {controls}
      </div>
      <div className="dash-toolbar__tools">
        {rangeError === undefined ? null : <span className="field__error">{rangeError}</span>}
        <TimeControls
          value={range}
          onChange={onRange}
          userId={userId}
          dashboardZone={dashboardZone}
          nowDelay={nowDelay}
          shortcuts={shortcuts}
          // On a phone the single view's row keeps only the range button (board Panels, 7).
          compact={panelView !== undefined && !wide}
        />
        {panelView !== undefined && !wide ? (
          // On a phone the single view's row keeps the refresh icon only; the automatic refresh
          // and live updates are chosen on the dashboard and keep running here.
          <RefreshControl onRefresh={onRefresh} busy={refreshing} compact />
        ) : (
          <RefreshControl
            onRefresh={onRefresh}
            busy={refreshing}
            seconds={refreshSeconds}
            onSeconds={onRefreshSeconds}
            live={live}
            onLive={onLive}
            intervals={refreshIntervals}
          />
        )}
        {panelView !== undefined ? (
          <>
            {panelView.end}
            {/* TV mode keeps its way out next to the panel's actions. */}
            {tvExit}
          </>
        ) : tv ? (
          tvExit
        ) : (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: a pair of buttons, not a set of form fields */}
            <div className="split-control" role="group" aria-label={t("toolbar.share")}>
              <WithTooltip label={t("toolbar.shareButton")}>
                <button
                  type="button"
                  className="button button--ghost icon-button split-control__main"
                  aria-label={t("toolbar.shareButton")}
                  aria-haspopup="dialog"
                  onClick={actions.share}
                >
                  <Icon name="share" />
                  <span className="dash-toolbar__text">{t("toolbar.shareButton")}</span>
                </button>
              </WithTooltip>
              <ToolbarMenu
                label={t("toolbar.shareOptions")}
                icon="chevronDown"
                className="split-control__menu"
                entries={shareEntries}
              />
            </div>
            {view !== undefined && wide ? (
              <ToolbarMenu
                label={t("toolbar.view")}
                icon="eye"
                text={<span className="dash-toolbar__text">{t("toolbar.view")}</span>}
                entries={viewEntries}
              />
            ) : null}
            {editing ? (
              <>
                {wide ? (
                  <>
                    {add}
                    {can.edit ? (
                      <button
                        type="button"
                        className="button button--secondary"
                        onClick={actions.settings}
                      >
                        {t("dashboards.settings")}
                      </button>
                    ) : null}
                    {/* It takes the place of "Edit", so a second click on that spot never adds;
                        with unsaved changes it asks before they are dropped. */}
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={actions.leaveEdit}
                    >
                      {t("dashboards.doneEditing")}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className="button button--primary"
                  onClick={actions.save}
                  disabled={!savable}
                >
                  {t("dashboards.save")}
                </button>
              </>
            ) : can.edit && wide ? (
              // Secondary: copper is for Save, the one main action while editing.
              <button type="button" className="button button--secondary" onClick={actions.edit}>
                <Icon name="edit" />
                {t("dashboards.edit")}
              </button>
            ) : lockedReason !== undefined && wide ? (
              // Managed by files: Edit stays where it is, locked, and says why.
              <>
                <button
                  type="button"
                  className="button button--secondary"
                  aria-disabled="true"
                  aria-describedby={lockedId}
                  title={lockedReason}
                >
                  <Icon name="lock" />
                  {t("dashboards.edit")}
                </button>
                <span className="visually-hidden" id={lockedId}>
                  {lockedReason}
                </span>
              </>
            ) : null}
            <ToolbarMenu label={t("toolbar.more")} icon="more" entries={more} />
          </>
        )}
      </div>
    </div>
  );
}
