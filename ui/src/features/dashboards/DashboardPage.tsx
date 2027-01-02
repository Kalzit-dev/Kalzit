import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getRouteApi,
  Link,
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import {
  type ComponentProps,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isApiError } from "../../api/client";
import { AddPlace } from "../../components/AddPlace";
import { Breadcrumbs, type Crumb, folderTrail } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { FormAlert } from "../../components/FormAlert";
import { returnFocus } from "../../components/focusReturn";
import { Icon } from "../../components/Icon";
import { LazyPiece, pieceSource } from "../../components/LazyPiece";
import { FilterSheet } from "../../components/ListToolbar";
import { Notice } from "../../components/Notice";
import { SaveBar } from "../../components/SaveBar";
import { ToolbarMenu } from "../../components/ToolbarMenu";
import { type Translate, useI18n } from "../../i18n/i18n";
import { signsInAgain } from "../../lib/draftStorage";
import { useEscapeLayer } from "../../lib/layers";
import { isMissing, usePageFailure } from "../../lib/loadFailure";
import { readPreference } from "../../lib/storage";
import {
  applyTimeOverride,
  getUserTimeSettings,
  setTimeOverride,
  subscribeTimeSettings,
  type TimeOverride,
  type TimeSettings,
} from "../../lib/timeSettings";
import { showErrorToast, showToast } from "../../lib/toasts";
import { hasBackGuard } from "../../lib/useBackGuard";
import { useLate } from "../../lib/useLate";
import { liveClient } from "../../live/client";
import { useCurrentOrg, useOrgLoadFailure, useOrgPermissions } from "../../org/useOrg";
import { useTogether } from "../../org/useTogether";
import { CrosshairContext, createCrosshair } from "../../panels/crosshair";
import { addHeldParams } from "../../panels/graph/held/linkState";
import { PanelHostContext } from "../../panels/host";
import { InterplayChip } from "../../panels/interplay/InterplayChip";
import { dashboardKeys } from "../../panels/interplay/model";
import { createInterplayStore, InterplayContext } from "../../panels/interplay/store";
import { StarButton, useDashboardStar, useRecordView } from "../../shell/StarButton";
import { useWideLayout } from "../../shell/sidebarState";
import { useDashboardPin } from "../../shell/useDashboardPin";
import { shortcutText } from "../../shortcuts/registry";
import { AccessDialog } from "../admin/access";
import type { CommentsDrawerProps } from "../comments/CommentsDrawer";
import type { CommentsSyncProps } from "../comments/CommentsSync";
import { keptDrafts } from "../comments/drafts";
import { CommentsContext, CommentsHub, useCommentsButton } from "../comments/hub";
import { datasourcesQuery } from "../datasources/api";
import { errorReason } from "../datasources/reasons";
import { handOffToExplore } from "../explore/handoff";
import { usePanelPluginTypes } from "../plugins/panel/types";
import { noticeKey, parseNotice } from "../provisioning/importNotice";
import { isLocked, ManagedBadge, useManaged } from "../provisioning/Managed";
import { useDashboardReports } from "../reports/nav";
import type { AnnotationDialogProps } from "./AnnotationDialog";
import { mayManageAccess } from "./accessIntegration";
import { annotationRanges, type DashboardMark, useDashboardAnnotations } from "./annotations";
import {
  createDashboard,
  DASHBOARDS_KEY,
  type Dashboard,
  dashboardFromBody,
  dashboardQuery,
  deleteDashboard,
  fetchDashboard,
  foldersQuery,
  type LinkedAnalysis,
  type LinkedPanel,
  restoreDashboard,
  saveDashboard,
  savePanel,
  storedModel,
} from "./api";
import { InspectorSheet } from "./InspectorSheet";
import { PanelInspector } from "./PanelInspector";
import type { LeavePanelDialog, PanelConflictDialog } from "./PanelSaveDialogs";
import { OwnerDialog } from "./TeamDialogs";
import { resultTime } from "./ui/panelProblems";
import "./dashboards.css";
import "./dashboardTools.css";
import { useHeldResults } from "../../api/resultCache";
import { withBase } from "../../lib/basePath";
import { AddButton } from "./AddPopover";
import { decodeFilters } from "./adhoc";
import { changedDefaults, changedParts } from "./changedParts";
import { DashboardGrid, resolvePanel } from "./DashboardGrid";
import { DashboardInfo } from "./DashboardInfo";
import { DashboardLinks, useLinkEntries } from "./DashboardLinks";
import {
  DashboardSettingsPage,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./DashboardSettingsPage";
import { DashboardToolbar } from "./DashboardToolbar";
import { type KeptDraft, readDraft, writeDraft } from "./draftStore";
import { createDraftUndo, type DraftUndo } from "./draftUndo";
import { buildExport, downloadJson, missingAnalyses } from "./exportImport";
import { createLibraryPanel, LIBRARY_PANELS_KEY, saveLibraryPanel } from "./featuresApi";
import { useGridSnap } from "./gridSnap";
import { useHeldDashboard } from "./heldDashboard";
import {
  arrangeInSection,
  moveRow,
  panelsOf,
  placeInSection,
  putBack,
  sectionBottom,
} from "./layout";
import { fitAddressValues, variablesFromSearch, withoutVariableParams } from "./links";
import {
  BROWSER_ZONE,
  clickTargets,
  type DashboardLinkModel,
  type DashboardModel,
  heldVariables,
  type LoadedOptions,
  newPanelId,
  type PanelModel,
  type RowModel,
  sentValues,
  type VariableValue,
  type VariableValues,
  valueList,
  variableTexts,
} from "./model";
import { PanelCard } from "./PanelCard";
import { type EditorSnapshot, PanelEditor, preloadPanelEditor } from "./PanelEditor";
import {
  copiedPanel,
  copyPanel,
  type PanelShortcut,
  usePanelShortcuts,
  usePanelViewKeys,
} from "./panelShortcuts";
import { panelRange } from "./panelTime";
import type { PresenceBarProps } from "./presence/PresenceBar";
import type { PresenceSession } from "./presence/session";
import { useDoing, usePresence } from "./presence/usePresence";
import { type LiveChoice, RefreshControl } from "./RefreshControl";
import { MIN_REFRESH_SECONDS } from "./refresh";
import type { DashboardSearch } from "./routes";
import { ConflictDialog, SaveDialog } from "./SaveDialogs";
import { SHARE_DIALOG } from "./shareDialogPiece";
import { TimeControls } from "./TimeRangePicker";
import {
  CopyPanelDialog,
  JsonModelDialog,
  LibraryPickerDialog,
  LibrarySaveDialog,
  MakeLibraryDialog,
  RowDialog,
  SaveAsDialog,
} from "./ToolDialogs";
import { delayedNow, resolveRange, type TextRange, toStoredAbsolute } from "./timeRange";
import "./ui/shared.css";
import { errorMessage } from "./ui/errors";
import {
  type AskedRange,
  PANEL_DATA_KEY,
  type PanelLiveOptions,
  useRunLoading,
} from "./usePanelResults";
import {
  carriedVariables,
  filterCount,
  initialVariables,
  offeredVariables,
  VariablesBar,
  valuesDifferFromDefaults,
  withDefaults,
} from "./Variables";

/**
 * Saving checks every data source the panels and variables use: one the caller may not query is
 * 403, one that does not exist (or is not visible) is 422 on `model`. Both get their own text.
 */
function saveErrorText(t: Translate, error: unknown): string {
  // A dashboard with live public links needs `dashboards:public` to save (docs/api/sharing.md):
  // the refusal names the links, which the general "forbidden" text would hide.
  if (errorReason(error)?.reason === "sharing.public_links_active") {
    return errorMessage(t, error);
  }
  if (isApiError(error, "forbidden")) {
    return t("dashboards.save.forbidden");
  }
  if (isApiError(error, "validation") && error.field === "model") {
    // The server names the place in English ("model.panels[0].grid: ..."); only the missing
    // data source is common enough for its own text.
    return /data source .* does not exist/.test(error.message)
      ? t("dashboards.save.modelRefused")
      : t("dashboards.save.modelInvalid", { detail: error.message });
  }
  return errorMessage(t, error);
}

/** The stored dashboard a `version_conflict` names, else null. */
function storedOf(error: unknown): Dashboard | null {
  return isApiError(error, "version_conflict") ? dashboardFromBody(error.current) : null;
}

// The line after a Grafana import loads with its texts when it is shown, as the Share dialog does
// (shareDialogPiece.ts): most views of a dashboard need neither, and a chunk that fails to load
// never takes the dashboard with it.
// The comments load only where they are on, the drawer when it is opened.
const COMMENTS_SYNC = pieceSource<CommentsSyncProps>(() => import("../comments/CommentsSync"));
const COMMENTS_DRAWER = pieceSource<CommentsDrawerProps>(
  () => import("../comments/CommentsDrawer"),
);
const IMPORT_NOTICE = pieceSource<{ dashboardId: string }>(() =>
  import("../provisioning/ImportReport").then((module) => ({ default: module.ImportNoticeBar })),
);

// So does the annotation's dialog: only someone who writes or opens an annotation needs it.
const ANNOTATION_DIALOG = pieceSource<AnnotationDialogProps>(() =>
  import("./AnnotationDialog").then((module) => ({ default: module.AnnotationDialog })),
);

// The two questions of the panel editor opened from the view load with their texts when that
// editor opens: most views of a dashboard never ask them.
const saveDialogs = () => import("./PanelSaveDialogs");
const LEAVE_PANEL_DIALOG = pieceSource<ComponentProps<typeof LeavePanelDialog>>(() =>
  saveDialogs().then((module) => ({ default: module.LeavePanelDialog })),
);
const PANEL_CONFLICT_DIALOG = pieceSource<ComponentProps<typeof PanelConflictDialog>>(() =>
  saveDialogs().then((module) => ({ default: module.PanelConflictDialog })),
);

// Who else has the dashboard open: only where presence is on, and once it has joined.
const PRESENCE = pieceSource<PresenceBarProps>(() => import("./presence/PresenceBar"));

const dashboardRoute = getRouteApi("/_app/dashboards/$dashboardId");
const appRoute = getRouteApi("/_app");

/** Size of a new panel: half the width, a comfortable chart height. */
const NEW_PANEL_GRID = { w: 12, h: 8 };
/** TV mode hides its controls after this long without a pointer move or key. */
const TV_IDLE_MS = 4000;

/** One empty list, so nothing is read again because of a new one. */
const NO_LINKS: readonly DashboardLinkModel[] = [];

/** How the dashboard is shown: with the app around it, alone (kiosk), or alone with controls (TV). */
export type ViewMode = "normal" | "kiosk" | "tv";

/** What lives in the address, so links can share it. */
export interface DisplayState {
  from?: string | undefined;
  to?: string | undefined;
  edit?: boolean | undefined;
  mode: ViewMode;
  /** A panel shown alone, full screen. */
  viewPanel?: string | undefined;
  /** The panel open in the full-page editor (its own route), or `NEW_PANEL` for one being added. */
  editPanel?: string | undefined;
  /** Opening the editor replaces the current history entry instead of adding one. */
  replace?: boolean | undefined;
  /**
   * The editor was opened from the normal view (`?origin=view`): Save stores the panel at once
   * and leads back to the view, without edit mode (board ContextMenus086, D11).
   */
  fromView?: boolean | undefined;
  /** The panel editor opens with the chart picker open (`?viz=open`). */
  pickerOpen?: boolean | undefined;
}

/** No annotations: one array, so the panels' props stay the same while they are hidden. */
const NO_MARKS: DashboardMark[] = [];

/** The dashboard's own time options as an override of the viewer's preferences, or null. */
function timeOverrideOf(
  timeZone: string | undefined,
  weekStart: TimeSettings["weekStart"] | undefined,
  fiscalYearStartMonth: number | undefined,
): TimeOverride | null {
  const override: TimeOverride = {};
  if (timeZone !== undefined) {
    override.timeZone = timeZone === BROWSER_ZONE ? null : timeZone;
  }
  if (weekStart != null) {
    override.weekStart = weekStart;
  }
  if (fiscalYearStartMonth !== undefined) {
    override.fiscalYearStartMonth = fiscalYearStartMonth;
  }
  return Object.keys(override).length === 0 ? null : override;
}

/**
 * Where the page stands: next to the sidebar the main area scrolls, on a phone the document
 * (components.css).
 */
interface PagePlace {
  main: number;
  document: number;
}

function pagePlace(): PagePlace {
  return { main: document.getElementById("main")?.scrollTop ?? 0, document: window.scrollY };
}

function restorePagePlace(place: PagePlace): void {
  const main = document.getElementById("main");
  if (main !== null) {
    main.scrollTop = place.main;
  }
  // Only when the document stands elsewhere: next to the sidebar it never scrolls.
  if (window.scrollY !== place.document) {
    window.scrollTo(0, place.document);
  }
}

/** Panel types that read as a page: shown alone, they keep the reading width (decision 9). */
const READING_PANELS = new Set(["text", "stat", "documents", "document"]);

/** `editPanel` for a panel being added: the editor at `/dashboards/$id/panels/new`. */
export const NEW_PANEL = "new";

export function DashboardPage() {
  const { t } = useI18n();
  const org = useCurrentOrg();
  const { dashboardId } = dashboardRoute.useParams();
  const search = dashboardRoute.useSearch();
  const navigate = dashboardRoute.useNavigate();
  // Set on the editor's child routes only.
  const { panelId } = useParams({ strict: false });
  const adding = useLocation({ select: (location) => location.pathname.endsWith("/panels/new") });
  // Values a link brought along (`?var-customer=42`, from a data link of another dashboard). They
  // are kept here and taken out of the address, so it does not go on naming values the viewer
  // has changed since.
  // The address as the browser has it: the router's own text has already turned `007` or
  // repeated names into JSON. The address changes a moment before this page gets the new
  // dashboard's id, so it counts only once it names this dashboard (else the values would go to
  // the previous one).
  const router = useRouter();
  const searchText = useLocation({
    select: () =>
      router.history.location.pathname.endsWith(`/dashboards/${encodeURIComponent(dashboardId)}`)
        ? router.history.location.search
        : "",
  });
  const fromAddress = useMemo(() => variablesFromSearch(searchText), [searchText]);
  const [linked, setLinked] = useState({ dashboardId, values: fromAddress });
  if (Object.keys(fromAddress).length > 0 && linked.values !== fromAddress) {
    setLinked({ dashboardId, values: fromAddress });
  }
  useEffect(() => {
    if (Object.keys(fromAddress).length > 0) {
      void navigate({ search: withoutVariableParams, replace: true });
    }
  }, [fromAddress, navigate]);
  // Showing a panel alone is an entry in the history, so the browser's Back leaves it (board
  // Panels, frame 7). Set while the entry this page added is the current one: leaving then goes
  // back to the dashboard's entry instead of adding another. A range picked in the view is kept
  // by leaving in place instead, since going back would restore the one before.
  const viewEntry = useRef(false);
  useEffect(() => {
    if (search.viewPanel === undefined) {
      viewEntry.current = false;
    }
  }, [search.viewPanel]);
  if (org === undefined) {
    return (
      <EmptyState icon="dashboards" title={t("dashboards.noOrg.title")}>
        {t("dashboards.noOrg.text")}
      </EmptyState>
    );
  }
  return (
    <DashboardScreen
      orgId={org.id}
      dashboardId={dashboardId}
      linked={linked.dashboardId === dashboardId ? linked.values : undefined}
      display={{
        from: search.from,
        to: search.to,
        edit: search.edit,
        mode: search.kiosk ?? "normal",
        viewPanel: search.viewPanel,
        editPanel: panelId ?? (adding ? NEW_PANEL : undefined),
        fromView: search.origin === "view",
        pickerOpen: search.viz === "open",
      }}
      thread={search.comment}
      onThreadTaken={() =>
        void navigate({ search: (prev) => ({ ...prev, comment: undefined }), replace: true })
      }
      onDisplay={(patch) => {
        if ("editPanel" in patch) {
          // The view's entry is no longer the one before the current: leaving the view after the
          // editor stays in place.
          viewEntry.current = false;
          // Into the editor and back are entries in the history; the browser's back button
          // leaves the editor as Discard does, after asking when something changed.
          const origin =
            patch.editPanel !== undefined && patch.fromView === true
              ? ("view" as const)
              : undefined;
          const keep = (prev: DashboardSearch) => ({
            ...prev,
            edit: undefined,
            origin,
            viz: undefined,
          });
          const replace = patch.replace === true;
          void (patch.editPanel === undefined
            ? navigate({ to: "/dashboards/$dashboardId", params: { dashboardId }, search: keep })
            : patch.editPanel === NEW_PANEL
              ? navigate({
                  to: "/dashboards/$dashboardId/panels/new",
                  params: { dashboardId },
                  search: keep,
                  replace,
                })
              : navigate({
                  to: "/dashboards/$dashboardId/panels/$panelId/edit",
                  params: { dashboardId, panelId: patch.editPanel },
                  search: keep,
                  replace,
                }));
          return;
        }
        const entering =
          "viewPanel" in patch && patch.viewPanel !== undefined && search.viewPanel === undefined;
        const leaving =
          "viewPanel" in patch && patch.viewPanel === undefined && search.viewPanel !== undefined;
        if (leaving && viewEntry.current && Object.keys(patch).length === 1) {
          viewEntry.current = false;
          router.history.back();
          return;
        }
        if ("from" in patch || "to" in patch || "mode" in patch || "edit" in patch) {
          viewEntry.current = false;
        }
        if (entering) {
          viewEntry.current = true;
        }
        void navigate({
          search: (prev) => {
            const next = { ...prev };
            if ("from" in patch) next.from = patch.from;
            if ("to" in patch) next.to = patch.to;
            if ("edit" in patch) next.edit = patch.edit;
            if ("viewPanel" in patch) next.viewPanel = patch.viewPanel;
            if ("mode" in patch) next.kiosk = patch.mode === "normal" ? undefined : patch.mode;
            return next;
          },
          replace: !entering,
          // Leaving the view, the page goes back to its place itself (DashboardScreen).
          ...(leaving ? { resetScroll: false } : {}),
        });
      }}
    />
  );
}

interface ScreenProps {
  orgId: string;
  dashboardId: string;
  display: DisplayState;
  onDisplay: (patch: Partial<DisplayState>) => void;
  /** Extra controls (the playlist's), shown in the bar. */
  controls?: ReactNode;
  /** Variable values from the address (`var-name`), taken when the dashboard opens. */
  linked?: VariableValues | undefined;
  /** A thread of comments the address names: shown once, then `onThreadTaken` clears it. */
  thread?: string | undefined;
  onThreadTaken?: (() => void) | undefined;
}

/** Loads one dashboard and shows it; also used by the playlist player. */
export function DashboardScreen({
  orgId,
  dashboardId,
  display,
  onDisplay,
  controls,
  linked,
  thread,
  onThreadTaken,
}: ScreenProps) {
  const { t } = useI18n();
  // What the dashboard's parts share about its comments; it outlives a saved version, so the
  // drawer and what was typed in it stay. Kiosk and TV show none.
  const userId = appRoute.useRouteContext().me.id;
  const newComments = () => ({
    dashboardId,
    hub: new CommentsHub(keptDrafts(userId, orgId, dashboardId)),
  });
  const [comments, setComments] = useState(newComments);
  if (comments.dashboardId !== dashboardId) {
    setComments(newComments());
  }
  const { hub } = comments;
  const commentsOn = useTogether().comments && display.mode === "normal";
  const threadTaken = useEffectEvent(() => onThreadTaken?.());
  useEffect(() => {
    if (commentsOn && thread !== undefined) {
      hub.showThread(thread);
      threadTaken();
    }
  }, [commentsOn, thread, hub]);
  const dashboard = useQuery(dashboardQuery(orgId, dashboardId));
  // What is being changed stays on the page although a newer version was read.
  const { shown, hold, viewKey, goOnWith } = useHeldDashboard(dashboard.data, { userId, orgId });
  const [draftUndo] = useState(createDraftUndo);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another dashboard in the same place is left as well
  useEffect(() => () => draftUndo.withdraw(), [draftUndo, dashboardId]);
  useRecordView(orgId, dashboardId);
  // Here, not in the view: a save starts a new view, and nobody leaves by saving.
  const presence = usePresence(
    orgId,
    dashboardId,
    appRoute.useRouteContext().me.id,
    display.mode !== "normal",
    dashboard.dataUpdatedAt,
  );
  // The panel types of the organization's panel plugins, for the grid and the panel editor.
  usePanelPluginTypes(orgId);
  // Variable values the viewer picked, per dashboard: a save starts a new version (and a fresh
  // view), which must not throw the picks away.
  const picked = useRef(new Map<string, VariableValues>());
  // Per dashboard, the version saved from edit mode: the view of the next version goes on
  // editing (as after a save in the toolbar), so the toolbar does not change under the pointer.
  const editAfterSave = useRef(new Map<string, number>());
  // Per dashboard, the panel saved from the editor opened in the view: the view of the new
  // version puts the focus on its menu, where the editor was opened from.
  const focusAfterSave = useRef(new Map<string, string>());
  // The address values the view has taken: each new address applies once, also over earlier
  // picks (a link back to a dashboard seen before, a link to the same dashboard), but not again
  // when a save starts a new view.
  const [applied, setApplied] = useState<VariableValues | undefined>(undefined);
  const pending =
    linked !== undefined && linked !== applied && Object.keys(linked).length > 0
      ? linked
      : undefined;

  useEffect(() => {
    if (dashboard.data !== undefined) {
      document.title = t("app.documentTitle", {
        page: dashboard.data.title === "" ? t("dashboards.untitled") : dashboard.data.title,
      });
    }
  }, [dashboard.data, t]);

  const failure = usePageFailure(dashboard, dashboardQuery(orgId, dashboardId).queryKey);
  if (failure !== null) {
    const { error, retry } = failure;
    const gone = isApiError(error, "not_found");
    return (
      <EmptyState
        icon="dashboards"
        title={gone ? t("dashboards.notFound.title") : t("dashboards.loadFailed")}
        actions={
          <>
            {isMissing(error) ? null : (
              <Button variant="primary" loading={dashboard.isFetching} onClick={retry}>
                {t("dashboards.loadAgain")}
              </Button>
            )}
            <Link to="/dashboards" className={buttonClass()}>
              {t("dashboards.backToList")}
            </Link>
          </>
        }
      >
        {gone
          ? t("dashboards.notFound.text")
          : error === null
            ? t("common.loading")
            : errorMessage(t, error)}
      </EmptyState>
    );
  }
  if (shown === undefined || dashboard.data === undefined) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  // Keyed by version: a newly saved or restored version starts from a clean state (but for a late
  // save's, which the view goes on with).
  return (
    <CommentsContext value={commentsOn ? hub : null}>
      {commentsOn ? (
        <LazyPiece
          key={dashboardId}
          source={COMMENTS_SYNC}
          props={{ orgId, dashboardId, trashed: dashboard.data.deletedAt !== null, hub }}
        />
      ) : null}
      <DashboardView
        key={viewKey}
        goOnWith={(saved) => goOnWith(saved, viewKey)}
        orgId={orgId}
        dashboard={shown}
        newest={dashboard.data}
        hold={hold}
        draftUndo={draftUndo}
        picked={picked.current}
        editAfterSave={editAfterSave.current}
        focusAfterSave={focusAfterSave.current}
        addressValues={pending}
        onAddressValuesTaken={setApplied}
        display={display}
        onDisplay={onDisplay}
        controls={controls}
        presence={presence}
      />
    </CommentsContext>
  );
}

type DialogState =
  /**
   * `base`: the version the change was made on (the settings page), else the newest. `folderId`:
   * the folder the settings page moves the dashboard to; absent, it stays where it is.
   */
  | {
      kind: "save";
      base?: number | undefined;
      folderId?: string | null | undefined;
      /** After saving: stay in edit mode (the default), or finish editing. */
      finish?: boolean | undefined;
    }
  | {
      kind: "conflict";
      current: Dashboard;
      message: string;
      folderId?: string | null | undefined;
      finish?: boolean | undefined;
    }
  /** `defaults`: the time range and the values on screen go back to the saved ones too. */
  | { kind: "discard"; defaults?: boolean | undefined }
  | { kind: "delete" }
  | { kind: "row"; row: RowModel }
  | { kind: "removeRow"; row: RowModel }
  | { kind: "copy"; panel: PanelModel }
  | { kind: "saveAs" }
  /** `model`: what the JSON starts from when it is not the dashboard as it is (the settings page). */
  | { kind: "json"; readOnly: boolean; model?: DashboardModel | undefined }
  | { kind: "libraryPick" }
  | { kind: "makeLibrary"; panel: PanelModel }
  | { kind: "librarySave"; panel: PanelModel; isNew: boolean }
  | { kind: "annotate"; time: number; panelId: string | null; end?: number; text?: string }
  | { kind: "mark"; mark: DashboardMark }
  | { kind: "discardPanel"; fresh: boolean }
  | { kind: "access" }
  | { kind: "owner" }
  | { kind: "info" }
  | { kind: "share" }
  | null;

/** The dialogs that end in a panel placed into the draft (applyPanel closes them). */
const LIBRARY_DIALOGS: ReadonlySet<NonNullable<DialogState>["kind"]> = new Set([
  "libraryPick",
  "makeLibrary",
  "librarySave",
]);

/**
 * How the open panel editor is being left: with its change put into the draft (Back, Apply,
 * Esc), with the panel put back as it was (Discard; also the browser's back button or a link,
 * after asking when something changed), or as it stands because the change already went
 * elsewhere (made into a library panel, or a new panel saved and opened at its own address).
 */
type LeaveMode = "apply" | "discard" | "keep";

/** The panel the editor opened, for Discard: absent and `fresh` for a panel added just now. */
interface OpenedPanel {
  id: string;
  panel: PanelModel | undefined;
  fresh: boolean;
}

/**
 * The values the panel editor previews with: a repeated panel (or one in a repeated row) shows
 * its first copy, so the repeat's variable has one value, not the list.
 */
function editorValues(panel: PanelModel, rows: readonly RowModel[], values: VariableValues) {
  const row = rows.find((r) => r.id === panel.rowId);
  const variable = panel.repeat?.variable ?? row?.repeat?.variable;
  if (variable === undefined) {
    return values;
  }
  const first = valueList(values[variable])[0];
  return first === undefined ? values : { ...values, [variable]: first };
}

/** The panel as the dashboard stores it when it shows a library panel: its place, no queries. */
export function linkedPlace(panel: PanelModel): PanelModel {
  // Only the place, plus type and title for whoever reads the stored model; the library panel
  // holds queries, steps, options and links (the server refuses them on a slot).
  const slot: PanelModel = {
    id: panel.id,
    type: panel.type,
    title: panel.title,
    grid: panel.grid,
    targets: [],
    transformations: [],
    options: {},
    fieldConfig: {},
  };
  if (panel.rowId !== undefined) slot.rowId = panel.rowId;
  if (panel.repeat !== undefined) slot.repeat = panel.repeat;
  if (panel.libraryPanelId !== undefined) slot.libraryPanelId = panel.libraryPanelId;
  return slot;
}

/**
 * The panel as the draft and the server keep it: a panel linking a saved analysis keeps no
 * queries or steps of its own, and a search template's parameters (drawn from the template) are
 * never part of it.
 */
function storedPanel(panel: PanelModel): PanelModel {
  const { templateParameters: _parameters, ...slot } = panel;
  return slot.analysisId === undefined ? slot : { ...slot, targets: [], transformations: [] };
}

/** A draft as the tab keeps it: with the saved model it was made on, once it differs from it. */
function draftOn(version: number, saved: DashboardModel, model: DashboardModel): KeptDraft {
  return model === saved ? { version, model, unchanged: true } : { version, model, base: saved };
}

/** Whether a library panel's content changed in the editor (place and title aside). */
function contentChanged(panel: PanelModel, linked: LinkedPanel): boolean {
  const content = (p: PanelModel) => {
    const { id: _i, grid: _g, rowId: _r, repeat: _p, libraryPanelId: _l, ...rest } = p;
    return JSON.stringify(rest);
  };
  return content(panel) !== content({ ...linked.model, id: panel.id, grid: panel.grid });
}

function DashboardView({
  orgId,
  dashboard,
  newest,
  hold,
  goOnWith,
  draftUndo,
  picked,
  editAfterSave,
  focusAfterSave,
  addressValues,
  onAddressValuesTaken,
  display,
  onDisplay,
  controls,
  presence,
}: {
  orgId: string;
  /** The version shown: the newest, or the one an unsaved change was made on. */
  dashboard: Dashboard;
  /** The dashboard as last read: what the server runs stored queries of. */
  newest: Dashboard;
  /** Keeps a version on the page while there is unsaved work on it (`useHeldDashboard`). */
  hold: (base: Dashboard | null) => void;
  /** Goes on, as it is, with the version its own late save stored (`useHeldDashboard`). */
  goOnWith: (saved: Dashboard) => void;
  draftUndo: DraftUndo;
  picked: Map<string, VariableValues>;
  /** The version saved from edit mode, per dashboard: a newer one starts in edit mode. */
  editAfterSave: Map<string, number>;
  /** The panel saved from the editor opened in the view, per dashboard: its menu gets focus. */
  focusAfterSave: Map<string, string>;
  /** Values from a new address (`var-name`), taken over the picks; absent once taken. */
  addressValues: VariableValues | undefined;
  onAddressValuesTaken: (values: VariableValues) => void;
  display: DisplayState;
  onDisplay: (patch: Partial<DisplayState>) => void;
  controls?: ReactNode;
  /** This window's presence on the dashboard; `null` where presence is off. */
  presence: PresenceSession | null;
}) {
  const { t, language } = useI18n();
  const permissions = useOrgPermissions();
  const wideLayout = useWideLayout();
  // For the breadcrumbs; without folders:read the trail starts at the list.
  const folders = useQuery({
    ...foldersQuery(orgId),
    enabled: permissions.has("folders:read"),
  });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const headingId = useId();
  // The settings page is a child route of the dashboard; its section comes from the address.
  const onSettings = useLocation({
    select: (location) => location.pathname === `/dashboards/${dashboard.id}/settings`,
  });
  const sectionParam = useSearch({ strict: false, select: (search) => search.section });
  const settingsSection: SettingsSection = SETTINGS_SECTIONS.includes(
    sectionParam as SettingsSection,
  )
    ? (sectionParam as SettingsSection)
    : "general";
  // Bumped when the JSON model is applied from the settings page, so it starts from the result.
  const [settingsKey, setSettingsKey] = useState(0);
  // Changes made on the settings page and not yet taken into the dashboard; the dashboard's leave
  // guard asks for them too.
  const settingsDirty = useRef(false);
  const [settingsChanged, setSettingsChanged] = useState(false);
  // Dashboards in restricted folders are hidden altogether, so whoever sees one may edit it when
  // their role allows; the server checks the folder grant on save. A trashed one is read-only.
  const inTrash = dashboard.deletedAt !== null;
  // What this caller may do here, grants included; the organization role until the server
  // answers with `access`.
  // A dashboard a provisioning set manages is changed through its file, unless unlocked.
  const managed = useManaged("dashboard", dashboard.id);
  const locked = isLocked(managed);
  const mayEdit = (dashboard.access?.write ?? permissions.has("dashboards:write")) && !inTrash;
  const canEdit = mayEdit && !locked;
  // The organization did not answer (an outage, a session that ended): that is no refusal.
  const rightsUnknown = useOrgLoadFailure().failed;
  // Save as copy: a new dashboard needs the right to write dashboards, or this one to edit.
  const canSaveAs = permissions.has("dashboards:write") || canEdit;
  // The line a Grafana import left for the first visits, until it is put away.
  const [imported] = useState(() => parseNotice(readPreference(noticeKey(dashboard.id))) !== null);
  const canDelete = dashboard.access?.delete ?? permissions.has("dashboards:delete");
  // Annotations: annotations:write, or write access to this dashboard (a grant counts).
  const canAnnotate =
    !inTrash && (permissions.has("annotations:write") || (dashboard.access?.write ?? false));

  const userId = appRoute.useRouteContext().me.id;
  // Kept drafts belong to one account in one organization.
  const owner = useMemo(() => ({ userId, orgId }), [userId, orgId]);
  // What this tab kept of unsaved work on this version (a reload): the draft and the editor's
  // panel. It comes back below, once it is clear that this person may edit.
  const [kept] = useState(() => readDraft(owner, dashboard.id, dashboard.version));
  const [keptWaits, setKeptWaits] = useState(kept !== null);
  const [draft, setDraft] = useState<DashboardModel | null>(() => {
    const savedFrom = editAfterSave.get(dashboard.id);
    return savedFrom !== undefined && dashboard.version > savedFrom ? dashboard.model : null;
  });
  // Taken once: a later version (saved elsewhere) opens as usual.
  useEffect(() => {
    const savedFrom = editAfterSave.get(dashboard.id);
    if (savedFrom !== undefined && dashboard.version > savedFrom) {
      editAfterSave.delete(dashboard.id);
    }
  }, [editAfterSave, dashboard.id, dashboard.version]);
  // The editor's panel from a reload, used once when the editor opens on it again.
  const [keptEditor, setKeptEditor] = useState(kept?.editor);
  // Edit mode is where the panel editor opens; start loading its parts before it does.
  useEffect(() => {
    if (draft !== null) {
      preloadPanelEditor();
    }
  }, [draft]);
  const model = draft ?? dashboard.model;
  // The dashboard's own time zone, week start and fiscal year apply to everything on the page
  // while it is open (the draft's, so a change in the settings shows at once); the range below
  // resolves with them from the first render on.
  const userTime = useSyncExternalStore(
    subscribeTimeSettings,
    getUserTimeSettings,
    getUserTimeSettings,
  );
  const timeOverride = useMemo(
    () => timeOverrideOf(model.timeZone, model.weekStart, model.fiscalYearStartMonth),
    [model.timeZone, model.weekStart, model.fiscalYearStartMonth],
  );
  const timeSettings = useMemo(
    () => applyTimeOverride(userTime, timeOverride),
    [userTime, timeOverride],
  );
  // Whether the zone in effect is the dashboard's own: it set one the browser knows.
  const dashboardZone =
    timeOverride?.timeZone !== undefined && timeSettings.timeZone === timeOverride.timeZone;
  useLayoutEffect(() => {
    setTimeOverride(timeOverride);
    return () => setTimeOverride(null);
  }, [timeOverride]);
  const rows = model.rows ?? [];
  // Library panels added or changed in this session, on top of those the dashboard answered.
  const [extraLibrary, setExtraLibrary] = useState<Record<string, LinkedPanel>>({});
  const library = { ...dashboard.libraryPanels, ...extraLibrary };
  // Saved analyses linked in this session, on top of those the dashboard answered, so a new link
  // draws before the dashboard is saved.
  const [extraAnalyses, setExtraAnalyses] = useState<Record<string, LinkedAnalysis>>({});
  const analyses = { ...dashboard.analyses, ...extraAnalyses };
  const [values, setValues] = useState<VariableValues>(() => {
    const start = carriedVariables(dashboard.model.variables, picked.get(dashboard.id) ?? {});
    // Opened from an address with values: those the variables take, over earlier picks.
    return { ...start, ...fitAddressValues(dashboard.model.variables, addressValues ?? {}) };
  });
  // A new address while the view stays (a link to this same dashboard) applies its values too.
  const [seenAddress, setSeenAddress] = useState(addressValues);
  if (addressValues !== seenAddress) {
    setSeenAddress(addressValues);
    if (addressValues !== undefined) {
      const fromAddress = fitAddressValues(dashboard.model.variables, addressValues);
      setValues((v) => ({ ...v, ...fromAddress }));
    }
  }
  useEffect(() => {
    if (addressValues !== undefined) {
      onAddressValuesTaken(addressValues);
    }
  }, [addressValues, onAddressValuesTaken]);
  useEffect(() => {
    picked.set(dashboard.id, values);
  }, [picked, dashboard.id, values]);
  // The variables someone picked a value for here (the bar, a click in a panel); only those may
  // become the dashboard's defaults on save, not values the bar or an address chose.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  // The folder the settings page applied into the draft (edit mode); `undefined`: none.
  const [pendingFolder, setPendingFolder] = useState<string | null | undefined>(undefined);
  const pick = (name: string, value: VariableValue, auto = false) => {
    setValues((v) => ({ ...v, [name]: value }));
    if (!auto) setChosen((names) => (names.has(name) ? names : new Set([...names, name])));
  };
  // The values each query variable offered last, by name: what "All" stands for; or why its
  // options query failed while it has none.
  const [loadedOptions, setLoadedOptions] = useState<Record<string, LoadedOptions>>({});
  const noteOptions = (name: string, loaded: LoadedOptions) =>
    setLoadedOptions((known) =>
      JSON.stringify(known[name] ?? null) === JSON.stringify(loaded)
        ? known
        : { ...known, [name]: loaded },
    );
  // What the queries, links and repeats run with: "All" as every value or its custom value.
  const sent = useMemo(
    () => sentValues(values, model.variables, loadedOptions),
    [values, model.variables, loadedOptions],
  );
  // The query variables at "All" whose values are not there yet: what uses one waits for them
  // (or shows why they failed) instead of running with an empty list and again once they load.
  // Kept by its content, so an unrelated change (a panel moved) hands the panels the same object.
  const heldKey = JSON.stringify(heldVariables(values, model.variables, loadedOptions));
  const held = useMemo(
    (): Readonly<Record<string, string | null>> => JSON.parse(heldKey),
    [heldKey],
  );
  // Rows opened or closed while viewing; not saved.
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [refresh, setRefresh] = useState(dashboard.model.refreshSeconds ?? 0);
  // Live: the panels on screen follow pushed results instead of the automatic refresh.
  const [live, setLive] = useState<LiveChoice>("off");
  // `run` re-runs the panels (refresh, auto refresh); `manual` counts only the Refresh button,
  // which also reads variable options again.
  const [clock, setClock] = useState(() => ({ now: Date.now(), run: 0, manual: 0 }));
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The panel whose menu takes focus when the editor closes.
  const [focusAfter, setFocusAfter] = useState<string | null>(
    () => focusAfterSave.get(dashboard.id) ?? null,
  );
  useEffect(() => {
    focusAfterSave.delete(dashboard.id);
  }, [focusAfterSave, dashboard.id]);
  const editing = display.editPanel;
  useDoing(presence, {
    state: draft === null ? "watching" : "editing",
    // A panel being added has no id of its own yet.
    panelId: draft === null || editing === NEW_PANEL ? undefined : editing,
  });
  const isNewPanel = editing === NEW_PANEL;
  // The panel editor opened from the normal view: no draft, Save stores the panel at once
  // (board ContextMenus086, D11). With a draft of this tab, the editor is edit mode's as today.
  const viewEditing =
    editing !== undefined && !isNewPanel && display.fromView === true && draft === null;
  // The newer version the view editor took over after a conflict (D12), with its model: the next
  // save builds on it and Undo puts back its panel. It belongs to one opening of the editor and
  // is dropped as soon as the editor closes or shows another panel, so a later opening never
  // sends a version it did not open on.
  const [viewBase, setViewBase] = useState<Dashboard | null>(null);
  // The panel as a late save stored it while its editor stayed open.
  const [storedPanelAs, setStoredPanelAs] = useState<PanelModel | null>(null);
  const [viewBaseFor, setViewBaseFor] = useState(editing);
  if (viewBaseFor !== editing) {
    setViewBaseFor(editing);
    setViewBase(null);
    setStoredPanelAs(null);
  }
  // Its questions load while the editor is open, so they show at once when asked.
  useEffect(() => {
    if (viewEditing) {
      void LEAVE_PANEL_DIALOG.load().catch(() => undefined);
      void PANEL_CONFLICT_DIALOG.load().catch(() => undefined);
    }
  }, [viewEditing]);
  // While the panel editor or the settings stand in the grid's place, its panels' answers stay:
  // back on the dashboard only the edited panel asks again.
  useHeldResults(editing !== undefined || onSettings, [PANEL_DATA_KEY, orgId, dashboard.id]);
  // The open editor's state, read when it is left, and the panel as it was when it opened.
  const snapshot = useRef<EditorSnapshot | null>(null);
  const opened = useRef<OpenedPanel | null>(null);
  // Set by the editor's buttons just before they leave it; unset, leaving discards.
  const leaveMode = useRef<LeaveMode | null>(null);
  // A panel being added: it joins the dashboard only when it is applied.
  const [fresh, setFresh] = useState<PanelModel | null>(null);
  const draftRef = useRef(draft);
  const editingRef = useRef(editing);
  const viewEditingRef = useRef(viewEditing);
  const shownRef = useRef(dashboard);
  useEffect(() => {
    shownRef.current = dashboard;
    draftRef.current = draft;
    editingRef.current = editing;
    viewEditingRef.current = viewEditing;
  });
  // The model as last drawn, for actions that look a panel or row up: reading it from a ref
  // keeps those actions the same objects while the draft changes, so cards are not drawn again.
  const modelRef = useRef(model);
  useEffect(() => {
    modelRef.current = model;
  });

  // A kept draft comes back for someone who may edit this dashboard; for anyone else it goes.
  // (Before the editor's address below, which would otherwise start from the saved model.)
  useEffect(() => {
    if (kept === null || !permissions.loaded) {
      return;
    }
    setKeptWaits(false);
    if (canEdit) {
      // The view editor's change is no draft: only the editor takes it again.
      if (kept.fromView !== true) {
        setDraft((current) => current ?? kept.model);
      }
    } else if (!rightsUnknown) {
      setKeptEditor(undefined);
      writeDraft(owner, dashboard.id, null);
    }
  }, [kept, permissions.loaded, canEdit, rightsUnknown, owner, dashboard.id]);

  // Unsaved work keeps its version on the page: in edit mode, on the settings page with changes,
  // in the view's panel editor, and while a kept draft waits to come back. Saved, the page moves
  // on to the new version.
  const [movedOn, setMovedOn] = useState(false);
  const holding = !movedOn && (draft !== null || settingsChanged || viewEditing || keptWaits);
  const holdThis = useEffectEvent(() => hold(dashboard));
  useEffect(() => {
    if (!holding) {
      return;
    }
    holdThis();
    return () => hold(null);
  }, [holding, hold]);

  // The editor's address opens edit mode (a reload, a shared link), for those who may edit;
  // everyone else goes back to the dashboard.
  useEffect(() => {
    if (editing === undefined || !permissions.loaded) {
      return;
    }
    const fromView = display.fromView === true && !isNewPanel;
    // From the view, a save that the server would refuse (live public links) is not started.
    if (!canEdit || (fromView && dashboard.publicLinksBlockSave && draftRef.current === null)) {
      onDisplay({ editPanel: undefined });
      return;
    }
    if (!fromView) {
      setDraft((current) => current ?? dashboard.model);
    }
  }, [
    editing,
    permissions.loaded,
    canEdit,
    dashboard.model,
    dashboard.publicLinksBlockSave,
    display.fromView,
    isNewPanel,
    onDisplay,
  ]);
  useEffect(() => {
    if (editing !== undefined && !isNewPanel && draft !== null && opened.current?.id !== editing) {
      opened.current = {
        id: editing,
        panel: draft.panels.find((p) => p.id === editing),
        fresh: false,
      };
    }
  }, [editing, isNewPanel, draft]);

  // Unsaved work survives a reload of this tab: the draft, and what the open editor holds.
  // Answers whether there was work and it is kept.
  function keepDraft(): boolean {
    const current = draftRef.current;
    const state = snapshot.current;
    const key = editingRef.current;
    const editor = state === null || key === undefined ? undefined : { key, panel: state.panel() };
    const work: KeptDraft | null =
      current === null
        ? // The view editor keeps only its panel, on the saved dashboard.
          viewEditingRef.current && editor !== undefined
          ? { version: dashboard.version, model: dashboard.model, editor, fromView: true }
          : null
        : { ...draftOn(dashboard.version, dashboard.model, current), editor };
    return writeDraft(owner, dashboard.id, work) && work !== null;
  }
  useEffect(() => {
    // Nothing is written before a kept draft had its chance to come back; the view editor
    // keeps its own change (keepDraft).
    if (draft === null && ((kept !== null && !permissions.loaded) || viewEditing)) {
      return;
    }
    writeDraft(
      owner,
      dashboard.id,
      draft === null ? null : draftOn(dashboard.version, dashboard.model, draft),
    );
  }, [
    owner,
    dashboard.id,
    dashboard.version,
    dashboard.model,
    draft,
    kept,
    permissions.loaded,
    viewEditing,
  ]);
  const keepTimer = useRef(0);
  // Leaving the page (a reload, closing the tab) keeps the editor's latest change at once,
  // without waiting for the pause after typing.
  const flushDraft = useEffectEvent(() => {
    window.clearTimeout(keepTimer.current);
    if (draftRef.current !== null) {
      keepDraft();
    }
  });
  useEffect(() => {
    const onPageHide = () => flushDraft();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.clearTimeout(keepTimer.current);
    };
  }, []);

  // "?edit" opens edit mode once, and only for someone who may edit; it must not reopen it after
  // a save remounts the view. Permissions arrive after the first render, so this waits for them.
  useEffect(() => {
    if (display.edit !== true || !permissions.loaded) {
      return;
    }
    if (canEdit) {
      setDraft((current) => current ?? dashboard.model);
    }
    onDisplay({ edit: undefined });
  }, [display.edit, permissions.loaded, canEdit, dashboard.model, onDisplay]);

  // The range and what the cards run with keep their identity while they stay the same, so an
  // edit of the draft (a panel moved) does not hand every card new props.
  // "Now" for this run: the clock, minus the dashboard's now delay.
  const now = useMemo(
    () => delayedNow(clock.now, model.nowDelay, timeSettings),
    [clock.now, model.nowDelay, timeSettings],
  );
  const textRange: TextRange = useMemo(
    () =>
      display.from !== undefined && display.to !== undefined
        ? { from: display.from, to: display.to }
        : model.timeRange,
    [display.from, display.to, model.timeRange],
  );
  // Another range is resolved at the moment it is picked. The address carries the range and may
  // change a moment after a click, so the clock follows it here: set at the click, it would first
  // run every panel once more with the old range.
  const rangeText = `${textRange.from}\n${textRange.to}`;
  const [clockedRange, setClockedRange] = useState(rangeText);
  if (clockedRange !== rangeText) {
    setClockedRange(rangeText);
    setClock((c) => ({ ...c, now: Date.now() }));
  }
  const resolved = useMemo(
    () => resolveRange(textRange, now, timeSettings),
    [textRange, now, timeSettings],
  );
  // The range as asked, apart from the moment it was resolved at: a panel whose queries still run
  // leaves an automatic refresh out, but never another range (usePacedPanel).
  const asked: AskedRange = useMemo(
    () => ({
      range: JSON.stringify([textRange, model.nowDelay, timeSettings]),
      at: now,
      every: refresh,
    }),
    [textRange, model.nowDelay, timeSettings, now, refresh],
  );
  const tick = () => setClock((c) => ({ now: Date.now(), run: c.run + 1, manual: c.manual + 1 }));
  // The refresh icon turns while the run the person asked for (button or shortcut) is loading;
  // automatic and live runs leave it still (board Icons.dc.html, loading).
  const [manualRun, setManualRun] = useState<{ manual: number; run: number | null }>({
    manual: clock.manual,
    run: null,
  });
  if (clock.manual !== manualRun.manual) {
    setManualRun({ manual: clock.manual, run: clock.run });
  }
  const refreshing = useRunLoading(orgId, dashboard.id, manualRun.run);
  // A range that ends now moves with each live run; polled sources run at the refresh interval
  // chosen (the server's default without one). Paused, the panels say so and follow nothing.
  const liveOptions: PanelLiveOptions | undefined = useMemo(
    () =>
      live === "off"
        ? undefined
        : {
            moving: textRange.to.trim() === "now",
            refreshMs: refresh > 0 ? Math.max(refresh, MIN_REFRESH_SECONDS) * 1000 : undefined,
            paused: live === "paused",
          },
    [live, textRange.to, refresh],
  );

  useEffect(() => {
    if (refresh <= 0 || live !== "off") {
      return;
    }
    // A tab in the background does not refresh; it catches up when it is shown again.
    let missed = false;
    const run = () => setClock((c) => ({ ...c, now: Date.now(), run: c.run + 1 }));
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        run();
      } else {
        missed = true;
      }
    }, refresh * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && missed) {
        missed = false;
        run();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, live]);

  // TV mode: the controls hide after a while without input and come back with any.
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (display.mode === "normal") {
      setIdle(false);
      return;
    }
    let timer = window.setTimeout(() => setIdle(true), TV_IDLE_MS);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), TV_IDLE_MS);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [display.mode]);
  // Leaving a panel shown alone, by any way (the row's way back, the trail, Escape, V, the
  // browser's Back), the page stands where it stood and the focus is on that panel's menu
  // (board Panels, frame 7). Opened from an address, the panel is scrolled into view instead.
  const viewReturn = useRef<{ panelId: string; place: PagePlace } | null>(null);
  const shownAlone = useRef(display.viewPanel);
  useLayoutEffect(() => {
    const before = shownAlone.current;
    shownAlone.current = display.viewPanel;
    if (before === display.viewPanel) {
      return;
    }
    if (display.viewPanel !== undefined) {
      // The view starts at its top.
      restorePagePlace({ main: 0, document: 0 });
      return;
    }
    if (before === undefined) {
      return;
    }
    const back = viewReturn.current?.panelId === before ? viewReturn.current.place : null;
    viewReturn.current = null;
    // Once the grid is drawn again.
    window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(before)}"]`);
      if (back === null) {
        card?.scrollIntoView?.({ block: "nearest" });
      } else {
        restorePagePlace(back);
      }
      card?.querySelector<HTMLElement>(".panel-menu__button")?.focus({ preventScroll: true });
    });
  }, [display.viewPanel]);
  // Escape leaves a panel shown alone first, then kiosk or TV mode. These layers do not hold
  // back the global shortcuts (search, help, Escape): a panel shown alone and kiosk mode keep
  // them, and the palette opens over the dashboard.
  useEscapeLayer(
    display.viewPanel !== undefined && dialog === null,
    () => onDisplay({ viewPanel: undefined }),
    { blocking: false, base: true },
  );
  useEscapeLayer(
    display.viewPanel === undefined && display.mode !== "normal" && dialog === null,
    () => onDisplay({ mode: "normal" }),
    { blocking: false, base: true },
  );

  // Kiosk mode's way out is gone once it is used: the focus goes to the page's heading.
  const shownMode = useRef(display.mode);
  useEffect(() => {
    const left = shownMode.current !== "normal" && display.mode === "normal";
    shownMode.current = display.mode;
    if (left) {
      returnFocus({ element: null, around: [] });
    }
  }, [display.mode]);

  const annotations = useDashboardAnnotations({
    orgId,
    dashboardId: dashboard.id,
    // The dashboard's range and the own ranges of the time panels on screen, so a shifted panel
    // shows the annotations of the period it draws.
    ranges: resolved.ok
      ? annotationRanges(
          model.panels.map((p) => resolvePanel(p, library, analyses)),
          rows,
          (row) => (openRows[row.id] === undefined ? row.collapsed : !openRows[row.id]),
          resolved.range,
          now,
        )
      : [],
    saved: newest.model,
    values: sent,
    held,
    run: clock.run,
  });

  // Counts up when a save's dialog is left although its answer is late. That answer may still
  // come: it then never takes away what was changed since, and never moves the person. The page
  // goes on with the version it stored (`takeOver`).
  const saveRound = useRef(0);
  const viewSaveRound = useRef(0);
  const onPage = useRef(false);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  // The last version stored from here and the one it was made on, when nothing came between: a
  // save sent before its answer was known must not conflict with it.
  const ownSave = useRef<{ from: number; version: number } | null>(null);
  const storedHere = (from: number, saved: Dashboard) => {
    ownSave.current = saved.version === from + 1 ? { from, version: saved.version } : null;
  };
  const isOwn = (current: Dashboard | null, from: number): current is Dashboard => {
    const own = ownSave.current;
    return own !== null && own.version === current?.version && own.from === from;
  };
  // How many late saves arrived.
  const [arrived, setArrived] = useState(0);
  /**
   * A late answer: the page goes on with the stored version. An unsaved draft stays and counts
   * against it; one that holds nothing more than was sent, or nothing at all, becomes it. Runs
   * from the callbacks of a mutation that was let go, so it reads refs only.
   */
  function takeOver(saved: Dashboard, sent: DashboardModel | null) {
    const text = (model: DashboardModel | null) => JSON.stringify(model);
    const plain = [text(shownRef.current.model), ...(sent === null ? [] : [text(sent)])];
    goOnWith(saved);
    if (draftRef.current === null) {
      setValues((v) => carriedVariables(saved.model.variables, v));
    } else {
      setDraft((d) => (d !== null && plain.includes(text(d)) ? saved.model : d));
    }
  }
  const save = useMutation({
    // Without a connection it fails at once and says so, instead of waiting to be sent later.
    networkMode: "always",
    mutationFn: ({
      next,
      version,
      message,
      folderId,
    }: {
      next: DashboardModel;
      version: number;
      message: string;
      folderId?: string | null | undefined;
      finish?: boolean | undefined;
      /** `saveRound` when it was sent. */
      round: number;
    }) => saveDashboard(orgId, dashboard.id, { model: next, version, message, folderId }),
    onSuccess: async (saved, { next, version, folderId, finish, round }) => {
      if (saved !== null) {
        storedHere(version, saved);
      }
      // The answer is the new version: the page goes on with it even when the read below fails.
      // It leaves out how long a panel's answer may take.
      const store = () => {
        if (saved !== null) {
          queryClient.setQueryData(dashboardQuery(orgId, dashboard.id).queryKey, {
            ...saved,
            answerWithinMs: saved.answerWithinMs ?? dashboard.answerWithinMs,
          });
        }
        return queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
      };
      if (round !== saveRound.current) {
        if (onPage.current && saved !== null) {
          const stored =
            draftRef.current === null || JSON.stringify(draftRef.current) === JSON.stringify(next);
          takeOver(saved, next);
          setPendingFolder((folder) => (folder === folderId ? undefined : folder));
          setArrived((n) => n + 1);
          // Only the dialogs of saving: a conflict with this very version, and a save with nothing
          // left to store. Any other dialog stays as it is.
          setDialog((open) =>
            open?.kind === "conflict" && open.current.version === saved.version
              ? null
              : open?.kind === "save"
                ? stored
                  ? null
                  : { ...open, base: saved.version }
                : open,
          );
        }
        await store();
        return;
      }
      setDialog(null);
      setMovedOn(true);
      // Saved: what was picked so far is no longer a pending choice of new defaults.
      setChosen(new Set());
      if (finish === true) {
        setDraft(null);
      } else {
        // Edit mode goes on in the view of the new version, from the dashboard as stored, so
        // nothing counts as unsaved and the toolbar keeps its buttons where they were.
        editAfterSave.set(dashboard.id, dashboard.version);
      }
      await store();
      // Saved from the settings page: back to the dashboard with the new settings.
      if (onSettings) {
        settingsDirty.current = false;
        await navigate({
          to: "/dashboards/$dashboardId",
          params: { dashboardId: dashboard.id },
          search: (prev) => ({ ...prev, section: undefined }),
        });
      }
    },
    onError: async (error, { next, version, message, folderId, finish, round }) => {
      if (round !== saveRound.current) {
        if (!isOwn(storedOf(error), version)) {
          showErrorToast(saveErrorText(t, error));
        }
        return;
      }
      if (isApiError(error, "version_conflict")) {
        // The answer carries the stored dashboard as `current`; only when it is missing or
        // unreadable is it read again.
        const current =
          dashboardFromBody(error.current) ??
          (await fetchDashboard(orgId, dashboard.id).catch(() => null));
        if (isOwn(current, version)) {
          save.mutate({ next, version: current.version, message, folderId, finish, round });
          return;
        }
        if (current !== null) {
          save.reset();
          setDialog({ kind: "conflict", current, message, folderId, finish });
        }
      }
    },
  });
  const saveLate = useLate(save.isPending);
  /** Leaves the save dialogs; an answer that is still to come finds its round over. */
  function leaveSave() {
    saveRound.current += 1;
    save.reset();
  }
  function saveCopy() {
    leaveSave();
    setDialog({ kind: "saveAs" });
  }
  const remove = useMutation({
    mutationFn: () => deleteDashboard(orgId, dashboard.id),
    onSuccess: async () => {
      // Deleted from the settings page: their pending changes go with the dashboard.
      settingsDirty.current = false;
      await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
      await navigate({ to: "/dashboards/trash" });
    },
  });

  const restore = useMutation({
    mutationFn: () => restoreDashboard(orgId, dashboard.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] }),
  });

  const librarySave = useMutation({
    mutationFn: async ({ panel }: { panel: PanelModel; isNew: boolean }) => {
      const id = panel.libraryPanelId ?? "";
      const linked = library[id];
      return saveLibraryPanel(orgId, id, {
        name: linked?.name ?? panel.title,
        panel,
        version: linked?.version ?? 0,
      });
    },
    onSuccess: async (saved, { panel, isNew }) => {
      setExtraLibrary((current) => ({
        ...current,
        [saved.id]: { id: saved.id, name: saved.name, version: saved.version, model: saved.panel },
      }));
      applyPanel(linkedPlace(panel), isNew);
      await queryClient.invalidateQueries({ queryKey: [LIBRARY_PANELS_KEY, orgId] });
    },
  });

  const changeDraft = (change: (current: DashboardModel) => DashboardModel) =>
    setDraft((current) => (current === null ? current : change(current)));

  // Undo in a toast may come after the dashboard was saved: the change goes into the draft there
  // is then, or starts one. A change that has nothing to take back leaves everything as it is.
  const takeBack = useEffectEvent((change: (current: DashboardModel) => DashboardModel) => {
    if (!canEdit) {
      return;
    }
    setDraft((current) => {
      const from = current ?? dashboard.model;
      const next = change(from);
      return next === from ? current : next;
    });
  });
  useEffect(() => draftUndo.connect((change) => takeBack(change)), [draftUndo]);

  // Saving one panel from the editor opened in the view (board ContextMenus086, frames 10-12).
  const [viewSaveError, setViewSaveError] = useState<string | null>(null);
  const [panelConflict, setPanelConflict] = useState<{
    current: Dashboard;
    mine: PanelModel;
  } | null>(null);
  // Where a navigation the leave question held goes once the panel is saved.
  const afterSave = useRef<(() => void) | null>(null);
  const viewSave = useMutation({
    networkMode: "always",
    mutationFn: async ({
      panel,
      onTop,
      version,
    }: {
      panel: PanelModel;
      onTop?: boolean;
      /** The version the editor is on. */
      version: number;
      /** `viewSaveRound` when it was sent. */
      round: number;
    }) => {
      const linked = panel.libraryPanelId === undefined ? undefined : library[panel.libraryPanelId];
      const opened = dashboard.model.panels.find((p) => p.id === panel.id);
      if (linked !== undefined && contentChanged(panel, linked)) {
        // A library panel: its content goes to the library, for every dashboard that uses it.
        const saved = await saveLibraryPanel(orgId, linked.id, {
          name: linked.name,
          panel,
          version: linked.version,
        });
        setExtraLibrary((current) => ({
          ...current,
          [saved.id]: {
            id: saved.id,
            name: saved.name,
            version: saved.version,
            model: saved.panel,
          },
        }));
        void queryClient.invalidateQueries({ queryKey: [LIBRARY_PANELS_KEY, orgId] });
        const slot = linkedPlace(panel);
        if (opened !== undefined && JSON.stringify(linkedPlace(opened)) === JSON.stringify(slot)) {
          return { panel, saved: null, library: true, before: undefined };
        }
      }
      const stored = storedPanel(linked === undefined ? panel : linkedPlace(panel));
      const saved = await savePanel(orgId, dashboard.id, {
        panel: stored,
        version,
        message: t("dashboards.editor.message", { title: panelTitle(panel) }),
        onTop,
      });
      // What Undo puts back: the panel as it stood in the version this one went onto.
      const replaced =
        onTop === true
          ? panelConflict?.current.model.panels
          : (viewBase?.model ?? dashboard.model).panels;
      const before = replaced?.find((p) => p.id === panel.id);
      return {
        panel,
        saved,
        library: linked !== undefined,
        before: before === undefined ? undefined : storedPanel(before),
      };
    },
    onSuccess: async ({ panel, saved, library: isLibrary, before }, { version: from, round }) => {
      const stored = saved?.dashboard;
      if (stored !== undefined) {
        storedHere(from, stored);
      }
      if (round !== viewSaveRound.current) {
        // The person stays where they are. An editor still open on the panel goes on from what was
        // stored; so does a draft, unless it lacks what someone else saved in between.
        if (onPage.current) {
          if (viewEditingRef.current && editingRef.current === panel.id) {
            setStoredPanelAs(panel);
          }
          if (
            stored !== undefined &&
            (draftRef.current === null || stored.version === shownRef.current.version + 1)
          ) {
            takeOver(stored, null);
            setViewBase(null);
            setPanelConflict((open) => (open?.current.version === stored.version ? null : open));
          }
        }
      } else {
        setPanelConflict(null);
        leaveMode.current = "keep";
        focusAfterSave.set(dashboard.id, panel.id);
        const proceed = afterSave.current;
        afterSave.current = null;
        writeDraft(owner, dashboard.id, null);
        if (proceed !== null) {
          proceed();
        } else {
          await navigate({
            to: "/dashboards/$dashboardId",
            params: { dashboardId: dashboard.id },
            search: (prev: DashboardSearch) => ({ ...prev, edit: undefined, origin: undefined }),
          });
        }
      }
      const title = panelTitle(panel);
      const version = saved?.dashboard.version;
      showToast({
        message:
          saved === null || version === undefined
            ? t("dashboards.editor.savedLibrary", { title })
            : saved.rebasedOn !== null
              ? t("dashboards.editor.savedOnTop", {
                  version: String(saved.rebasedOn.version),
                  name: saved.rebasedOn.byName ?? t("dashboards.panelConflict.someone"),
                })
              : t("dashboards.editor.savedPanel", { title, version: String(version) }),
        // Undo stores the panel as it was, as a new version, only while nobody saved after.
        undo:
          isLibrary || before === undefined || version === undefined
            ? undefined
            : () =>
                void savePanel(orgId, dashboard.id, {
                  panel: before,
                  version,
                  message: t("dashboards.editor.undoMessage", { title }),
                  exact: true,
                })
                  .then(() => queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] }))
                  .catch(() => showErrorToast(t("dashboards.editor.undoGone"))),
      });
      await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
    },
    onError: async (error, { panel, onTop, version, round }) => {
      if (round !== viewSaveRound.current) {
        if (!isOwn(storedOf(error), version)) {
          showErrorToast(saveErrorText(t, error));
        }
        return;
      }
      if (isApiError(error, "version_conflict")) {
        const current =
          dashboardFromBody(error.current) ??
          (await fetchDashboard(orgId, dashboard.id).catch(() => null));
        if (isOwn(current, version)) {
          viewSave.mutate({
            panel,
            ...(onTop === true ? { onTop } : {}),
            version: current.version,
            round,
          });
          return;
        }
        if (current !== null) {
          setPanelConflict({ current, mine: panel });
          return;
        }
      }
      // A navigation held by the leave question stays here, with the reason in the editor.
      afterSave.current = null;
      if (blockerRef.current?.status === "blocked") {
        blockerRef.current.reset();
      }
      setViewSaveError(
        isApiError(error, "version_conflict")
          ? t("libraryPanels.changed")
          : saveErrorText(t, error),
      );
    },
  });

  const viewSaveLate = useLate(viewSave.isPending);
  const sendPanel = (panel: PanelModel, onTop = false) =>
    viewSave.mutate({
      panel,
      ...(onTop ? { onTop } : {}),
      version: viewBase?.version ?? dashboard.version,
      round: viewSaveRound.current,
    });
  /** As `leaveSave`, for the dialogs of a panel edited from the view. */
  function leaveViewSave() {
    viewSaveRound.current += 1;
    afterSave.current = null;
    viewSave.reset();
  }

  /** From the view editor into edit mode: the change goes into a draft (Mehr, D11). */
  function continueInEdit(panel: PanelModel) {
    leaveMode.current = "keep";
    setDraft(dashboard.model);
    onPanelApply(panel, false);
    onDisplay({ editPanel: undefined });
  }

  /** The panel as edited, as JSON on the clipboard: kept when a save cannot go through. */
  async function copyPanelJson(panel: PanelModel) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(storedPanel(panel), null, 2));
      showToast({ message: t("dashboards.editor.changeCopied") });
    } catch {
      showErrorToast(t("dashboards.editor.copyFailed"));
    }
  }

  // Also in edit mode the range only changes the view: the save dialog asks whether it becomes
  // the dashboard's default.
  function onRangeChange(range: TextRange) {
    onDisplay({ from: range.from, to: range.to });
    // The same range again: only its moment moves on.
    if (range.from === textRange.from && range.to === textRange.to) {
      setClock((c) => ({ ...c, now: Date.now() }));
    }
  }

  // Counts the presses on the canvas' add button, which opens the rail's Add pane.
  const [addRequest, setAddRequest] = useState(0);
  // The type chosen in the rail's Add pane for the panel about to be added.
  const [pendingType, setPendingType] = useState<string | undefined>(undefined);

  function newPanel(type = "timeseries"): PanelModel {
    return {
      id: newPanelId(),
      type,
      title: "",
      grid: { x: 0, y: sectionBottom(model.panels, null, rows), ...NEW_PANEL_GRID },
      targets: [],
      transformations: [],
      options: {},
      fieldConfig: {},
    };
  }

  // Adding a panel: one made now (or the one kept from a reload), outside the draft.
  const startFresh = useEffectEvent(() => {
    const panel = keptEditor?.key === NEW_PANEL ? keptEditor.panel : newPanel(pendingType);
    setPendingType(undefined);
    setFresh(panel);
    opened.current = { id: panel.id, panel: undefined, fresh: true };
  });
  useEffect(() => {
    if (isNewPanel && draft !== null && fresh === null) {
      startFresh();
    }
  }, [isNewPanel, draft, fresh]);

  /** A new panel opens in the editor at its own address; it joins the dashboard on Apply. */
  function addPanel(type?: string) {
    setPendingType(type);
    onDisplay({ editPanel: NEW_PANEL });
  }

  /** Puts the panel the editor opened back as it was (a new one never joined the draft). */
  function restorePanel(before: OpenedPanel | null) {
    const panel = before?.panel;
    if (before === null || before.fresh || panel === undefined) {
      return;
    }
    changeDraft((m) => ({
      ...m,
      panels: m.panels.map((p) => (p.id === before.id && p !== panel ? panel : p)),
    }));
  }

  function annotationLoadFailed() {
    // Closed again, with the reason; opening it once more tries anew.
    setDialog(null);
    showErrorToast(t("dashboards.annotationLoadFailed"));
  }

  function leaveEditor(mode: LeaveMode) {
    leaveMode.current = mode;
    onDisplay({ editPanel: undefined });
  }

  function applyPanel(applied: PanelModel, isNew: boolean) {
    // Duplicates, copies, the kept draft and the JSON model never carry what the panel draws
    // from a saved analysis or a template.
    const panel = storedPanel(applied);
    changeDraft((m) => {
      let panels = isNew
        ? [...m.panels, panel]
        : m.panels.map((p) => (p.id === panel.id ? panel : p));
      // A panel moved into another row goes to the bottom of that row.
      const before = m.panels.find((p) => p.id === panel.id);
      if (!isNew && before !== undefined && before.rowId !== panel.rowId) {
        const others = panels.filter((p) => p.id !== panel.id);
        const y = sectionBottom(others, panel.rowId ?? null, m.rows ?? []);
        panels = panels.map((p) => (p.id === panel.id ? { ...p, grid: { ...p.grid, y } } : p));
      }
      return { ...m, panels };
    });
    // Only the library dialog that led here closes. Leaving the editor applies its change once
    // the navigation has settled, and a dialog opened in the meantime (Save) stays open.
    setDialog((current) =>
      current !== null && LIBRARY_DIALOGS.has(current.kind) ? null : current,
    );
  }

  /** The editor's Apply: a library panel with new content asks first, then saves it. */
  function onPanelApply(panel: PanelModel, isNew: boolean) {
    const linked = panel.libraryPanelId === undefined ? undefined : library[panel.libraryPanelId];
    if (linked !== undefined && contentChanged(panel, linked)) {
      librarySave.reset();
      setDialog({ kind: "librarySave", panel, isNew });
      return;
    }
    applyPanel(linked === undefined ? panel : linkedPlace(panel), isNew);
  }

  // Leaving the editor: Back, Apply and Esc put its change into the draft (a new panel joins
  // it); Discard, the browser's back button and links leave the panel as it was.
  const onEditorLeft = useEffectEvent((left: string) => {
    const state = snapshot.current;
    const before = opened.current;
    const mode = leaveMode.current ?? "discard";
    const wasNew = left === NEW_PANEL;
    snapshot.current = null;
    opened.current = null;
    leaveMode.current = null;
    window.clearTimeout(keepTimer.current);
    setKeptEditor(undefined);
    if (wasNew) {
      setFresh(null);
    }
    if (mode === "discard") {
      restorePanel(before);
    } else if (mode === "apply" && state !== null && (wasNew || state.id === left)) {
      if (wasNew || state.changed()) {
        onPanelApply(state.panel(), wasNew);
      }
    }
    keepDraft();
    // Focus goes back to the panel that was edited (a new one that was applied included).
    const back = wasNew ? (mode === "apply" ? state?.id : undefined) : left;
    setFocusAfter(back ?? null);
  });
  // Focus goes to that panel's menu once the dashboard is drawn again after the editor.
  useEffect(() => {
    if (editing !== undefined || focusAfter === null) {
      return;
    }
    const button = document.querySelector<HTMLElement>(
      `[data-panel-id="${CSS.escape(focusAfter)}"] .panel-menu__button`,
    );
    button?.focus();
    setFocusAfter(null);
  });
  const lastEditing = useRef(editing);
  useEffect(() => {
    const left = lastEditing.current;
    lastEditing.current = editing;
    if (left !== undefined && left !== editing) {
      onEditorLeft(left);
    }
  }, [editing]);

  function addRow() {
    changeDraft((m) => ({
      ...m,
      rows: [
        ...(m.rows ?? []),
        {
          id: newPanelId(),
          title: t("dashboardTools.rows.defaultTitle", { n: (m.rows ?? []).length + 1 }),
          collapsed: false,
        },
      ],
    }));
  }

  /** Removes a row; its panels stay, below the panels outside every row. */
  function removeRow(row: RowModel) {
    changeDraft((m) => {
      const remaining = (m.rows ?? []).filter((r) => r.id !== row.id);
      const base = sectionBottom(m.panels, null, m.rows ?? []);
      const panels = m.panels.map((p) => {
        if (p.rowId !== row.id) return p;
        const { rowId: _row, ...rest } = p;
        return { ...rest, grid: { ...p.grid, y: base + p.grid.y } };
      });
      const next = { ...m, panels };
      if (remaining.length > 0) {
        next.rows = remaining;
      } else {
        delete next.rows;
      }
      return next;
    });
    setDialog(null);
  }

  // A folder chosen in the settings and applied into the draft; Save moves the dashboard there.
  // Out of edit mode (saved or discarded) it is gone with the draft.
  if (draft === null && pendingFolder !== undefined) {
    setPendingFolder(undefined);
  }
  const movingTo = draft === null ? undefined : pendingFolder;
  const dirty =
    draft !== null &&
    (JSON.stringify(draft) !== JSON.stringify(dashboard.model) || movingTo !== undefined);
  // In edit mode, the range and values on screen may become the dashboard's defaults on save.
  const rangeChanged =
    draft !== null &&
    (textRange.from !== draft.timeRange.from || textRange.to !== draft.timeRange.to);
  const valuesChanged = draft !== null && valuesDifferFromDefaults(draft.variables, values, chosen);
  // A newer version than the one being edited: with nothing changed yet, edit mode goes on in it;
  // otherwise the page says so and Save asks.
  const outdated = newest.version > dashboard.version;
  const untouched =
    draft !== null &&
    !dirty &&
    !valuesChanged &&
    !settingsChanged &&
    editing === undefined &&
    dialog === null;
  useEffect(() => {
    if (outdated && untouched) {
      editAfterSave.set(dashboard.id, dashboard.version);
      setMovedOn(true);
    }
  }, [outdated, untouched, editAfterSave, dashboard.id, dashboard.version]);
  /** Puts back what `changedDefaults` names: the range and the values the dashboard opens with. */
  function resetDefaults() {
    if (rangeChanged) {
      onDisplay({ from: undefined, to: undefined });
    }
    const start = Object.entries(initialVariables(dashboard.model.variables));
    const back = Object.fromEntries(start.filter(([name]) => chosen.has(name)));
    setValues((v) => ({ ...v, ...back }));
    setChosen(new Set());
  }
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  });
  // Leaving the dashboard with nothing changed keeps no draft for later.
  const forgetUnchanged = useEffectEvent(() => {
    if (!dirtyRef.current && !(snapshot.current?.changed() ?? false)) {
      writeDraft(owner, dashboard.id, null);
    }
  });
  useEffect(() => () => forgetUnchanged(), []);
  // Leaving the dashboard with unsaved changes asks first; so does leaving the editor without
  // its buttons (the browser's back button) when that would drop a change to the panel.
  const editorChanged = () => snapshot.current?.changed() ?? false;
  const unsaved = () => dirtyRef.current || editorChanged() || settingsDirty.current;
  const here = `/dashboards/${dashboard.id}`;
  const settingsPath = `${here}/settings`;
  const staysHere = (pathname: string) =>
    pathname === here || pathname === `${here}/settings` || pathname.startsWith(`${here}/panels/`);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next, action }) => {
      // Back and Forward under an open dialog or overlay act on that layer first (its own guard
      // holds the navigation); the leave question comes with the next press.
      if ((action === "BACK" || action === "FORWARD") && hasBackGuard()) {
        return false;
      }
      // The session ended: what this tab keeps is there again after signing in. Changes on the
      // settings page are not kept, so they still ask.
      if (signsInAgain(next) && unsaved() && !settingsDirty.current && keepDraft()) {
        return false;
      }
      // The view editor asks wherever the way goes (D13): Back, Esc, the trail, a link.
      if (viewEditingRef.current) {
        return (
          current.pathname.startsWith(`${here}/panels/`) &&
          leaveMode.current === null &&
          editorChanged()
        );
      }
      // Leaving the settings page with changes made there asks, wherever it goes. Moving between
      // its sections stays on the page.
      if (
        current.pathname === settingsPath &&
        next.pathname !== settingsPath &&
        settingsDirty.current
      ) {
        return true;
      }
      if (staysHere(next.pathname)) {
        const fromEditor = current.pathname.startsWith(`${here}/panels/`);
        return fromEditor && leaveMode.current === null && editorChanged();
      }
      return unsaved();
    },
    // A reload keeps the view editor's change in the tab; it needs no question.
    enableBeforeUnload: () => !viewEditingRef.current && unsaved(),
    withResolver: true,
    // One guard for the dashboard and its settings page, so leaving asks once.
    disabled: draft === null && !onSettings && !viewEditing,
  });
  const blockerRef = useRef(blocker);
  useEffect(() => {
    blockerRef.current = blocker;
  });
  // A change kept from a reload comes back into the view editor, and says so once.
  const toldRestored = useRef(false);
  useEffect(() => {
    if (viewEditing && keptEditor?.key === editing && !toldRestored.current) {
      toldRestored.current = true;
      showToast({ message: t("dashboards.editor.restored") });
    }
  }, [viewEditing, keptEditor, editing, t]);
  const leavingSettings =
    blocker.status === "blocked" &&
    blocker.current.pathname === settingsPath &&
    staysHere(blocker.next.pathname);
  const droppingPanel =
    blocker.status === "blocked" &&
    !viewEditing &&
    !leavingSettings &&
    staysHere(blocker.next.pathname);
  const inEditMode = draft !== null;
  // The panel the inspector shows while editing; gone with edit mode or with the panel.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedPanel =
    inEditMode && selectedId !== null ? model.panels.find((p) => p.id === selectedId) : undefined;
  if (selectedId !== null && selectedPanel === undefined) {
    setSelectedId(null);
  }
  const panelTitle = (panel: PanelModel) =>
    panel.title === "" ? t("dashboards.panel.untitled") : panel.title;

  /** A copy of the panel right below it; the toast offers to take it back. */
  function duplicatePanel(id: string) {
    const source = modelRef.current.panels.find((p) => p.id === id);
    if (source === undefined) {
      return;
    }
    const copyId = newPanelId();
    const add = (m: DashboardModel): DashboardModel => {
      const from = m.panels.find((p) => p.id === id);
      if (from === undefined) {
        return m;
      }
      const copy = { ...structuredClone(from), id: copyId };
      copy.grid.y = from.grid.y + from.grid.h;
      return {
        ...m,
        panels: placeInSection([...m.panels, copy], copy.id, copy.grid, m.rows ?? []),
      };
    };
    const before = modelRef.current;
    changeDraft(add);
    setSelectedId(copyId);
    focusPanelSoon(copyId);
    draftUndo.offer(
      t("dashboardTools.panel.duplicated", { title: panelTitle(source) }),
      withoutPanel(copyId, before, add(before)),
    );
  }

  /** Removes the panel from the draft; the toast offers to put it back where it was. */
  function removePanel(id: string) {
    const panels = modelRef.current.panels;
    const at = panels.findIndex((p) => p.id === id);
    const removed = panels[at];
    if (removed === undefined) {
      return;
    }
    changeDraft((m) => ({ ...m, panels: m.panels.filter((p) => p.id !== id) }));
    draftUndo.offer(t("dashboardTools.panel.removed", { title: panelTitle(removed) }), (m) => {
      if (m.panels.some((p) => p.id === id)) {
        return m;
      }
      // Its row may be gone meanwhile; then it comes back outside every row.
      let back = removed;
      if (removed.rowId !== undefined && !(m.rows ?? []).some((r) => r.id === removed.rowId)) {
        const { rowId: _row, ...outside } = removed;
        back = outside;
      }
      const next = [...m.panels];
      next.splice(Math.min(at, next.length), 0, back);
      return { ...m, panels: placeInSection(next, back.id, back.grid, m.rows ?? []) };
    });
  }

  /** Once drawn, scrolls the panel in and moves focus to its menu button. */
  function focusPanelSoon(id: string) {
    window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(id)}"]`);
      card?.scrollIntoView?.({ block: "nearest" });
      card?.querySelector<HTMLElement>(".panel-menu__button")?.focus();
    });
  }

  /** Focus after a panel is gone: the menu of the panel named, else the canvas' add button. */
  function focusAfterRemoval(nextId: string | undefined) {
    window.requestAnimationFrame(() => {
      const next =
        nextId === undefined
          ? null
          : document.querySelector<HTMLElement>(
              `[data-panel-id="${CSS.escape(nextId)}"] .panel-menu__button`,
            );
      (next ?? document.querySelector<HTMLElement>("[data-canvas-add]"))?.focus();
    });
  }

  /** Takes an added panel away again; the panels it pushed down go back to their places. */
  function withoutPanel(id: string, before: DashboardModel, after: DashboardModel) {
    return (m: DashboardModel): DashboardModel =>
      m.panels.some((p) => p.id === id)
        ? {
            ...m,
            panels: putBack(
              m.panels.filter((p) => p.id !== id),
              before.panels,
              after.panels,
            ),
          }
        : m;
  }

  /** Keeps the panel to paste here or into another dashboard, with what it links to. */
  function copyToClipboard(id: string) {
    const panel = modelRef.current.panels.find((p) => p.id === id);
    if (panel === undefined) {
      return;
    }
    copyPanel({
      orgId,
      panel,
      library: panel.libraryPanelId === undefined ? undefined : library[panel.libraryPanelId],
      analysis: panel.analysisId === undefined ? undefined : analyses[panel.analysisId],
    });
    showToast({
      message: t("dashboardTools.panel.copied", {
        title: panelTitle(panel),
        keys: shortcutText("panel.paste"),
      }),
    });
  }

  /** The copied panel as a new one at the end of the panels outside every row. */
  function pastePanel() {
    const entry = copiedPanel(orgId);
    if (entry === null) {
      return;
    }
    const { library: linked, analysis } = entry;
    if (linked !== undefined) {
      setExtraLibrary((current) => ({ ...current, [linked.id]: linked }));
    }
    if (analysis !== undefined) {
      setExtraAnalyses((current) => ({ ...current, [analysis.id]: analysis }));
    }
    const pasteId = newPanelId();
    const add = (m: DashboardModel): DashboardModel => {
      const { rowId: _row, ...rest } = structuredClone(entry.panel);
      const grid = { ...rest.grid, x: 0, y: sectionBottom(m.panels, null, m.rows ?? []) };
      const panel = { ...rest, id: pasteId, grid };
      return {
        ...m,
        panels: placeInSection([...m.panels, panel], pasteId, grid, m.rows ?? []),
      };
    };
    const before = modelRef.current;
    changeDraft(add);
    setSelectedId(pasteId);
    focusPanelSoon(pasteId);
    draftUndo.offer(
      t("dashboardTools.panel.pasted", { title: panelTitle(entry.panel) }),
      withoutPanel(pasteId, before, add(before)),
    );
  }

  const editActions = !inEditMode
    ? undefined
    : {
        onEdit: (id: string) => onDisplay({ editPanel: id }),
        onDuplicate: (id: string) => duplicatePanel(id),
        onRemove: (id: string) => removePanel(id),
        onGrid: (id: string, grid: { x: number; y: number; w: number; h: number }) =>
          changeDraft((m) => {
            const panels = arrangeInSection(m.panels, id, grid, m.rows ?? []);
            // An arrange that leaves the panel where it is changes nothing.
            return panels === m.panels ? m : { ...m, panels: [...panels] };
          }),
        onCopy: (id: string) => {
          const panel = modelRef.current.panels.find((p) => p.id === id);
          if (panel !== undefined) setDialog({ kind: "copy", panel });
        },
        onRowMove: (from: number, to: number) =>
          changeDraft((m) => ({ ...m, rows: moveRow(m.rows ?? [], from, to) })),
        onRowEdit: (rowId: string) => {
          const row = (modelRef.current.rows ?? []).find((r) => r.id === rowId);
          if (row !== undefined) setDialog({ kind: "row", row });
        },
        onRowRemove: (rowId: string) => {
          const row = (modelRef.current.rows ?? []).find((r) => r.id === rowId);
          if (row !== undefined) setDialog({ kind: "removeRow", row });
        },
        onRowToggle: (rowId: string) =>
          changeDraft((m) => ({
            ...m,
            rows: (m.rows ?? []).map((r) =>
              r.id === rowId ? { ...r, collapsed: !r.collapsed } : r,
            ),
          })),
        selectedId,
        onSelect: (id: string) => setSelectedId(id),
      };
  /** Closes the inspector's drawer; focus goes back to the panel it showed. */
  function closeInspector() {
    const id = selectedId;
    setSelectedId(null);
    if (id !== null) {
      window.requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(id)}"] .panel-menu__button`)
          ?.focus(),
      );
    }
  }
  // One sheet beside the panels: selecting a panel while editing takes the comments' place.
  const comments = use(CommentsContext);
  const commentsOpen = useCommentsButton()?.open === true;
  useEffect(() => {
    if (selectedId !== null) {
      comments?.close();
    }
  }, [selectedId, comments]);
  const inspector =
    editActions === undefined || selectedPanel === undefined ? null : (
      <PanelInspector
        key={selectedPanel.id}
        orgId={orgId}
        panel={selectedPanel}
        rows={rows}
        variables={model.variables}
        libraryName={
          selectedPanel.libraryPanelId === undefined
            ? undefined
            : library[selectedPanel.libraryPanelId]?.name
        }
        actions={{
          onChange: (change) =>
            changeDraft((m) => ({
              ...m,
              panels: m.panels.map((p) => (p.id === selectedPanel.id ? change(p) : p)),
            })),
          onGrid: (grid) => editActions.onGrid(selectedPanel.id, grid),
          onEdit: () => editActions.onEdit(selectedPanel.id),
          onDuplicate: () => editActions.onDuplicate(selectedPanel.id),
          onCopy: () => copyToClipboard(selectedPanel.id),
          onRemove: () => {
            // Focus moves on to the next card (or the one before), not to the page.
            const cards = [...document.querySelectorAll<HTMLElement>("[data-panel-id]")];
            const at = cards.findIndex((c) => c.dataset.panelId === selectedPanel.id);
            const nextId = (cards[at + 1] ?? cards[at - 1])?.dataset.panelId;
            setSelectedId(null);
            editActions.onRemove(selectedPanel.id);
            focusAfterRemoval(nextId);
          },
          onMakeLibrary: () => setDialog({ kind: "makeLibrary", panel: selectedPanel }),
          onClose: closeInspector,
        }}
      />
    );

  // The panel shortcuts while editing the dashboard itself: E, Ctrl+D, Ctrl+C, Ctrl+V, Delete.
  // They act on the panel whose card holds focus, else on the selected one; with neither, E
  // opens the panel under the pointer, one step from the dashboard to the editor.
  // V and I on the panel with the focus or the pointer, in the normal view and in edit mode; V
  // leaves a panel shown alone.
  usePanelViewKeys(
    editing === undefined && !onSettings && dialog === null,
    display.viewPanel === undefined ? undefined : () => onDisplay({ viewPanel: undefined }),
  );
  usePanelShortcuts(
    editActions !== undefined && editing === undefined && !onSettings && dialog === null,
    (shortcut: PanelShortcut, focusedId: string | null, hoveredId: string | null) => {
      if (editActions === undefined) {
        return false;
      }
      if (shortcut === "paste") {
        if (copiedPanel(orgId) === null) {
          return false;
        }
        pastePanel();
        return true;
      }
      const panels = modelRef.current.panels;
      const candidates =
        shortcut === "edit" ? [focusedId, selectedId, hoveredId] : [focusedId, selectedId];
      const id = candidates.find(
        (candidate) => candidate !== null && panels.some((p) => p.id === candidate),
      );
      if (id === undefined || id === null) {
        return false;
      }
      if (shortcut === "edit") {
        editActions.onEdit(id);
      } else if (shortcut === "duplicate") {
        duplicatePanel(id);
      } else if (shortcut === "copy") {
        copyToClipboard(id);
      } else {
        // Focus on the removed card, or in its inspector (which goes with it), goes on to the
        // next card (or the one before), else to the add button at the canvas' end.
        const cards = [...document.querySelectorAll<HTMLElement>("[data-panel-id]")];
        const at = cards.findIndex((c) => c.dataset.panelId === id);
        const active = document.activeElement;
        const hadFocus =
          cards[at]?.contains(active) === true ||
          (selectedId === id && active?.closest(".inspector") != null);
        const nextId = (cards[at + 1] ?? cards[at - 1])?.dataset.panelId;
        if (selectedId === id) {
          setSelectedId(null);
        }
        removePanel(id);
        if (hadFocus) {
          focusAfterRemoval(nextId);
        }
      }
      return true;
    },
  );

  async function exportJson() {
    const sources = await queryClient.fetchQuery(datasourcesQuery(orgId)).catch(() => []);
    downloadJson(model.title, buildExport(model, library, sources, analyses));
    const missing = missingAnalyses(model, analyses);
    if (missing > 0) {
      showToast({ message: t("analyses.export.missing", { count: missing }) });
    }
  }

  // Panels may set a variable the dashboard defines (a node click setting $customerId).
  const host = {
    orgId,
    userId,
    dashboardId: dashboard.id,
    linkValues: sent,
    linkRange: { from: textRange.from, to: textRange.to },
    openInExplore: (datasourceId: string, query: unknown) => {
      handOffToExplore({ datasourceId, query });
      void navigate({ to: "/explore", search: {} });
    },
    variables: {
      ...clickTargets(model.variables),
      set: (name: string, value: string) => pick(name, value),
      setMany: (name: string, list: readonly string[]) => pick(name, [...list]),
      loadedOptions: (name: string) => {
        if (model.variables.find((v) => v.name === name)?.type !== "query") {
          return undefined;
        }
        // The options the variable's picker loaded last, for this dashboard.
        const latest = queryClient
          .getQueryCache()
          .findAll({ queryKey: ["variable-options", orgId, dashboard.id, name] })
          .filter((q) => q.state.data !== undefined)
          .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
        const data = latest?.state.data as { options?: { value: string }[] } | undefined;
        return (data?.options ?? []).map((o) => o.value);
      },
    },
    // A plugin panel's `range` event, as the time picker sets a range; never into an open draft.
    ...(draft === null
      ? {
          setRange: (from: number, to: number) =>
            onRangeChange({ from: toStoredAbsolute(from), to: toStoredAbsolute(to) }),
        }
      : {}),
  };

  const gridQuery = useMemo(
    () => ({
      orgId,
      dashboardId: dashboard.id,
      range: resolved.ok ? resolved.range : { from: 0, to: 0 },
      variables: sent,
      held,
      saved: newest.model.variables,
      variablesNamed: dashboard.variablesNamed,
      source: "stored" as const,
      run: clock.run,
      manual: clock.manual,
      asked,
      answerWithinMs: dashboard.answerWithinMs,
      live: liveOptions,
    }),
    [
      orgId,
      dashboard.id,
      resolved,
      sent,
      held,
      newest.model.variables,
      dashboard.variablesNamed,
      clock.run,
      clock.manual,
      asked,
      dashboard.answerWithinMs,
      liveOptions,
    ],
  );
  // The rail hides the annotations and the filter bar for this view of the dashboard.
  const [annotationsShown, setAnnotationsShown] = useState(true);
  const [filtersShown, setFiltersShown] = useState(true);
  const [snapOn, setSnapOn] = useGridSnap();
  const marks = annotationsShown ? annotations.marks : NO_MARKS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the React Compiler keeps this memo only with the setter listed
  const viewActions = useMemo(
    () => ({
      onView: (panelId: string) => {
        viewReturn.current = { panelId, place: pagePlace() };
        onDisplay({ viewPanel: panelId });
      },
      marks,
      onOpenMark: (mark: DashboardMark) => setDialog({ kind: "mark", mark }),
      onAnnotate: canAnnotate
        ? (panelId: string, time: number) => setDialog({ kind: "annotate", time, panelId })
        : undefined,
      // Kiosk and TV keep the browser's menu and offer no editing (D9).
      menus: display.mode === "normal",
      onPrepareEdit: preloadPanelEditor,
      // From the view the editor saves the panel alone (D11); in edit mode it is edit mode's.
      onEditPanel:
        mayEdit && display.mode === "normal"
          ? (panelId: string) =>
              onDisplay({ editPanel: panelId, fromView: draftRef.current === null })
          : undefined,
      editBlocked: !mayEdit
        ? undefined
        : locked
          ? t("dashboards.panel.managed")
          : dashboard.publicLinksBlockSave
            ? t("dashboards.panel.publicShared")
            : undefined,
    }),
    [
      onDisplay,
      marks,
      canAnnotate,
      mayEdit,
      display.mode,
      locked,
      dashboard.publicLinksBlockSave,
      t,
      setDialog,
    ],
  );

  const alone =
    display.viewPanel === undefined
      ? undefined
      : model.panels.find((p) => p.id === display.viewPanel);
  const alonePanel = alone === undefined ? undefined : resolvePanel(alone, library, analyses);
  // The row of a panel shown alone puts the panel's title and actions in these places.
  const [viewHeading, setViewHeading] = useState<HTMLElement | null>(null);
  const [viewActionsSlot, setViewActionsSlot] = useState<HTMLElement | null>(null);
  const dashboardTitle = model.title === "" ? t("dashboards.untitled") : model.title;
  const leaveView = () => onDisplay({ viewPanel: undefined });
  const trail: Crumb[] = [
    { label: t("dashboards.title"), link: { to: "/dashboards", search: {} } },
    ...folderTrail(folders.data ?? [], dashboard.folderId).map((step) => ({
      label: step.name,
      link: { to: "/dashboards" as const, search: { folder: step.id } },
    })),
  ];
  // The editor's trail ends at the dashboard, which leads back to it.
  const editorTrail: Crumb[] = [
    ...trail,
    {
      label: dashboardTitle,
      link: { to: "/dashboards/$dashboardId", params: { dashboardId: dashboard.id }, search: {} },
    },
  ];
  const edited =
    editing === undefined
      ? undefined
      : viewEditing
        ? dashboard.model.panels.find((p) => p.id === editing)
        : draft === null
          ? undefined
          : isNewPanel
            ? (fresh ?? undefined)
            : draft.panels.find((p) => p.id === editing);
  const editorTitle = isNewPanel ? t("dashboards.editor.newTitle") : t("dashboards.editor.title");
  const editorView =
    editing === undefined ? null : (draft === null && !viewEditing) ||
      !resolved.ok ||
      (isNewPanel && fresh === null) ? (
      <p className="loading">{t("common.loading")}</p>
    ) : edited === undefined ? (
      <>
        <Breadcrumbs crumbs={[...editorTrail, { label: editorTitle }]} />
        <EmptyState
          icon="dashboards"
          title={t("dashboards.editor.notFound.title")}
          actions={
            <Button onClick={() => leaveEditor("keep")}>{t("dashboards.editor.back")}</Button>
          }
        >
          {t("dashboards.editor.notFound.text")}
        </EmptyState>
      </>
    ) : (
      <PanelHostContext value={host}>
        <PanelEditor
          key={edited.id}
          orgId={orgId}
          dashboardId={dashboard.id}
          userId={userId}
          isNew={isNewPanel}
          pickerOpen={display.pickerOpen}
          panel={
            keptEditor !== undefined && keptEditor.key === editing
              ? keptEditor.panel
              : resolvePanel(edited, library, analyses)
          }
          original={isNewPanel ? undefined : resolvePanel(edited, library, analyses)}
          savedAs={storedPanelAs ?? undefined}
          refresh={clock.run}
          toolbar={
            <>
              <TimeControls
                value={textRange}
                onChange={onRangeChange}
                userId={userId}
                dashboardZone={dashboardZone}
                nowDelay={model.nowDelay}
                shortcuts
                compact
              />
              <RefreshControl onRefresh={tick} busy={refreshing} compact />
            </>
          }
          // The dashboard's variables, its values shared: a choice here changes the dashboard's
          // value and re-runs the preview. Query variables read their options here as well, so a
          // panel using $region previews with a value when the editor is opened by its address.
          variablesBar={
            <VariablesBar
              orgId={orgId}
              dashboardId={dashboard.id}
              variables={model.variables}
              values={values}
              textRange={textRange}
              range={resolved.range}
              run={clock.manual}
              stored={newest.model.variables}
              onChange={pick}
              onOptions={noteOptions}
            />
          }
          range={resolved.range}
          variables={editorValues(edited, rows, sent)}
          stored={(() => {
            const saved = newest.model.panels.find((p) => p.id === edited.id);
            return saved === undefined
              ? undefined
              : resolvePanel(saved, dashboard.libraryPanels, dashboard.analyses);
          })()}
          savedVariables={newest.model.variables}
          answerWithinMs={dashboard.answerWithinMs}
          crumbs={editorTrail}
          onSnapshot={(state) => {
            snapshot.current = state;
            // Kept for a reload a moment after the last change, not on every key.
            window.clearTimeout(keepTimer.current);
            keepTimer.current = window.setTimeout(keepDraft, 400);
          }}
          rows={rows}
          dashboardVariables={model.variables}
          libraryName={
            edited.libraryPanelId === undefined
              ? undefined
              : (library[edited.libraryPanelId]?.name ?? t("libraryPanels.missing"))
          }
          onMakeLibrary={(panel) => setDialog({ kind: "makeLibrary", panel })}
          analyses={analyses}
          onLinkAnalysis={(linked) =>
            setExtraAnalyses((current) => ({ ...current, [linked.id]: linked }))
          }
          otherPanels={model.panels
            .filter((p) => p.id !== edited.id)
            .map((p) => resolvePanel(p, library, analyses))}
          dashboardTeam={dashboard.ownerTeam}
          fromView={
            viewEditing
              ? {
                  dashboardTitle,
                  saveLabel:
                    edited.libraryPanelId === undefined
                      ? t("dashboards.editor.saveFromView")
                      : t("dashboards.editor.saveLibrary"),
                  saving: viewSave.isPending,
                  error: viewSaveError,
                  onSave: (panel) => {
                    setViewSaveError(null);
                    sendPanel(panel);
                  },
                  onContinueInEdit: continueInEdit,
                  onCopy: (panel) => void copyPanelJson(panel),
                }
              : undefined
          }
          // From the view, Back and Esc leave; the guard asks when something changed (D13).
          onApply={() => (viewEditing ? onDisplay({ editPanel: undefined }) : leaveEditor("apply"))}
          onDiscard={() => {
            if (snapshot.current?.changed() === true) {
              setDialog({ kind: "discardPanel", fresh: isNewPanel });
            } else {
              leaveEditor("discard");
            }
          }}
          onSave={(panel) => {
            const linked =
              panel.libraryPanelId === undefined ? undefined : library[panel.libraryPanelId];
            if (linked !== undefined && contentChanged(panel, linked)) {
              onPanelApply(panel, false);
              return;
            }
            applyPanel(linked === undefined ? panel : linkedPlace(panel), isNewPanel);
            if (isNewPanel) {
              // Part of the dashboard now: the editor goes on at the panel's own address.
              leaveMode.current = "keep";
              onDisplay({ editPanel: panel.id, replace: true });
            }
            setDialog({ kind: "save", folderId: movingTo });
          }}
        />
      </PanelHostContext>
    );
  const mode = display.mode;
  const className = [
    "dashboard",
    mode === "normal" ? "" : "dashboard--kiosk",
    mode === "tv" ? "dashboard--tv" : "",
    idle ? "dashboard--idle" : "",
    alone === undefined ? "" : "dashboard--alone",
    editing === undefined ? "" : "dashboard--editor",
  ]
    .filter((c) => c !== "")
    .join(" ");

  // Time panels share the pointer's time as the dashboard says; one store per setting.
  const sharedCursor = model.sharedCursor ?? "off";
  const crosshair = useMemo(() => createCrosshair(sharedCursor), [sharedCursor]);
  // The panels' interplay: one shared selection per set of keys the panels name.
  const interplayKeys = [...dashboardKeys(model.panels)].sort().join("\n");
  const interplay = useMemo(
    () => createInterplayStore(new Set(interplayKeys === "" ? [] : interplayKeys.split("\n"))),
    [interplayKeys],
  );
  const canAccess = mayManageAccess("dashboard", dashboard.access?.permissions, permissions);
  // "Bericht anlegen" takes the range and the values chosen here along (board Reports.dc.html).
  const dashboardReports = useDashboardReports(dashboard.id);
  const createReport = () =>
    void navigate({
      to: "/reports/new",
      search: {
        dashboard: dashboard.id,
        from: textRange.from,
        to: textRange.to,
        // "All" stays the marker: each run reads the values anew (`expand_all`). Ad hoc
        // filters are no text; a report runs with the dashboard's saved ones.
        vars: variableTexts(
          Object.fromEntries(
            Object.entries(values).filter(
              ([name]) => model.variables.find((v) => v.name === name)?.type !== "adhoc",
            ),
          ),
        ),
      },
    });
  const toolbarActions = {
    edit: () => setDraft(dashboard.model),
    leaveEdit: () => (dirty ? setDialog({ kind: "discard" }) : setDraft(null)),
    save: () => setDialog({ kind: "save", folderId: movingTo }),
    addPanel: () => addPanel(),
    addRow,
    addLibraryPanel: () => setDialog({ kind: "libraryPick" }),
    // The settings are a page of their own; saving there saves the dashboard.
    settings: () =>
      void navigate({
        to: "/dashboards/$dashboardId/settings",
        params: { dashboardId: dashboard.id },
        search: (prev) => ({ ...prev, section: undefined }),
      }),
    json: () => setDialog({ kind: "json", readOnly: draft === null }),
    exportJson: () => void exportJson(),
    share: () => setDialog({ kind: "share" }),
    copyLink: () => void copyLink(),
    saveAs: () => setDialog({ kind: "saveAs" }),
    history: () =>
      void navigate({
        to: "/dashboards/$dashboardId/versions",
        params: { dashboardId: dashboard.id },
      }),
    access: () => setDialog({ kind: "access" }),
    owner: () => setDialog({ kind: "owner" }),
    remove: () => setDialog({ kind: "delete" }),
    kiosk: () => onDisplay({ mode: "kiosk" }),
    tv: () => onDisplay({ mode: "tv" }),
    exitMode: () => onDisplay({ mode: "normal" }),
    info: () => setDialog({ kind: "info" }),
  };

  // Beside the title on a phone, at the start of the tools on a wide screen; a wall display
  // (kiosk, TV mode) shows the dashboard alone.
  const presenceBar =
    presence === null || mode !== "normal" ? null : (
      <LazyPiece
        source={PRESENCE}
        props={{
          session: presence,
          editing: draft !== null,
          panels: model.panels,
          phone: !wideLayout,
        }}
      />
    );
  // The filter bar at the start of the toolbar: the variables and links. Ad hoc filters (P2-6)
  // join it there.
  const filters =
    !resolved.ok || !filtersShown ? null : !wideLayout ? (
      // On a phone one button with their count opens the variables as a sheet; the links are in
      // the toolbar's "…" (board MobileNav, decision 6). Without a variable there is no button.
      offeredVariables(model.variables).length === 0 ? null : (
        <div className="dash-toolbar__filter">
          <FilterSheet count={filterCount(model.variables, values)}>
            <div className="dash-filter-sheet">
              <VariablesBar
                framed
                orgId={orgId}
                dashboardId={dashboard.id}
                variables={model.variables}
                values={values}
                textRange={textRange}
                range={resolved.range}
                run={clock.manual}
                stored={draft === null ? undefined : newest.model.variables}
                onChange={pick}
                onOptions={noteOptions}
              />
            </div>
          </FilterSheet>
        </div>
      )
    ) : (
      <div className="dash-filters">
        <VariablesBar
          orgId={orgId}
          dashboardId={dashboard.id}
          variables={model.variables}
          values={values}
          textRange={textRange}
          range={resolved.range}
          run={clock.manual}
          stored={draft === null ? undefined : newest.model.variables}
          onChange={pick}
          onOptions={noteOptions}
        />
        <DashboardLinks
          orgId={orgId}
          dashboardId={dashboard.id}
          links={model.links ?? []}
          values={sent}
          held={held}
        />
      </div>
    );

  // Without a filter bar on screen (kiosk mode, the bar hidden from the rail, a phone, whose sheet
  // is closed until it is asked for), query variables still read their options, so panels at "All"
  // get their values or the reason they have none instead of waiting for ever.
  const hiddenBar =
    resolved.ok && (mode === "kiosk" || filters === null || !wideLayout) ? (
      <div hidden>
        <VariablesBar
          orgId={orgId}
          dashboardId={dashboard.id}
          variables={model.variables}
          values={values}
          textRange={textRange}
          range={resolved.range}
          run={clock.manual}
          stored={draft === null ? undefined : newest.model.variables}
          onChange={pick}
          onOptions={noteOptions}
        />
      </div>
    ) : null;

  // On wide screens outside kiosk and TV mode: Add opens its popover from the toolbar, and the
  // selected panel's inspector shows in a drawer over the canvas.
  const wideCanvas = wideLayout && mode === "normal";
  // Escape closes it, but not while the panel editor or the settings are open over the canvas.
  useEscapeLayer(
    wideCanvas && inspector !== null && editing === undefined && !onSettings && dialog === null,
    closeInspector,
    { blocking: false, base: true },
  );
  const pin = useDashboardPin(orgId, dashboard.id);
  // On a phone the star and the links are entries of the toolbar's "…".
  const star = useDashboardStar(orgId, dashboard.id);
  const linkEntries = useLinkEntries({
    orgId,
    dashboardId: dashboard.id,
    links: wideLayout ? NO_LINKS : (model.links ?? NO_LINKS),
    values: sent,
    held,
  });

  /** The address of this dashboard with the time range on screen, for sharing. */
  async function copyLink() {
    const url = new URL(withBase(`/dashboards/${dashboard.id}`), window.location.origin);
    url.searchParams.set("from", textRange.from);
    url.searchParams.set("to", textRange.to);
    addHeldParams(url, dashboard.id);
    try {
      await navigator.clipboard.writeText(url.toString());
      showToast({ message: t("toolbar.share.linkCopied") });
    } catch {
      showErrorToast(t("toolbar.share.linkFailed"));
    }
  }

  const settingsView =
    editorView !== null || !onSettings ? null : (
      <DashboardSettingsPage
        key={`${settingsKey}:${draft === null ? "saved" : "draft"}`}
        orgId={orgId}
        dashboardId={dashboard.id}
        model={model}
        version={dashboard.version}
        arrived={arrived}
        newest={newest.version}
        section={settingsSection}
        trail={editorTrail}
        canEdit={canEdit}
        unsaved={dirty}
        access={
          canAccess ? (
            <Button onClick={() => setDialog({ kind: "access" })}>{t("dashboards.access")}</Button>
          ) : null
        }
        onDirtyChange={(changed) => {
          settingsDirty.current = changed;
          setSettingsChanged(changed);
        }}
        onSave={(next, base, folder) => {
          const movedTo = folder === dashboard.folderId ? undefined : folder;
          setDraft(next);
          // Kept with the draft: the save dialog may be cancelled and opened again.
          setPendingFolder(movedTo);
          setValues((v) => carriedVariables(next.variables, v));
          setDialog({
            kind: "save",
            base,
            folderId: movedTo,
            // Saved from the settings while viewing: the dashboard is viewed again after it.
            finish: draft === null,
          });
        }}
        folderId={movingTo === undefined ? dashboard.folderId : movingTo}
        onDelete={
          canDelete && !inTrash && !locked ? () => setDialog({ kind: "delete" }) : undefined
        }
        onApply={
          draft === null
            ? undefined
            : (next, folder) => {
                changeDraft(() => next);
                setPendingFolder(folder === dashboard.folderId ? undefined : folder);
                setValues((v) => carriedVariables(next.variables, v));
                void navigate({
                  to: "/dashboards/$dashboardId",
                  params: { dashboardId: dashboard.id },
                  search: (prev) => ({ ...prev, section: undefined }),
                });
              }
        }
        onJson={(pending) =>
          setDialog({ kind: "json", readOnly: !canEdit, model: canEdit ? pending : undefined })
        }
      />
    );

  return (
    <div
      className={className}
      // Kiosk and TV keep the browser's menu, as they hide a panel's "…" (board ContextMenus086,
      // D9).
      data-browser-menu={mode === "normal" ? undefined : ""}
      // Tells the shortcuts help that the panel shortcuts apply here (board Shortcuts, frame 2).
      data-shortcuts={
        editActions !== undefined && editing === undefined ? "dashboardEdit" : undefined
      }
    >
      {editorView ?? settingsView ?? (
        <>
          {hiddenBar}
          {mode === "kiosk" ? (
            // Kiosk mode shows only this way out, while the pointer, a touch or a key was used
            // lately (as TV mode shows its bar); keyboard focus always shows it.
            <Button className="dashboard__exit" onClick={() => onDisplay({ mode: "normal" })}>
              {t("dashboardTools.view.exit")}
            </Button>
          ) : null}
          {mode === "normal" ? (
            <Breadcrumbs
              crumbs={
                alonePanel === undefined
                  ? [...trail, { label: dashboardTitle }]
                  : // A panel shown alone: the dashboard leads back to it, the panel is the page;
                    // on a phone its title is the top bar's (board Panels, frame 7).
                    [
                      ...trail,
                      {
                        label: dashboardTitle,
                        link: {
                          to: "/dashboards/$dashboardId",
                          params: { dashboardId: dashboard.id },
                          search: (prev: DashboardSearch) => ({ ...prev, viewPanel: undefined }),
                        },
                      },
                      {
                        label:
                          alonePanel.title === ""
                            ? t("dashboards.panel.untitled")
                            : alonePanel.title,
                      },
                    ]
              }
              extra={
                <>
                  {/* On a phone it is in the toolbar's "…", so the title keeps its room; a panel
                      shown alone has no such menu there. */}
                  {wideLayout || alonePanel !== undefined ? (
                    <StarButton orgId={orgId} dashboardId={dashboard.id} compact />
                  ) : null}
                  {/* A live region, so entering edit mode and new changes are announced. */}
                  <span className="dashboard__tag-region" role="status">
                    {draft === null ? null : (
                      // On a phone the bar at the lower edge says it, so the title keeps its room.
                      <span className={wideLayout ? "dashboard__tag" : "visually-hidden"}>
                        {t("dashboards.editingTag")}
                        {dirty ? (
                          <span className="visually-hidden">
                            {`, ${t("dashboards.editingTagUnsaved")}`}
                          </span>
                        ) : null}
                      </span>
                    )}
                  </span>
                  {wideLayout ? null : presenceBar}
                </>
              }
            />
          ) : null}
          {mode === "kiosk" ? null : (
            <DashboardToolbar
              title={dashboardTitle}
              headingId={headingId}
              mode={mode}
              editing={draft !== null}
              dirty={dirty}
              savable={dirty || rangeChanged || valuesChanged}
              can={{
                edit: canEdit,
                // Managed by files: the server refuses to trash it, so it is not offered.
                remove: canDelete && !inTrash && !locked,
                access: canAccess,
                owner: canAccess && canEdit,
                saveAs: canSaveAs,
              }}
              presence={wideLayout ? presenceBar : undefined}
              lockedReason={locked && mayEdit ? t("dashboards.managedLocked") : undefined}
              controls={controls}
              filters={
                managed === undefined || !wideLayout ? (
                  filters
                ) : (
                  <div className="dash-toolbar__marked">
                    {filters}
                    <ManagedBadge record={managed} name={dashboardTitle} />
                  </div>
                )
              }
              mark={
                managed === undefined || wideLayout ? undefined : (
                  <ManagedBadge record={managed} name={dashboardTitle} />
                )
              }
              links={linkEntries}
              star={star}
              panelView={
                alonePanel === undefined
                  ? undefined
                  : {
                      start: (
                        <>
                          <Button
                            variant={wideLayout ? "ghost" : "secondary"}
                            icon="arrowLeft"
                            className="dash-view__back"
                            aria-label={t("dashboardTools.view.backTo", { title: dashboardTitle })}
                            onClick={leaveView}
                          >
                            <span className="dash-view__back-name truncate" title={dashboardTitle}>
                              {dashboardTitle}
                            </span>
                          </Button>
                          <div className="dash-view__heading" ref={setViewHeading} />
                        </>
                      ),
                      end: <div className="dash-view__actions" ref={setViewActionsSlot} />,
                    }
              }
              rangeError={resolved.ok ? undefined : t(`dashboards.time.error.${resolved.error}`)}
              range={textRange}
              onRange={onRangeChange}
              userId={userId}
              dashboardZone={dashboardZone}
              nowDelay={model.nowDelay}
              shortcuts={dialog === null}
              refreshSeconds={refresh}
              onRefreshSeconds={setRefresh}
              live={live}
              onLive={(next) => {
                // Turning live on again starts over after a stop (the session came back).
                if (next === "on") {
                  liveClient(orgId).restart();
                }
                setLive(next);
              }}
              refreshIntervals={model.refreshIntervals}
              onRefresh={tick}
              refreshing={refreshing}
              actions={toolbarActions}
              view={
                draft === null && mode === "normal"
                  ? {
                      filtersShown,
                      onFilters: () => setFiltersShown((shown) => !shown),
                      annotationsShown,
                      onAnnotations: () => setAnnotationsShown((shown) => !shown),
                      fullscreen: () => {
                        // Refused without a user gesture or by policy; nothing to tell then.
                        document.documentElement.requestFullscreen?.().catch(() => undefined);
                      },
                    }
                  : undefined
              }
              snap={draft === null ? undefined : { on: snapOn, onToggle: () => setSnapOn(!snapOn) }}
              pin={inTrash ? undefined : pin}
              add={
                draft === null || !wideCanvas
                  ? undefined
                  : (short) => (
                      <AddButton
                        orgId={orgId}
                        short={short}
                        openRequest={addRequest}
                        actions={{
                          addPanel,
                          addRow,
                          addLibraryPanel: toolbarActions.addLibraryPanel,
                          pastePanel,
                          settings: toolbarActions.settings,
                        }}
                      />
                    )
              }
              reports={
                inTrash
                  ? undefined
                  : {
                      create: dashboardReports.create ? createReport : undefined,
                      open: () =>
                        void navigate({ to: "/reports", search: { dashboard: dashboard.id } }),
                      count: dashboardReports.count,
                    }
              }
            />
          )}
          {inTrash && mode === "normal" ? (
            <div className="dashboard__mode" role="status">
              <Icon name="alert" />
              <span>{t("dashboards.inTrash")}</span>
              {canDelete ? (
                <Button
                  size="small"
                  onClick={() => restore.mutate()}
                  disabled={restore.isPending}
                  aria-label={t("dashboards.trash.restoreNamed", { title: dashboardTitle })}
                >
                  {t("dashboards.trash.restore")}
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="live-region" role="status">
            {notice === null ? null : <p className="dashboard__mode">{notice}</p>}
          </div>
          {outdated && (dirty || valuesChanged) ? (
            <Notice icon="alert" role="status">
              {t("dashboards.newerVersion")}
            </Notice>
          ) : null}
          <InterplayContext value={interplay}>
            <InterplayChip />
          </InterplayContext>
          {imported && mode === "normal" && editorView === null ? (
            <LazyPiece source={IMPORT_NOTICE} props={{ dashboardId: dashboard.id }} />
          ) : null}
          {resolved.ok ? (
            alone !== undefined && alonePanel !== undefined ? (
              <div
                className="dashboard__alone"
                data-width={READING_PANELS.has(alonePanel.type) ? "reading" : "full"}
              >
                {mode === "kiosk" ? (
                  // Kiosk mode has no row: the way back stays above the panel, which keeps its
                  // header.
                  <Button className="dashboard__back" onClick={leaveView}>
                    {t("dashboardTools.view.back")}
                  </Button>
                ) : linkEntries.length === 0 ? (
                  // The dashboard's variables stay, under the row (board Panels, frame 7).
                  filters
                ) : (
                  // Its links too, on a phone as one menu; a wide screen's filters hold them.
                  <div className="dash-filters">
                    {filters}
                    <ToolbarMenu
                      appearance="button"
                      icon="link"
                      label={t("dashboardTools.links.menu")}
                      text={t("dashboardTools.links.menu")}
                      entries={linkEntries}
                    />
                  </div>
                )}
                {/* Alone too, a panel may set variables (a node click) and explore. */}
                <PanelHostContext value={host}>
                  <PanelCard
                    panel={alonePanel}
                    alone
                    viewSlots={
                      mode === "kiosk"
                        ? undefined
                        : {
                            heading: viewHeading,
                            actions: viewActionsSlot,
                            framed: !wideLayout,
                          }
                    }
                    query={{
                      orgId,
                      dashboardId: dashboard.id,
                      range: panelRange(alone, resolved.range, now),
                      variables: editorValues(alone, rows, sent),
                      held,
                      saved: newest.model.variables,
                      variablesNamed: dashboard.variablesNamed,
                      source: "stored",
                      run: clock.run,
                      manual: clock.manual,
                      asked,
                      answerWithinMs: dashboard.answerWithinMs,
                      live: liveOptions,
                    }}
                    view={{ ...viewActions, values: editorValues(alone, rows, sent) }}
                  />
                </PanelHostContext>
              </div>
            ) : (
              <div className="dash-canvas">
                {model.panels.length === 0 && rows.length === 0 ? (
                  <EmptyState
                    icon="dashboards"
                    title={t("dashboards.noPanels.title")}
                    actions={
                      draft !== null ? (
                        <Button variant="primary" onClick={() => addPanel()}>
                          {t("dashboards.addPanel")}
                        </Button>
                      ) : canEdit ? (
                        <Button variant="primary" onClick={() => setDraft(dashboard.model)}>
                          {t("dashboards.edit")}
                        </Button>
                      ) : undefined
                    }
                  >
                    {canEdit ? t("dashboards.noPanels.text") : t("dashboards.noPanels.textViewer")}
                  </EmptyState>
                ) : (
                  <div className="dash-canvas__main">
                    <PanelHostContext value={host}>
                      <CrosshairContext value={crosshair}>
                        <InterplayContext value={interplay}>
                          <DashboardGrid
                            panels={model.panels}
                            rows={rows}
                            libraryPanels={library}
                            analyses={analyses}
                            now={now}
                            query={gridQuery}
                            storedPanels={newest.model.panels}
                            collapsed={(row) =>
                              openRows[row.id] === undefined ? row.collapsed : !openRows[row.id]
                            }
                            onToggleRow={(row) =>
                              setOpenRows((current) => {
                                const open = current[row.id] ?? !row.collapsed;
                                return { ...current, [row.id]: !open };
                              })
                            }
                            view={viewActions}
                            edit={editActions}
                          />
                        </InterplayContext>
                      </CrosshairContext>
                    </PanelHostContext>
                    {draft === null ? null : (
                      // At the end of the canvas: the toolbar's Add popover, or a new panel
                      // where the toolbar has no Add button (a phone).
                      <AddPlace
                        size="area"
                        data-canvas-add=""
                        onClick={() => (wideCanvas ? setAddRequest((n) => n + 1) : addPanel())}
                      >
                        {wideCanvas ? t("dashboards.addPanelOrRow") : t("dashboards.addPanel")}
                      </AddPlace>
                    )}
                  </div>
                )}
                {commentsOpen && comments !== null ? (
                  <div className={wideCanvas ? "dash-sheet dash-sheet--comments" : undefined}>
                    <LazyPiece
                      source={COMMENTS_DRAWER}
                      onLoadError={() => {
                        comments.close();
                        showErrorToast(t("comments.loadFailed"));
                      }}
                      props={{
                        scope: { orgId, dashboardId: dashboard.id },
                        hub: comments,
                        panels: model.panels,
                        range: resolved.range,
                        managed: managed !== undefined,
                        onRange: ({ from, to }) =>
                          onRangeChange({ from: toStoredAbsolute(from), to: toStoredAbsolute(to) }),
                        onAnnotate: canAnnotate
                          ? (thread, text) => {
                              if (thread.timeRange === null) return;
                              const { from, to } = thread.timeRange;
                              setDialog({
                                kind: "annotate",
                                time: from,
                                end: to,
                                text,
                                panelId: thread.panelId,
                              });
                            }
                          : undefined,
                      }}
                    />
                  </div>
                ) : wideCanvas && inspector !== null ? (
                  <InspectorSheet userId={userId}>{inspector}</InspectorSheet>
                ) : null}
              </div>
            )
          ) : null}
          {draft !== null && !wideLayout && mode === "normal" ? (
            // On a phone Save and Discard stand at the lower edge (phone audit D7); the bar is
            // also what shows that the dashboard is being edited, so it stands without changes.
            <SaveBar
              always
              saved
              changes={[
                ...(dirty ? changedParts(t, dashboard.model, draft, movingTo !== undefined) : []),
                ...changedDefaults(t, rangeChanged, valuesChanged),
              ]}
              saveDisabled={!(dirty || rangeChanged || valuesChanged)}
              onSave={toolbarActions.save}
              // All the bar names goes back: with a changed draft after a question, which also ends
              // editing; the range and the values alone at once.
              onDiscard={() =>
                dirty ? setDialog({ kind: "discard", defaults: true }) : resetDefaults()
              }
            />
          ) : null}
        </>
      )}
      {blocker.status === "blocked" && viewEditing && panelConflict === null ? (
        <LazyPiece
          source={LEAVE_PANEL_DIALOG}
          props={{
            title: edited === undefined ? "" : panelTitle(snapshot.current?.panel() ?? edited),
            busy: viewSave.isPending,
            late: viewSaveLate,
            error: viewSaveError,
            onStay: () => {
              leaveViewSave();
              blocker.reset();
            },
            onDiscard: () => {
              leaveViewSave();
              leaveMode.current = "discard";
              blocker.proceed();
            },
            onSave: () => {
              const state = snapshot.current;
              if (state === null) {
                blocker.reset();
                return;
              }
              afterSave.current = () => blocker.proceed();
              sendPanel(state.panel());
            },
          }}
        />
      ) : null}
      {panelConflict !== null && edited !== undefined ? (
        <LazyPiece
          source={PANEL_CONFLICT_DIALOG}
          props={{
            title: panelTitle(panelConflict.mine),
            byName: panelConflict.current.updatedByName ?? null,
            version: panelConflict.current.version,
            time: resultTime(language, panelConflict.current.updatedAt),
            opened: storedPanel(edited),
            mine: storedPanel(panelConflict.mine),
            theirs: (() => {
              const theirs = panelConflict.current.model.panels.find((p) => p.id === edited.id);
              return theirs === undefined ? undefined : storedPanel(theirs);
            })(),
            busy: viewSave.isPending,
            late: viewSaveLate,
            error: viewSaveError,
            onStay: () => {
              // Back in the editor, on top of the newer version.
              setViewBase(panelConflict.current);
              setPanelConflict(null);
              leaveViewSave();
              if (blocker.status === "blocked") {
                blocker.reset();
              }
            },
            onDiscardMine: () => {
              setPanelConflict(null);
              leaveMode.current = "discard";
              const proceed = afterSave.current;
              leaveViewSave();
              if (proceed !== null) {
                proceed();
              } else {
                onDisplay({ editPanel: undefined });
              }
              void queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
            },
            onSaveMine: () => sendPanel(panelConflict.mine, true),
          }}
        />
      ) : null}
      {dialog?.kind === "discardPanel" ? (
        <ConfirmDialog
          title={t("dashboards.editor.discardTitle")}
          confirmLabel={t("dashboards.discard.confirm")}
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            leaveEditor("discard");
          }}
        >
          {dialog.fresh
            ? t("dashboards.editor.discardNewText")
            : t("dashboards.editor.discardText")}
        </ConfirmDialog>
      ) : null}
      {blocker.status === "blocked" && droppingPanel ? (
        <ConfirmDialog
          title={t("dashboards.editor.discardTitle")}
          confirmLabel={t("dashboards.discard.confirm")}
          onCancel={() => blocker.reset()}
          onConfirm={() => blocker.proceed()}
          backGuard={false}
        >
          {isNewPanel ? t("dashboards.editor.discardNewText") : t("dashboards.editor.discardText")}
        </ConfirmDialog>
      ) : null}
      {leavingSettings ? (
        <ConfirmDialog
          title={t("dashboards.leave.title")}
          confirmLabel={t("dashboards.leave.confirm")}
          onCancel={() => blocker.reset()}
          backGuard={false}
          onConfirm={() => {
            // Back on the dashboard: its own unsaved changes stay.
            settingsDirty.current = false;
            blocker.proceed();
          }}
        >
          {t("dashboards.settingsPage.leaveText")}
        </ConfirmDialog>
      ) : null}
      {blocker.status === "blocked" && !droppingPanel && !leavingSettings && !viewEditing ? (
        <ConfirmDialog
          title={t("dashboards.leave.title")}
          confirmLabel={t("dashboards.leave.confirm")}
          onCancel={() => blocker.reset()}
          backGuard={false}
          onConfirm={() => {
            // Left on purpose: a reload of this dashboard later starts clean.
            writeDraft(owner, dashboard.id, null);
            settingsDirty.current = false;
            blocker.proceed();
          }}
        >
          {draft === null ? t("dashboards.settingsPage.leaveText") : t("dashboards.discard.text")}
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "json" ? (
        <JsonModelDialog
          orgId={orgId}
          // As the server stores it: linked panels as slots, nothing drawn from what they link.
          model={storedModel(dialog.model ?? model)}
          readOnly={dialog.readOnly || (draft === null && dialog.model === undefined)}
          onApply={(next) => {
            // From the settings page in view mode, applying the JSON starts edit mode.
            setDraft(next);
            setValues((v) => carriedVariables(next.variables, v));
            setDialog(null);
            setSettingsKey((key) => key + 1);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "row" ? (
        <RowDialog
          row={dialog.row}
          variables={model.variables}
          onApply={(row) => {
            changeDraft((m) => ({
              ...m,
              rows: (m.rows ?? []).map((r) => (r.id === row.id ? row : r)),
            }));
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "removeRow" ? (
        <ConfirmDialog
          title={t("dashboardTools.rows.removeTitle")}
          confirmLabel={t("dashboardTools.rows.removeConfirm")}
          onCancel={() => setDialog(null)}
          onConfirm={() => removeRow(dialog.row)}
        >
          {t("dashboardTools.rows.removeText", {
            title: dialog.row.title === "" ? t("dashboardTools.rows.untitled") : dialog.row.title,
            count: panelsOf(model.panels, dialog.row.id, rows).length,
          })}
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "copy" ? (
        <CopyPanelDialog
          orgId={orgId}
          currentId={dashboard.id}
          panel={dialog.panel}
          onDone={(target) => {
            setDialog(null);
            setNotice(t("dashboardTools.copy.done", { title: target.title }));
            void queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "saveAs" ? (
        <SaveAsDialog
          orgId={orgId}
          model={model}
          folderId={dashboard.folderId}
          onSave={async ({ title, folderId }) => {
            const created = await createDashboard(orgId, { folderId, model: { ...model, title } });
            setDialog(null);
            // The changes went into the copy; this dashboard stays as it was saved.
            if (draft !== null) {
              setDraft(null);
              writeDraft(owner, dashboard.id, null);
            }
            await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
            await navigate({ to: "/dashboards/$dashboardId", params: { dashboardId: created.id } });
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "libraryPick" ? (
        <LibraryPickerDialog
          orgId={orgId}
          onPick={(lib) => {
            setExtraLibrary((current) => ({
              ...current,
              [lib.id]: { id: lib.id, name: lib.name, version: lib.version, model: lib.panel },
            }));
            const place = newPanel();
            applyPanel(
              linkedPlace({ ...lib.panel, id: place.id, grid: place.grid, libraryPanelId: lib.id }),
              true,
            );
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "makeLibrary" ? (
        <MakeLibraryDialog
          orgId={orgId}
          panel={dialog.panel}
          onCreate={async ({ name, folderId }) => {
            const created = await createLibraryPanel(orgId, {
              name,
              folderId,
              panel: dialog.panel,
            });
            setExtraLibrary((current) => ({
              ...current,
              [created.id]: {
                id: created.id,
                name: created.name,
                version: created.version,
                model: created.panel,
              },
            }));
            const isNew = !(draft?.panels ?? []).some((p) => p.id === dialog.panel.id);
            applyPanel(linkedPlace({ ...dialog.panel, libraryPanelId: created.id }), isNew);
            // Made from the editor: the panel now shows the library panel; the editor's own copy
            // of it must not overwrite that on the way out.
            if (editing !== undefined) {
              leaveEditor("keep");
            }
            await queryClient.invalidateQueries({ queryKey: [LIBRARY_PANELS_KEY, orgId] });
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "librarySave" ? (
        <LibrarySaveDialog
          orgId={orgId}
          libraryId={dialog.panel.libraryPanelId ?? ""}
          name={library[dialog.panel.libraryPanelId ?? ""]?.name ?? dialog.panel.title}
          busy={librarySave.isPending}
          error={
            librarySave.isError
              ? isApiError(librarySave.error, "version_conflict")
                ? t("libraryPanels.changed")
                : errorMessage(t, librarySave.error)
              : undefined
          }
          onConfirm={() => librarySave.mutate({ panel: dialog.panel, isNew: dialog.isNew })}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "annotate" ? (
        <LazyPiece
          source={ANNOTATION_DIALOG}
          onLoadError={annotationLoadFailed}
          props={{
            mode: "add",
            orgId,
            dashboardId: dashboard.id,
            time: dialog.time,
            panelId: dialog.panelId,
            end: dialog.end,
            text: dialog.text,
            canWrite: canAnnotate,
            onClose: () => setDialog(null),
          }}
        />
      ) : null}
      {dialog?.kind === "mark" ? (
        <LazyPiece
          source={ANNOTATION_DIALOG}
          onLoadError={annotationLoadFailed}
          props={{
            mode: "open",
            orgId,
            dashboardId: dashboard.id,
            mark: dialog.mark,
            canWrite: canAnnotate,
            onClose: () => setDialog(null),
          }}
        />
      ) : null}
      {dialog?.kind === "save" && draft !== null ? (
        <SaveDialog
          busy={save.isPending}
          late={saveLate}
          error={
            save.isError && !isApiError(save.error, "version_conflict")
              ? saveErrorText(t, save.error)
              : undefined
          }
          // The changes and the version both against the newest saved version; a settings page
          // opened on an older one ends in the conflict dialog, which compares all three.
          base={dashboard.model}
          draft={draft}
          version={dashboard.version}
          changed={dirty || dialog.folderId !== undefined}
          rangeChanged={rangeChanged}
          valuesChanged={valuesChanged}
          onSaveCopy={canSaveAs ? saveCopy : undefined}
          onSave={(message, keep) => {
            const next = withDefaults(draft, {
              range: keep.range ? textRange : undefined,
              values: keep.values
                ? Object.fromEntries(Object.entries(values).filter(([name]) => chosen.has(name)))
                : undefined,
            });
            // In the draft too, so a conflict's "overwrite" saves the same.
            if (keep.range || keep.values) setDraft(next);
            save.mutate({
              next,
              version: dialog.base ?? dashboard.version,
              message,
              folderId: dialog.folderId,
              finish: dialog.finish,
              round: saveRound.current,
            });
          }}
          onClose={() => {
            leaveSave();
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "conflict" && draft !== null ? (
        <ConflictDialog
          base={dashboard.model}
          mine={draft}
          current={dialog.current}
          busy={save.isPending}
          late={saveLate}
          error={save.isError ? saveErrorText(t, save.error) : undefined}
          onOverwrite={() =>
            save.mutate({
              next: draft,
              version: dialog.current.version,
              message: dialog.message,
              folderId: dialog.folderId,
              finish: dialog.finish,
              round: saveRound.current,
            })
          }
          onSaveCopy={canSaveAs ? saveCopy : undefined}
          onTakeTheirs={() => {
            leaveSave();
            setDialog(null);
            setDraft(null);
            queryClient.setQueryData(dashboardQuery(orgId, dashboard.id).queryKey, dialog.current);
            // From the settings page: back to the dashboard, which now shows their version.
            if (onSettings) {
              void navigate({
                to: "/dashboards/$dashboardId",
                params: { dashboardId: dashboard.id },
                search: (prev) => ({ ...prev, section: undefined }),
              });
            }
          }}
          onClose={() => {
            leaveSave();
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "discard" ? (
        <ConfirmDialog
          title={t("dashboards.finish.title")}
          confirmLabel={t("dashboards.discard.confirm")}
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            if (dialog.defaults === true) resetDefaults();
            setDraft(null);
            setDialog(null);
          }}
          // Finishing with changes: they can be saved on the way out too.
          primary={{
            label: t("dashboards.finish.save"),
            onClick: () => setDialog({ kind: "save", folderId: movingTo, finish: true }),
          }}
        >
          {t("dashboards.finish.text")}
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "delete" ? (
        <ConfirmDialog
          title={t("dashboards.delete.title")}
          confirmLabel={t("dashboards.delete.confirm")}
          onCancel={() => setDialog(null)}
          onConfirm={() => remove.mutate()}
          busy={remove.isPending}
          error={remove.isError ? errorMessage(t, remove.error) : undefined}
        >
          {t("dashboards.delete.text", { title: model.title })}
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "info" ? (
        <DashboardInfo
          dashboard={dashboard}
          folder={
            folderTrail(folders.data ?? [], dashboard.folderId)
              .map((step) => step.name)
              .join(" / ") || undefined
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "access" ? (
        <AccessDialog
          open
          onClose={() => setDialog(null)}
          resource={{ type: "dashboard", id: dashboard.id, name: dashboard.title }}
        />
      ) : null}
      {dialog?.kind === "share" ? (
        <LazyPiece
          source={SHARE_DIALOG}
          onLoadError={() => {
            // Closed again, with the reason; the next click on Share tries anew.
            setDialog(null);
            showErrorToast(t("dashboards.shareLoadFailed"));
          }}
          props={{
            orgId,
            dashboard: { id: dashboard.id, title: dashboardTitle },
            textRange,
            range: resolved.ok ? resolved.range : { from: now - 3_600_000, to: now },
            variables: model.variables
              .filter((variable) => variable.type !== "constant")
              .map((variable) => ({
                name: variable.name,
                label:
                  variable.label === undefined || variable.label === ""
                    ? variable.name
                    : variable.label,
                // "All" stays the marker, so a link or snapshot reads the values when it runs.
                value: values[variable.name],
                ...(variable.type === "adhoc"
                  ? { filters: decodeFilters(valueList(values[variable.name])) }
                  : {}),
              })),
            panels: model.panels.map((panel) => ({ id: panel.id, title: panel.title })),
            onClose: () => setDialog(null),
          }}
        />
      ) : null}
      {dialog?.kind === "owner" ? (
        <OwnerDialog
          orgId={orgId}
          kind="dashboards"
          id={dashboard.id}
          name={dashboard.title}
          owner={dashboard.ownerTeam}
          visibility={dashboard.teamOnly ? "team" : "shared"}
          version={dashboard.version}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {save.isError && dialog === null && !isApiError(save.error, "version_conflict") ? (
        <FormAlert>{saveErrorText(t, save.error)}</FormAlert>
      ) : null}
    </div>
  );
}
