import { type ReactNode, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { FieldError } from "../../components/Field";
import { IconButton, WithTooltip } from "../../components/IconButton";
import { preloadOnIntent } from "../../components/LazyPiece";
import { MenuSheet } from "../../components/MenuSheet";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import type { DashboardStar } from "../../shell/StarButton";
import { useWideLayout } from "../../shell/sidebarState";
import type { DashboardPin } from "../../shell/useDashboardPin";
import { useHeightVar } from "../../shell/useHeightVar";
import { WIDE_QUERY } from "../../styles/breakpoints";
import { useCommentsButton } from "../comments/hub";
import { EditTools } from "./EditTools";
import { AutoRefreshSheet, type LiveChoice, RefreshControl, refreshState } from "./RefreshControl";
import { rangeLabel } from "./rangeLabel";
import { SHARE_DIALOG } from "./shareDialogPiece";
import { TimeControls, useRangeSteps } from "./TimeRangePicker";
import type { TextRange } from "./timeRange";
import { usePhoneFold, useSameRows, useToolbarFold } from "./toolbarFold";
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
  /** On a wide screen: who else has the dashboard open, first among the tools. */
  presence?: ReactNode;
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
  /**
   * While editing on a wide screen: the Add button with its popover (AddPopover.tsx), `short` as
   * its icon alone.
   */
  add?: ((short: boolean) => ReactNode) | undefined;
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
 * menu. While editing the tools are those of EditTools.tsx, with Save as the one copper button.
 * Where the filters have no room beside the tools they stand below them, in both modes alike.
 *
 * On a phone it is one row (board MobileNav, frame 4; phone audit D7): the time range, "Filter"
 * with the count of the variables, refresh and the overflow menu, which holds everything else:
 * Edit and Add, sharing, the star, the range's steps, the automatic refresh, "View" and the links.
 * Save and Discard are in the page's bar at the lower edge there.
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
  presence,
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
  const { dateLocale, t, timeZone } = useI18n();
  // The toolbar sticks under the top bar; the inspector's drawer sticks under both.
  const toolbarRef = useRef<HTMLDivElement>(null);
  useHeightVar(toolbarRef, "--dash-toolbar-height", WIDE_QUERY);
  const wide = useWideLayout();
  const editTools = editing && wide && mode !== "tv" && panelView === undefined;
  const moved = useToolbarFold(
    toolbarRef,
    wide && !editTools,
    panelView === undefined && mode !== "tv",
  );
  const filtersBelow = useSameRows(toolbarRef, wide && panelView === undefined, editTools);
  usePhoneFold(toolbarRef, !wide);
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

  // What a phone's row has no room for beside the time range and refresh; while editing on a wide
  // screen the steps of the range are in the overflow menu as well.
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
      shortcut: wide ? "time.back" : undefined,
      label: t("toolbar.time.back"),
      icon: "chevronsLeft",
      staysOpen: true,
      onSelect: steps.back,
    },
    {
      key: "time-forward",
      shortcut: wide ? "time.forward" : undefined,
      label: t("toolbar.time.forward"),
      icon: "chevronsRight",
      staysOpen: true,
      onSelect: steps.forward,
    },
    {
      key: "time-zoomOut",
      shortcut: wide ? "time.zoomOut" : undefined,
      label: t("toolbar.time.zoomOut"),
      icon: "zoomOut",
      staysOpen: true,
      onSelect: steps.zoomOut,
    },
  ];

  const share: ToolbarMenuEntry = {
    key: "share",
    label: t("toolbar.shareButton"),
    icon: "share",
    onSelect: actions.share,
  };

  // The first entries of a phone's sheet: what is done most, and what the row has no room for.
  const comments = useCommentsButton();
  const first: ToolbarMenuEntry[] = [];
  if (!wide) {
    if (editing) {
      first.push(
        { key: "panel", label: t("dashboards.addPanel"), icon: "plus", onSelect: actions.addPanel },
        { key: "row", label: t("dashboardTools.rows.add"), onSelect: actions.addRow },
        { key: "library", label: t("libraryPanels.add"), onSelect: actions.addLibraryPanel },
        { key: "leave", label: t("dashboards.doneEditing"), onSelect: actions.leaveEdit },
      );
    } else if (can.edit) {
      first.push({
        key: "edit",
        label: t("dashboards.edit"),
        icon: "edit",
        onSelect: actions.edit,
      });
    } else if (lockedReason !== undefined) {
      // Managed by files: Edit stays in its place, locked, and says why.
      first.push({
        key: "edit",
        label: t("dashboards.edit"),
        description: lockedReason,
        icon: "lock",
        disabled: true,
        onSelect: () => undefined,
      });
    }
    first.push(share);
    if (comments !== null) {
      first.push({
        key: "comments",
        label: t("comments.toolbarCount", { count: comments.count }),
        icon: "channel",
        onSelect: () => comments.hub.show(),
      });
    }
    if (star !== undefined) {
      first.push({
        key: "star",
        kind: "checkbox",
        label: t("shell.start.starToggle"),
        icon: "star",
        checked: star.starred,
        onSelect: star.toggle,
      });
    }
  }

  const more: ToolbarMenuEntry[] = [];
  // While editing on a wide screen the settings are a button of their own, as on the board.
  const settings: ToolbarMenuEntry = {
    key: "settings",
    label: t("dashboards.settings"),
    icon: "settings",
    onSelect: actions.settings,
  };
  if (can.edit && !editTools) {
    more.push(settings);
  }
  // Kiosk and TV are in "View"; while editing there is no "View", so they stay here.
  const editingView: ToolbarMenuEntry[] =
    view !== undefined
      ? []
      : [
          {
            key: "kiosk",
            label: t("dashboardTools.view.kiosk"),
            icon: "expand",
            onSelect: actions.kiosk,
          },
          { key: "tv", label: t("dashboardTools.view.tv"), icon: "screen", onSelect: actions.tv },
        ];
  if (editing && snap !== undefined) {
    editingView.push({
      key: "snap",
      kind: "checkbox",
      label: t("toolbar.snap"),
      checked: snap.on,
      onSelect: snap.onToggle,
    });
  }
  if (wide) {
    more.push(...editingView);
    if (editing && snap !== undefined) {
      more.push({ key: "snap-sep", kind: "separator" });
    }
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

  // A phone's "…": a sheet in groups with their headings, the most used first (phone audit D4).
  const group = (
    key: string,
    label: string,
    entries: readonly ToolbarMenuEntry[],
  ): ToolbarMenuEntry[] => (entries.length === 0 ? [] : [{ kind: "group", key, label, entries }]);
  const sheet = (): ToolbarMenuEntry[] => [
    ...(tv ? [refreshNow] : first),
    ...group("links", t("dashboardTools.links.title"), links),
    // The heading names the range, as the steps change it behind the open sheet. Refresh is here
    // too: the narrowest rows have no room for its button (usePhoneFold).
    ...group(
      "time",
      t("dashboards.time.buttonLabel", { range: rangeLabel(t, dateLocale, range, timeZone) }),
      tv ? phoneTime : [refreshNow, ...phoneTime],
    ),
    ...(tv
      ? []
      : [
          ...group("view", t("toolbar.view"), [
            ...viewEntries.filter(
              (entry) => entry.kind !== "heading" && entry.kind !== "separator",
            ),
            ...editingView,
          ]),
          ...group("copy", t("toolbar.share"), shareEntries),
          ...group("dashboard", t("toolbar.sheet.dashboard"), more),
        ]),
  ];

  // While editing the overflow menu starts with what the row has no room for (EditTools.tsx).
  const [autoRefresh, ...timeSteps] = phoneTime;
  const editMore = (folded: { refresh: boolean; settings: boolean }): ToolbarMenuEntry[] => [
    ...timeSteps,
    { key: "time-sep", kind: "separator" },
    ...(folded.refresh && autoRefresh !== undefined
      ? [refreshNow, autoRefresh, { key: "refresh-sep", kind: "separator" as const }]
      : []),
    share,
    ...shareEntries,
    { key: "share-sep", kind: "separator" },
    // Comments leave the row together with the settings.
    ...(folded.settings && comments !== null
      ? [
          {
            key: "comments",
            label: t("comments.toolbarCount", { count: comments.count }),
            icon: "channel" as const,
            onSelect: () => comments.hub.show(),
          },
        ]
      : []),
    ...(folded.settings && can.edit ? [settings] : []),
    ...more,
  ];
  // In the view it starts with what a narrow row has no room for (useToolbarFold).
  const viewMore: ToolbarMenuEntry[] = [
    ...(moved < 1 ? [] : [...timeSteps, { key: "time-sep", kind: "separator" as const }]),
    ...(moved < 2
      ? []
      : [share, ...shareEntries, { key: "share-sep", kind: "separator" as const }]),
    ...more,
  ];

  const tvExit = !tv ? null : !wide ? (
    <IconButton
      framed
      icon="close"
      label={t("dashboardTools.view.exit")}
      onClick={actions.exitMode}
    />
  ) : (
    <Button onClick={actions.exitMode}>{t("dashboardTools.view.exit")}</Button>
  );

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
            <div className="dash-toolbar__refresh">
              <RefreshControl
                onRefresh={onRefresh}
                busy={refreshing}
                seconds={refreshSeconds}
                live={live}
                compact
                framed
              />
            </div>
          )}
          <MenuSheet label={t("toolbar.more")} icon="more" entries={sheet()} />
          {tvExit}
        </div>
        {rangeError === undefined ? null : <FieldError announce={false}>{rangeError}</FieldError>}
        {controls}
        {mark}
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

  const heading = (
    <h1 className="visually-hidden" id={headingId}>
      {title}
    </h1>
  );
  const start = (
    <div key="start" className="dash-toolbar__start">
      {panelView === undefined ? filters : panelView.start}
      {controls}
    </div>
  );
  // In the document as on the screen. Keyed, so both only move: an open list and the focus stay.
  const inOrder = (tools: ReactNode) => (filtersBelow ? [tools, start] : [start, tools]);
  if (editTools) {
    const tools = (
      <EditTools
        key="tools"
        presence={presence}
        comments={
          comments === null
            ? undefined
            : {
                count: comments.count,
                open: comments.open,
                toggle: () => (comments.open ? comments.hub.close() : comments.hub.show()),
              }
        }
        time={(short) => (
          <TimeControls
            value={range}
            onChange={onRange}
            userId={userId}
            dashboardZone={dashboardZone}
            nowDelay={nowDelay}
            shortcuts={shortcuts}
            chip={short ? "brief" : "whole"}
          />
        )}
        refresh={(short) => (
          <RefreshControl
            onRefresh={onRefresh}
            busy={refreshing}
            seconds={refreshSeconds}
            onSeconds={onRefreshSeconds}
            live={live}
            onLive={onLive}
            intervals={refreshIntervals}
            compact
            joined={short}
          />
        )}
        refreshRuns={refreshSeconds > 0 || live !== "off"}
        add={add}
        onSettings={can.edit ? actions.settings : undefined}
        onLeave={actions.leaveEdit}
        onSave={actions.save}
        savable={savable}
        more={editMore}
        rangeError={rangeError}
      />
    );
    return (
      <div ref={toolbarRef} className={className} data-sticky-bar="">
        {heading}
        {inOrder(tools)}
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

  const tools = (
    <div
      key="tools"
      className="dash-toolbar__tools"
      data-shortcuts={moved < 1 ? undefined : "time"}
    >
      {rangeError === undefined ? null : <span className="field__error">{rangeError}</span>}
      {presence}
      <TimeControls
        value={range}
        onChange={onRange}
        userId={userId}
        dashboardZone={dashboardZone}
        nowDelay={nowDelay}
        shortcuts={shortcuts}
        // On a phone the single view's row keeps only the range button (board Panels, 7).
        compact={panelView !== undefined && !wide}
        framed={!wide}
        chip={moved < 1 ? undefined : "whole"}
      />
      {panelView !== undefined && !wide ? (
        // On a phone the single view's row keeps the refresh icon only; the automatic refresh
        // and live updates are chosen on the dashboard and keep running here.
        <RefreshControl onRefresh={onRefresh} busy={refreshing} compact framed />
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
          {comments === null || !wide ? null : (
            <WithTooltip label={t("comments.toolbarCount", { count: comments.count })}>
              <Button
                variant="ghost"
                icon="channel"
                pressed={comments.open}
                aria-label={t("comments.toolbarCount", { count: comments.count })}
                onClick={() => (comments.open ? comments.hub.close() : comments.hub.show())}
              >
                <span className="dash-toolbar__text">{t("comments.title")}</span>
                {comments.count === 0 ? null : ` ${comments.count}`}
              </Button>
            </WithTooltip>
          )}
          {moved >= 2 ? null : (
            // biome-ignore lint/a11y/useSemanticElements: a pair of buttons, not a set of form fields
            <div className="split-control" role="group" aria-label={t("toolbar.share")}>
              <WithTooltip label={t("toolbar.shareButton")}>
                <Button
                  variant="ghost"
                  className="icon-button split-control__main"
                  icon="share"
                  aria-label={t("toolbar.shareButton")}
                  aria-haspopup="dialog"
                  {...preloadOnIntent(SHARE_DIALOG)}
                  onClick={actions.share}
                >
                  <span className="dash-toolbar__text">{t("toolbar.shareButton")}</span>
                </Button>
              </WithTooltip>
              <ToolbarMenu
                label={t("toolbar.shareOptions")}
                icon="chevronDown"
                className="split-control__menu"
                entries={shareEntries}
              />
            </div>
          )}
          {view !== undefined && wide ? (
            <ToolbarMenu
              label={t("toolbar.view")}
              icon="eye"
              text={<span className="dash-toolbar__text">{t("toolbar.view")}</span>}
              entries={viewEntries}
            />
          ) : null}
          {can.edit && wide ? (
            // Secondary: copper is for Save, the one main action while editing.
            <Button icon="edit" onClick={actions.edit}>
              {t("dashboards.edit")}
            </Button>
          ) : lockedReason !== undefined && wide ? (
            // Managed by files: Edit stays where it is, locked, and says why.
            <>
              <Button
                icon="lock"
                aria-disabled="true"
                aria-describedby={lockedId}
                title={lockedReason}
              >
                {t("dashboards.edit")}
              </Button>
              <span className="visually-hidden" id={lockedId}>
                {lockedReason}
              </span>
            </>
          ) : null}
          <ToolbarMenu label={t("toolbar.more")} icon="more" entries={viewMore} />
        </>
      )}
    </div>
  );
  return (
    <div ref={toolbarRef} className={className} data-sticky-bar="">
      {/* A panel shown alone brings its own heading: the panel's title. */}
      {panelView === undefined ? heading : null}
      {inOrder(tools)}
    </div>
  );
}
