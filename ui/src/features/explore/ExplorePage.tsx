import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
  type ComponentProps,
  type SetStateAction,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { exportQuery } from "../../analysis/api";
import { ExportDialog, exportResults } from "../../analysis/ExportDialog";
import {
  graphStepsByQuery,
  namedInputs,
  runPanelSteps,
  useAnalysisCalendar,
} from "../../analysis/panel";
import { offersSteps, StepsEditor } from "../../analysis/StepsEditor";
import { asSteps, isTraceStep, type Step } from "../../analysis/steps";
import { isRecord } from "../../api/client";
import type { DocumentSet, PatternParameter, QueryResult, Shape } from "../../api/generated/shapes";
import { dropOlderResults, RESULT_GC_MS } from "../../api/resultCache";
import { BUSY_RETRY } from "../../api/retry";
import { EmptyState } from "../../components/EmptyState";
import { FormAlert } from "../../components/FormAlert";
import { Icon } from "../../components/Icon";
import { LazyPiece, pieceSource } from "../../components/LazyPiece";
import { Skeleton } from "../../components/Skeleton";
import { Toggletip } from "../../components/Toggletip";
import { ProjectionEditor } from "../../documents/ProjectionEditor";
import {
  hasProjectionProblems,
  projectionApplies,
  projectionFor,
  projectionPaths,
  storableTransformations,
  withProjection,
} from "../../documents/projection";
import { schemaOf } from "../../documents/schema";
import { Tip, TipJump } from "../../help/components/Tip";
import { useHelpPanelShortcut } from "../../help/shortcut";
import { type Hint, hintFor, problemOf } from "../../help/sources/errors";
import { useTip } from "../../help/tips";
import { useI18n } from "../../i18n/i18n";
import { writeClipboard } from "../../lib/clipboard";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { isMissing, loadFailure, pageFailure } from "../../lib/loadFailure";
import { readPreference, writePreference } from "../../lib/storage";
import { showErrorToast, showToast } from "../../lib/toasts";
import { useBackGuard } from "../../lib/useBackGuard";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useLasting } from "../../lib/useLasting";
import { useSettled } from "../../lib/useSettled";
import { type LiveSpec, liveClient } from "../../live/client";
import { liveNote } from "../../live/text";
import { useLiveSubscription } from "../../live/useLive";
import { LogsView } from "../../logs/LogsView";
import { logSourceOf, logsOfferFor, resolveFields } from "../../logs/model";
import { readFieldChoice } from "../../logs/prefs";
import { OrgUnavailable } from "../../org/OrgUnavailable";
import { useCurrentOrg, useOrgLoadFailure, useOrgPermissions } from "../../org/useOrg";
import { type ExplorationSource, PanelHostContext } from "../../panels/host";
import { PANELS, panelsForShapes, suggestPanel } from "../../panels/registry";
import { Held } from "../../shell/Held";
import { useLeaveGuard } from "../../shell/useLeaveGuard";
import { KEYS_SLOT, KeysInText } from "../../shortcuts/Keys";
import { usePhone } from "../../styles/breakpoints";
import { aiStatusQuery } from "../ai/api";
import { ExploreAiFrame, useExploreAiSummary } from "../ai/ExploreAi";
import {
  ANALYSES_KEY,
  ANALYSIS_SCHEMA_VERSION,
  type Analysis,
  type AnalysisModel,
  analysisFromConflict,
  analysisQuery,
  createAnalysis,
  fetchVersions,
  recordOpen,
  saveAnalysis,
} from "../analyses/api";
import { ConflictDialog, ConflictNotice, type NewerVersion } from "../analyses/Conflict";
import { SaveShortcuts } from "../analyses/ExploreSaved";
import { draftCounts, draftOf, type ExplorationDraft } from "../analyses/explorationDraft";
import { copyNotes } from "../analyses/explorationNotes";
import { explorationCounts } from "../analyses/kind";
import { OpenDialog } from "../analyses/OpenDialog";
import { placeGroups, placeLabel } from "../analyses/places";
import {
  SaveAnalysisDialog,
  type SaveExploration,
  type SaveMode,
  type SaveTemplate,
  type SaveValues,
} from "../analyses/SaveAnalysisDialog";
import { visualizationName } from "../analyses/visualization";
import { foldersQuery } from "../dashboards/api";
import type { PanelModel } from "../dashboards/model";
import { PanelBody } from "../dashboards/PanelCard";
import { rangeLabel } from "../dashboards/rangeLabel";
import { appendPages, documentsOf, outcomesOf, type TargetOutcome } from "../dashboards/results";
import { TimeRangePicker } from "../dashboards/TimeRangePicker";
import {
  intervalFor,
  MAX_DATA_POINTS,
  resolveRange,
  type TextRange,
} from "../dashboards/timeRange";
import { ConfirmDialog } from "../dashboards/ui/Dialog";
import { errorBodyMessage, errorMessage } from "../dashboards/ui/errors";
import { Inspect } from "../dashboards/ui/Inspect";
import { writeLiveResult } from "../dashboards/usePanelLive";
import {
  type DatasourceSummary,
  datasourcesQuery,
  fetchDistribution,
  kindsQuery,
  preferredSource,
  runQuery,
  sourceAccess,
} from "../datasources/api";
import { preloadCodeEditor } from "../datasources/editors/CodeEditor";
import { QueryEditor, useQueryEditorSettled } from "../datasources/editors/QueryEditor";
import { NO_WAY_BACK, UnparsedText } from "../datasources/editors/unparsedText";
import {
  heldOwnerOf,
  readGraphs,
  runQueryStreamed,
  STREAM_RETRY,
} from "../datasources/graphStream";
import { addMatch, isMongoQuery, parseMongoQuery } from "../datasources/mongoQuery";
import {
  emptyQuery,
  familyOf,
  hasQuery,
  normalizeQuery,
  parseLokiQuery,
  queryText,
} from "../datasources/queryKinds";
import { exploreReadingKey, GRAPH_STREAM_KINDS } from "../datasources/reading";
import { parseTraceSearch, traceMode, traceSearchQuery } from "../datasources/traceQuery";
import type { GraphSchemaView } from "../graphPatterns/GraphSchemaView";
import type { PlanView } from "../graphPatterns/PlanView";
import { addNode, patternOf, sampleVariables, textParameters } from "../graphPatterns/pattern";
import { AddToDashboardDialog } from "./AddToDashboardDialog";
import {
  ErrorHelp,
  ExploreCheatSheet,
  ExploreStart,
  listsSchema,
  SchemaList,
  StepsQuery,
  snippetOfTopic,
  useExploreGuide,
} from "./ExploreGuide";
import { ExploreFrame, ExplorePlace } from "./ExploreTrail";
import { HistoryPanel } from "./HistoryPanel";
import { clearExploreHandoff, peekExploreHandoff } from "./handoff";
import { HISTORY_KEY, type HistoryEntry } from "./history";
import {
  forgetExplore,
  type KeptExplore,
  keepExplore,
  readExplore,
  type SavedState,
  type ViewLook,
} from "./keptExplore";
import { LAST_DATASOURCE_KEY } from "./lastSource";
import { useLogsVolume } from "./logsVolume";
import { OtherQueries } from "./OtherQueries";
import {
  FOOT_FROM,
  PhoneCard,
  PhoneResultBar,
  ResultBar,
  ResultFoot,
  SideCard,
  SpokenLive,
  SpokenSize,
  TABS_SELECT_FROM,
} from "./ResultBar";
import type { ExploreSearch } from "./routes";
import { decodeShare, encodeShare, MAX_SHARE_CHARS, type SharedExplore, shareUrl } from "./share";
import { useSavedHere } from "./useSavedHere";
import { WorkBar } from "./WorkBar";
import "./explore.css";
import { Button, buttonClass } from "../../components/Button";
import { FieldError } from "../../components/Field";
import { Notice } from "../../components/Notice";

// Explore always shows a query editor; its editor starts loading with the page.
preloadCodeEditor();

/** The single query of Explore; panels created from it keep this reference id. */
const REF_ID = "A";

// The schema and plan of a graph source load with the texts of graph patterns (board Graph083,
// frames 15 to 22).
const GRAPH_SCHEMA = pieceSource<ComponentProps<typeof GraphSchemaView>>(() =>
  import("../graphPatterns/GraphSchemaView").then((module) => ({
    default: module.GraphSchemaView,
  })),
);
const PLAN = pieceSource<ComponentProps<typeof PlanView>>(() =>
  import("../graphPatterns/PlanView").then((module) => ({ default: module.PlanView })),
);
/** The cache key of Explore runs: `[EXPLORE_KEY, orgId, submitted]`. */
const EXPLORE_KEY = "explore";
/** The cache key of the runs with graph steps (a key of their own, so a new run keeps them). */
const EXPLORE_STEPS_KEY = "explore-steps";
/** How long graph steps stay unchanged before they run in the database. */
export const GRAPH_STEPS_SETTLE_MS = 600;

const exploreRoute = getRouteApi("/_app/explore");
const appRoute = getRouteApi("/_app");

/** What Explore opens with, and with it a saved analysis that keeps no range of its own. */
const START_RANGE: TextRange = { from: "now-1h", to: "now" };

/** What "Changed" compares: everything but the name and description, which save on their own. */
function editedPart(model: AnalysisModel): string {
  return JSON.stringify([
    model.timeRange,
    model.targets,
    model.steps,
    model.visualization,
    model.parameters ?? [],
  ]);
}

/** Sources whose graphs the explorer steps through, so they can be saved as explorations. */
const EXPLORABLE: ReadonlySet<string> = new Set(["neo4j", "memgraph"]);

function withModel(analysis: Analysis): (Analysis & { model: AnalysisModel }) | null {
  return analysis.model === undefined ? null : { ...analysis, model: analysis.model };
}

interface Submitted {
  datasourceId: string;
  query: unknown;
  range: TextRange;
  /** Resolved when run, so the result and its axes belong to one moment. */
  from: number;
  to: number;
  run: number;
  /** A graph pattern's sample values (Probewert), typed; Explore has no other variables. */
  variables: Record<string, unknown>;
}

/**
 * The variables a run sends: a pattern's parameters with their sample values, or the `$name`s
 * of a Cypher text with the values and types they had in the pattern it came from.
 */
function runVariables(
  query: unknown,
  samples: Readonly<Record<string, unknown>>,
  declared: readonly PatternParameter[],
): Record<string, unknown> {
  const pattern = patternOf(query);
  if (pattern !== undefined) {
    return sampleVariables(pattern.parameters ?? [], samples);
  }
  if (isRecord(query) && typeof query.cypher === "string") {
    const names = textParameters(query.cypher);
    return sampleVariables(
      declared.filter((p) => names.includes(p.name)),
      samples,
    );
  }
  return {};
}

export function ExplorePage() {
  const { t } = useI18n();
  useDocumentTitle("explore.title");
  const org = useCurrentOrg();
  const permissions = useOrgPermissions();
  const orgLoad = useOrgLoadFailure();
  const orgWide = permissions.has("datasources:query");
  // Without the org-wide permission, a `query` grant on one source is enough for Explore.
  const sources = useQuery({
    ...datasourcesQuery(org?.id ?? ""),
    enabled: org !== undefined && permissions.loaded && !orgWide,
  });
  const sourcesFailure = loadFailure(sources);
  const granted = sources.data?.some((source) => source.access?.query === true) ?? false;
  let body = null;
  const { analysis, source: startSource, share } = exploreRoute.useSearch();
  if (org !== undefined && (orgWide || granted)) {
    body = <Explore orgId={org.id} analysisId={analysis} startSource={startSource} share={share} />;
  } else if (orgLoad.failed) {
    body = <OrgUnavailable onRetry={orgLoad.retry} />;
  } else if (sourcesFailure !== null && !isMissing(sourcesFailure.error)) {
    // Whether one source is open to the person is not known: not the same as "no access".
    body = (
      <EmptyState
        icon="alert"
        title={t("explore.sourcesFailed")}
        action={{ label: t("common.retry"), onClick: sourcesFailure.retry }}
      >
        {t(sourcesFailure.error === null ? "common.loading" : "errors.internal")}
      </EmptyState>
    );
  } else if (permissions.loaded && (org === undefined || !sources.isPending)) {
    body = (
      <EmptyState icon="lock" title={t("explore.forbidden.title")}>
        {t("explore.forbidden.text")}
      </EmptyState>
    );
  }
  return <ExploreFrame>{body}</ExploreFrame>;
}

function Explore({
  orgId,
  analysisId,
  startSource,
  share,
}: {
  orgId: string;
  analysisId: string | undefined;
  /** The data source to start with, when the address names one. */
  startSource?: string | undefined;
  /** A shared Explore state from a link (`share.ts`), opened once; it runs only on Run. */
  share?: string | undefined;
}) {
  const { dateLocale, t, language, timeZone } = useI18n();
  const navigate = useNavigate();
  const meId = appRoute.useRouteContext().me.id;
  const calendar = useAnalysisCalendar();
  const permissions = useOrgPermissions();
  const datasources = useQuery(datasourcesQuery(orgId));
  const client = useQueryClient();
  const [historyOpen, setHistoryOpen] = useState(false);
  // The cheat sheet of the source's language, and the entry an error hint points to.
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpFocus, setHelpFocus] = useState<string | undefined>(undefined);
  // The cards beside the result in the new frame (frame 13): the schema is open until it is
  // closed, per person; the steps show once there are any, or as the button at the result says.
  const cardsId = useId();
  const cardId = (name: SideCardName) => `${cardsId}-${name}`;
  const schemaKey = `kalzit.explore.schema.${meId}`;
  const [schemaOpen, setSchemaOpen] = useState(() => readPreference(schemaKey) !== "closed");
  const [stepsOpen, setStepsOpen] = useState<boolean | null>(null);
  const [addingStep, setAddingStep] = useState(false);
  const stepsButton = useRef<HTMLButtonElement>(null);
  /** How far the row above the result is folded. */
  const [resultLevel, setResultLevel] = useState(0);
  // On a phone a card stands in the result's place, one at a time (frame 14).
  const phone = usePhone();
  const [phoneCard, setCardOnPhone] = useState<SideCardName | null>(null);
  /** Another card, or none: no step waits to be added in a card that is gone. */
  const setPhoneCard = (next: SetStateAction<SideCardName | null>) => {
    setCardOnPhone(next);
    setAddingStep(false);
  };
  // Back closes the list of steps to add first; on a phone the card has the guard.
  useBackGuard(addingStep && !phone, {
    onClose: () => setAddingStep(false),
    hasInput: () => false,
    onKept: () => undefined,
  });
  const switchPhoneCard = (name: SideCardName) =>
    setPhoneCard((current) => (current === name ? null : name));
  useHelpPanelShortcut(() => {
    if (phone) {
      switchPhoneCard("help");
    } else if (helpOpen) {
      closeCard(cardId("help"), () => setHelpOpen(false));
    } else {
      setHelpOpen(true);
    }
  });
  // Moments a tip may follow: a run started with the mouse, a start without writing a query.
  const [ranWithMouse, setRanWithMouse] = useState(false);
  const [startedNoCode, setStartedNoCode] = useState(false);
  const schemaSearch = useRef<HTMLInputElement>(null);
  // Bumped when a history entry is loaded, so the editor starts over with its query.
  const [loads, setLoads] = useState(0);
  const kinds = useQuery(kindsQuery(orgId));
  // A query another page handed over (a graph panel's exploration) opens in the editor, unrun.
  const [handoff] = useState(peekExploreHandoff);
  useEffect(() => clearExploreHandoff(), []);
  // A query without an analysis that was being written when the session ended comes back; the
  // work on an analysis does once that one is read (onArrived).
  const [comeBack] = useState(() =>
    handoff === null && analysisId === undefined && share === undefined
      ? readExplore({ userId: meId, orgId }, undefined)
      : null,
  );
  const [chosen, setChosen] = useState<string | null>(
    () =>
      handoff?.datasourceId ??
      comeBack?.source ??
      startSource ??
      readPreference(LAST_DATASOURCE_KEY),
  );
  const [queries, setQueries] = useState<Record<string, unknown>>(() =>
    handoff !== null
      ? { [handoff.datasourceId]: handoff.query }
      : comeBack !== null
        ? { [comeBack.source]: comeBack.query }
        : {},
  );
  // Per data source: the sample values of pattern parameters, and the parameters last drawn
  // (their types still count once the pattern became text).
  const [samples, setSamples] = useState<Record<string, Record<string, unknown>>>({});
  const [declared, setDeclared] = useState<Record<string, PatternParameter[]>>({});
  // Pages loaded after the first one through `nextCursor`, for the run they belong to.
  const [more, setMore] = useState<{
    of: Submitted | null;
    pages: DocumentSet[];
    loading: boolean;
    error: string | null;
  }>({ of: null, pages: [], loading: false, error: null });
  // Per data source: what its fields hold and its query does not, since it does not parse yet; and
  // the same from before the session ended, until the fields have it again.
  const [unparsed, setUnparsed] = useState<Record<string, Record<string, string>>>({});
  const [textsBack, setTextsBack] = useState<Pick<KeptExplore, "source" | "texts"> | null>(
    comeBack,
  );
  const onUnparsed = useCallback((source: string, field: string, text: string | null) => {
    setUnparsed((current) => {
      const { [field]: before, ...others } = current[source] ?? {};
      return before === (text ?? undefined)
        ? current
        : { ...current, [source]: text === null ? others : { ...others, [field]: text } };
    });
    if (text !== null) {
      setTextsBack(null);
    }
  }, []);
  const [range, setRange] = useState<TextRange>(comeBack?.range ?? START_RANGE);
  const [submitted, setSubmitted] = useState<Submitted | null>(null);
  // Live: the submitted query runs again whenever its data changes, pushed by the server.
  const [liveOn, setLiveOn] = useState(false);
  // The "load more" request on its way; a new run or leaving the page stops it on the server.
  const moreAbort = useRef<AbortController | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the cleanup is what runs when a new run starts
  useEffect(() => () => moreAbort.current?.abort(), [submitted]);
  // The search a trace was opened from (a row of the result list), for the way back to it.
  const [traceReturn, setTraceReturn] = useState<unknown>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  // Per data source: whether its editor holds text that does not parse yet.
  const [pendingText, setPendingText] = useState<Record<string, boolean>>({});
  const [panelType, setPanelType] = useState<string | null>(comeBack?.panelType ?? null);
  const [tab, setTab] = useState<"result" | "inspect" | "graphSchema" | "plan">("result");
  // Logs or another view, as picked for the data source shown; without a pick, log sources open
  // on "Logs" and other document sources on "Documents" (board Logs.dc.html, frame 7).
  const [logsChoice, setLogsChoice] = useState<{ source: string; logs: boolean } | null>(null);
  // How long the last run took, from asking to the answer, for the bar above the result.
  const [timing, setTiming] = useState<{ run: Submitted; ms: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Analysis steps on the result; they go with the panel when it is added to a dashboard.
  const [steps, setSteps] = useState<Step[]>(comeBack?.steps ?? []);
  // The result and the steps editor share one run, a moment behind typing.
  const deferredSteps = useDeferredValue(steps);
  const tabsId = useId();
  // The saved analysis this editor holds, with the dialogs around saving it.
  const [saved, setSaved] = useState<SavedState | null>(null);
  // The analysis the editor held when its address was left for plain Explore: what was changed on
  // it is still in the editor, and nowhere else.
  const [detached, setDetached] = useState<SavedState | null>(comeBack?.saved ?? null);
  // Per data source the query, and the steps, last put into the editor from a place that still has
  // them (an analysis, the history, a link).
  const [storedQueries, setStoredQueries] = useState<Record<string, unknown>>({});
  const [storedSteps, setStoredSteps] = useState<Step[]>([]);
  // The analysis is left to undo opening it: the editor has again what it had before.
  const [undoing, setUndoing] = useState(false);
  // Options the view keeps itself (a graph's filter bar), for its type and the analysis open
  // when it set them; they travel with the analysis when it is saved (Graph084, decision 10).
  const [viewLook, setViewLook] = useState<ViewLook | null>(comeBack?.viewLook ?? null);
  const [saveDialog, setSaveDialog] = useState<SaveMode | null>(null);
  // The graph panel's exploration (board Graph084, frames 11 to 13): what saving reads from it,
  // the keys chosen per label, and whether the dialog open saves one.
  const explorationSource = useRef<ExplorationSource | null>(null);
  const registerExploration = useCallback((source: ExplorationSource | null) => {
    explorationSource.current = source;
  }, []);
  const [explorationKeys, setExplorationKeys] = useState<Record<string, string | null>>({});
  // What the save dialog shows of the exploration: captured when it opens and when a key
  // changes, in handlers, never while the page renders.
  const [explorationDraft, setExplorationDraft] = useState<ExplorationDraft | null>(null);
  const [savedHere, setSavedHere] = useSavedHere(saved?.analysis.id ?? null);
  const [opening, setOpening] = useState(false);
  // `retry` sends the refused save again over the newer version (a rename or a move); without
  // it, overwriting saves the editor.
  const [conflict, setConflict] = useState<{
    newer: NewerVersion;
    compareOnly: boolean;
    retry?: ((version: number) => void) | undefined;
  } | null>(null);
  const [confirmLoad, setConfirmLoad] = useState<Analysis | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The analysis in the address that cannot be opened here, so the page no longer waits for it.
  const [refused, setRefused] = useState<string | null>(null);
  // The editor holds a query from a share link that has not run yet: anyone can craft such a
  // link, so it waits for an explicit Run under the signed-in person's name.
  const [fromLink, setFromLink] = useState(false);
  const folders = useQuery({
    ...foldersQuery(orgId),
    enabled: permissions.has("folders:read"),
  });
  // The analysis named in the address, loaded once into the editor: as it is stored now, never the
  // version the cache still holds from an earlier visit. That one opens only where asking fails.
  const requested = useQuery({
    ...analysisQuery(orgId, analysisId ?? ""),
    enabled: analysisId !== undefined && saved?.analysis.id !== analysisId,
    staleTime: 0,
  });
  const gone = requested.isError && isMissing(requested.error);
  const found =
    requested.data !== undefined &&
    requested.data.id === analysisId &&
    saved?.analysis.id !== analysisId &&
    requested.isFetchedAfterMount &&
    !gone
      ? requested.data
      : undefined;
  // The open analysis, read again now and then: a newer version saved elsewhere shows at once.
  const watched = useQuery({
    ...analysisQuery(orgId, saved?.analysis.id ?? ""),
    enabled: saved !== null,
    refetchInterval: 30_000,
  });
  const newer =
    saved !== null &&
    watched.data !== undefined &&
    watched.data.id === saved.analysis.id &&
    watched.data.version > saved.analysis.version
      ? withModel(watched.data)
      : null;
  const newerAuthor = useQuery({
    queryKey: [ANALYSES_KEY, orgId, "author", newer?.id ?? "", newer?.version ?? 0],
    queryFn: async ({ signal }) => {
      const page = await fetchVersions(orgId, newer?.id ?? "", { limit: 1 }, signal);
      return page.items[0]?.authorName ?? null;
    },
    enabled: newer !== null,
    retry: false,
  });
  // Leaving for Explore without an analysis in the address keeps the editor, now unsaved.
  const [lastId, setLastId] = useState(analysisId);
  if (lastId !== analysisId) {
    setLastId(analysisId);
    // What could not be opened belonged to the address before.
    setLoadError(null);
    setRefused(null);
    if (analysisId === undefined && saved !== null) {
      if (!undoing) {
        setDetached(saved);
      }
      setSaved(null);
    }
    setUndoing(false);
  }
  // One save at a time: a second Ctrl+S while one is on its way does nothing, so the second
  // cannot run into a conflict with the first.
  const saving = useRef(false);
  const persist = useMutation({
    mutationFn: (job: () => Promise<Analysis>) => job(),
    onSettled: () => {
      saving.current = false;
    },
  });

  // Only the sources the caller may query (the role or a grant).
  const list = (datasources.data ?? []).filter(
    (source) => sourceAccess(source.access, permissions).query,
  );
  // The shared state of a link that is in the editor, or was refused.
  const [shareSeen, setShareSeen] = useState<string | undefined>(undefined);
  // The chosen source (or the last one used), else the organization's default, else the first.
  const last = list.find((d) => d.id === chosen);
  // A source added a moment ago is not in the kept list yet: the fresh list says whether it is
  // there, before another source opens and is asked for its schema. Once one has opened, the page
  // never goes back to waiting: what was typed in it would go.
  // A saved analysis or a shared state in the address names its source itself: until it is in
  // the editor, none opens.
  const [opened, setOpened] = useState(false);
  const listStale = datasources.isFetching && !datasources.isFetchedAfterMount;
  const addressPending =
    (analysisId !== undefined &&
      saved?.analysis.id !== analysisId &&
      refused !== analysisId &&
      !requested.isError) ||
    (share !== undefined && share !== shareSeen);
  const awaitingSource =
    !opened &&
    !datasources.isError &&
    (addressPending || (chosen !== null && last === undefined && listStale));
  const datasource = awaitingSource ? undefined : (last ?? preferredSource(list));
  // Whether the work kept when the session ended is in the editor; null once that is settled.
  const [cameBack, setCameBack] = useState<boolean | null>(null);
  if (!opened && datasource !== undefined) {
    setOpened(true);
    if (comeBack !== null) {
      const back = datasource.id === comeBack.source;
      setCameBack(back);
      if (!back) {
        // Its range, steps and view belong to its query, not to the source that opens instead.
        setChosen(datasource.id);
        setQueries({});
        setTextsBack(null);
        setRange(START_RANGE);
        setSteps([]);
        setPanelType(null);
        setViewLook(null);
        setDetached(null);
      }
    }
  }
  // Forgotten once it is in the editor, or once the list as it is now has no source for it.
  const sourceGone =
    cameBack === false &&
    !listStale &&
    !datasources.isError &&
    !list.some((d) => d.id === comeBack?.source);
  const settled = cameBack === true || sourceGone;
  const onSettled = useEffectEvent(() => {
    forgetExplore({ userId: meId, orgId }, undefined);
    setCameBack(null);
    if (sourceGone) {
      showToast({ message: t("explore.kept.noSource"), tone: "info" });
    }
  });
  useEffect(() => {
    if (settled) {
      onSettled();
    }
  }, [settled]);
  const query =
    datasource === undefined ? null : (queries[datasource.id] ?? emptyQuery(datasource.kind));
  // A field holding something the server would refuse keeps the query from running; a MongoDB
  // field keeps its last valid text and runs that, as its editor says.
  const queryBlocked =
    datasource !== undefined &&
    pendingText[datasource.id] === true &&
    familyOf(datasource.kind) !== "mongo";

  // The run whose result is on screen: the last one until the new one has its own.
  const [shownRun, setShownRun] = useState<Submitted | null>(null);
  const streamed = (run: Submitted) => {
    const kind = list.find((d) => d.id === run.datasourceId)?.kind;
    return kind !== undefined && GRAPH_STREAM_KINDS.has(kind);
  };
  const result = useQuery<TargetOutcome[]>({
    queryKey: [EXPLORE_KEY, orgId, submitted],
    enabled: submitted !== null,
    staleTime: Number.POSITIVE_INFINITY,
    // Each run is a new answer of up to the response size limit; only the latest one stays.
    gcTime: RESULT_GC_MS,
    ...STREAM_RETRY,
    // A new run keeps the result before it until its own is there; an error takes its place. Not
    // from another data source, and not for graphs: those show how far they are read, and a held
    // graph ends with its run.
    placeholderData: (last) =>
      submitted !== null &&
      shownRun?.datasourceId === submitted.datasourceId &&
      !streamed(submitted)
        ? last
        : undefined,
    queryFn: async ({ signal, queryKey }) => {
      const run = submitted as Submitted;
      const timeRange = { from: run.from, to: run.to };
      const started = performance.now();
      const body = {
        queries: [{ refId: REF_ID, datasourceId: run.datasourceId, query: run.query }],
        timeRange,
        maxDataPoints: MAX_DATA_POINTS,
        intervalMs: intervalFor(timeRange),
        variables: run.variables,
        // Explore keeps what the user ran, for them alone (docs/api/explore-history.md).
        explore: true,
      };
      // Graph sources read as a stream (board Graph087, D3), with the reading card in the result.
      const response = streamed(run)
        ? await readGraphs(
            exploreReadingKey(orgId),
            // Held results live as long as this run's cache entry.
            heldOwnerOf(client, queryKey),
            orgId,
            (options) => runQueryStreamed(orgId, body, options),
            signal,
          )
        : await runQuery(orgId, body, signal);
      setTiming({ run, ms: Math.round(performance.now() - started) });
      void client.invalidateQueries({ queryKey: [HISTORY_KEY, orgId] });
      dropOlderResults(client, [EXPLORE_KEY, orgId], queryKey);
      return outcomesOf(response, [REF_ID]);
    },
  });
  const outdated = result.isPlaceholderData;
  if (!outdated && result.data !== undefined && shownRun !== submitted) {
    setShownRun(submitted);
  }
  const lasting = useLasting(result.isFetching);
  // The count query of the logs view runs beside the line query (Loki only, see logsVolume.ts).
  const submittedKind =
    submitted === null ? undefined : list.find((d) => d.id === submitted.datasourceId)?.kind;
  const logsVolume = useLogsVolume(orgId, submitted, submittedKind);
  // Graph steps run with the query, in the database where the source can: the result above stays
  // the query's own (drawn as the graph); this run answers what the steps make of it.
  // Settled for a moment first: a number being typed or a choice being tried asks the database
  // once; the browser previews the steps meanwhile.
  const graphSteps = useSettled(
    graphStepsByQuery(deferredSteps).get(REF_ID),
    GRAPH_STEPS_SETTLE_MS,
  );
  const stepped = useQuery({
    queryKey: [EXPLORE_STEPS_KEY, orgId, submitted, graphSteps ?? null],
    enabled:
      submitted !== null && graphSteps !== undefined && result.data !== undefined && !outdated,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: RESULT_GC_MS,
    ...BUSY_RETRY,
    queryFn: async ({ signal }) => {
      const run = submitted as Submitted;
      const timeRange = { from: run.from, to: run.to };
      const response = await runQuery(
        orgId,
        {
          queries: [
            {
              refId: REF_ID,
              datasourceId: run.datasourceId,
              query: run.query,
              steps: graphSteps ?? [],
            },
          ],
          timeRange,
          maxDataPoints: MAX_DATA_POINTS,
          intervalMs: intervalFor(timeRange),
          variables: run.variables,
        },
        signal,
      );
      return outcomesOf(response, [REF_ID]);
    },
  });
  // A range that ends now moves with each live run; any other stays as it was resolved.
  const moving = submitted !== null && submitted.range.to.trim() === "now";
  const length = submitted === null ? 0 : submitted.to - submitted.from;
  const liveSpec: LiveSpec | null =
    !liveOn || submitted === null
      ? null
      : {
          queries: [
            { refId: REF_ID, datasourceId: submitted.datasourceId, query: submitted.query },
          ],
          ...(moving
            ? { lastMs: length }
            : { timeRange: { from: submitted.from, to: submitted.to } }),
          maxDataPoints: MAX_DATA_POINTS,
          intervalMs: intervalFor({ from: submitted.from, to: submitted.to }),
          variables: submitted.variables,
        };
  // Results go to the run the subscription was started for; a new run starts a new one.
  const live = useLiveSubscription(
    orgId,
    liveSpec,
    [EXPLORE_KEY, orgId, submitted],
    (results, _at, key) => {
      // The pushed result replaces the run's answer; pages loaded after it belonged to the old one.
      void writeLiveResult(client, key, results, [REF_ID]);
      setMore({ of: null, pages: [], loading: false, error: null });
    },
  );
  const liveText = liveNote(t, live);

  function run(
    nextRange = range,
    nextQuery: unknown = query,
    target: DatasourceSummary | undefined = datasource,
    // A history entry replaces the editor's text, so text still waiting in a field is moot.
    ignoreBlocked = false,
  ) {
    // A field that holds something the server would refuse keeps the query from running; the
    // field says why.
    if (
      target === undefined ||
      !hasQuery(nextQuery, target.kind) ||
      (queryBlocked && !ignoreBlocked)
    ) {
      return;
    }
    // A new run leaves an old refusal behind, of a filter or of what could not be opened, and
    // shows its result.
    setFilterError(null);
    setLoadError(null);
    setPhoneCard(null);
    const resolved = resolveRange(nextRange, Date.now());
    if (!resolved.ok) {
      setRangeError(t(`dashboards.time.error.${resolved.error}`));
      return;
    }
    setRangeError(null);
    setFromLink(false);
    // Any run but a trace by its id leaves the list a trace was opened from behind.
    if (traceMode(nextQuery) !== "traceId") {
      setTraceReturn(null);
    }
    setSubmitted((current) => ({
      datasourceId: target.id,
      query: normalizeQuery(nextQuery, target.kind),
      range: nextRange,
      ...resolved.range,
      run: (current?.run ?? 0) + 1,
      variables: runVariables(nextQuery, samples[target.id] ?? {}, declared[target.id] ?? []),
    }));
  }

  /** Puts a saved analysis into the editor and runs it. */
  function load(analysis: Analysis) {
    const full = withModel(analysis);
    const target = full?.model.targets[0];
    const source =
      target === undefined ? undefined : list.find((d) => d.id === target.datasourceId);
    if (full === null || target === undefined || source === undefined) {
      setLoadError(t("analyses.explore.noSource"));
      setRefused(analysis.id);
      return;
    }
    setLoadError(null);
    // A query written for this source that is not on screen: the question on the way here was not
    // about it, so it can be put back.
    const before = queries[source.id] ?? null;
    if (
      datasource !== undefined &&
      datasource.id !== source.id &&
      JSON.stringify(before) !== JSON.stringify(storedQueries[source.id])
    ) {
      offerUndo(source, before, target.query, () => {
        setChosen(datasource.id);
        setRange(range);
        setSteps(steps);
        setPanelType(panelType);
        setViewLook(viewLook);
        setSubmitted(submitted);
        setDetached(saved ?? detached);
        setUndoing(true);
        void navigate({ to: "/explore", search: {} });
      });
    }
    setUndoing(false);
    setChosen(source.id);
    setQueries((current) => ({ ...current, [source.id]: target.query }));
    setStoredQueries((current) => ({ ...current, [source.id]: target.query }));
    setStoredSteps(asSteps(full.model.steps));
    setPendingText((current) => ({ ...current, [source.id]: false }));
    setSteps(asSteps(full.model.steps));
    setStepsOpen(null);
    setPanelType(full.model.visualization.type);
    setViewLook(null);
    const nextRange = full.model.timeRange ?? range;
    setRange(nextRange);
    setFilterError(null);
    setLoads((n) => n + 1);
    setSaved({ analysis: full, baseline: null, openedAt: Date.now() });
    setDetached(null);
    setConflict(null);
    client.setQueryData(analysisQuery(orgId, full.id).queryKey, full);
    // For the list's "last opened" order; a failure there changes nothing here.
    recordOpen(orgId, full.id).catch(() => undefined);
    run(nextRange, target.query, source, true);
  }
  /**
   * Puts the work kept when the session ended back into the editor, unrun and still unsaved. On a
   * version that is no longer the stored one it stays a change of that one, so the page names the
   * newer version and saving asks.
   */
  function putBack(kept: KeptExplore & { saved: SavedState }, stored: Analysis) {
    const full = withModel(stored);
    const before = kept.saved.analysis;
    setLoadError(null);
    setChosen(kept.source);
    setQueries((current) => ({ ...current, [kept.source]: kept.query }));
    setTextsBack(kept);
    setSteps(kept.steps);
    setPanelType(kept.panelType);
    setViewLook(kept.viewLook);
    setRange(kept.range);
    setLoads((n) => n + 1);
    setSaved({
      ...kept.saved,
      analysis:
        full !== null && full.version === before.version
          ? full
          : { ...before, access: stored.access },
    });
    setDetached(null);
  }
  // A shared state from a link goes into the editor once the sources are there, without running:
  // the link may come from anyone, so the person checks the query and runs it themselves. The
  // address then forgets it, so a reload keeps what was changed since.
  // A kept list counts as fresh for a while and may not know a source added a moment ago: where
  // the address names one that is not in it, the list is asked for once before that is said.
  const named =
    share !== undefined && share !== shareSeen
      ? decodeShare(
          share,
          PANELS.map((p) => p.type),
        )?.datasourceId
      : found === undefined
        ? undefined
        : withModel(found)?.model.targets[0]?.datasourceId;
  const [lookedFor, setLookedFor] = useState<string | undefined>(undefined);
  const unlisted = named !== undefined && named !== lookedFor && !list.some((d) => d.id === named);
  const loaded = datasources.data !== undefined;
  const listFresh = loaded && !unlisted;
  const lookUp = useEffectEvent((id: string) => {
    void datasources.refetch({ cancelRefetch: false }).then(() => setLookedFor(id));
  });
  useEffect(() => {
    if (unlisted && loaded) {
      lookUp(named);
    }
  }, [unlisted, named, loaded]);
  const shareArrived = share !== undefined && share !== shareSeen && listFresh ? share : undefined;
  function openShared(state: SharedExplore | null) {
    const target = state === null ? undefined : list.find((d) => d.id === state.datasourceId);
    if (state === null) {
      setLoadError(t("explore.share.broken"));
    } else if (state.orgId !== orgId) {
      setLoadError(t("explore.share.otherOrg"));
    } else if (target === undefined) {
      setLoadError(t("explore.share.noSource"));
    } else {
      setLoadError(null);
      setChosen(target.id);
      setQueries((current) => ({ ...current, [target.id]: state.query }));
      setPendingText((current) => ({ ...current, [target.id]: false }));
      setSteps(asSteps(state.steps));
      setStoredSteps(asSteps(state.steps));
      setStepsOpen(null);
      setPanelType(state.panel ?? null);
      setViewLook(null);
      setRange(state.range);
      setFilterError(null);
      setLoads((n) => n + 1);
      // A result shown before belongs to another query, and a new time range must not run this one.
      setSubmitted(null);
      setFromLink(true);
      // The link's query is not the open analysis: saving it makes a new one, never overwrites.
      // (Leaving the analysis's address detaches it as well; this does not depend on that.)
      setSaved(null);
      setDetached(null);
      setStoredQueries((current) => ({ ...current, [target.id]: state.query }));
      setConflict(null);
    }
    void navigate({ to: "/explore", search: {}, replace: true });
  }
  const onShareArrived = useEffectEvent((value: string) => {
    setShareSeen(value);
    openShared(
      decodeShare(
        value,
        PANELS.map((p) => p.type),
      ),
    );
  });
  useEffect(() => {
    if (shareArrived !== undefined) {
      onShareArrived(shareArrived);
    }
  }, [shareArrived]);
  // The analysis from the address goes into the editor once both it and the fresh sources are there.
  const arrived = listFresh ? found : undefined;
  const onArrived = useEffectEvent((analysis: Analysis) => {
    const owner = { userId: meId, orgId };
    const kept = readExplore(owner, analysis.id);
    const known = list.some((d) => d.id === kept?.source);
    if (kept === null || kept.saved === null || !known) {
      if (kept !== null && !known && datasources.isFetchedAfterMount && !datasources.isError) {
        forgetExplore(owner, analysis.id);
        showToast({ message: t("explore.kept.noSource"), tone: "info" });
      }
      load(analysis);
      return;
    }
    putBack({ ...kept, saved: kept.saved }, analysis);
    forgetExplore(owner, analysis.id);
  });
  useEffect(() => {
    if (arrived !== undefined) {
      onArrived(arrived);
    }
  }, [arrived]);

  // The source of the run shown, which another one chosen since does not change.
  const submittedSource =
    submitted === null ? undefined : list.find((source) => source.id === submitted.datasourceId);
  // "Summarize" at the result: the source and query of the run shown (board frame 9).
  const summary = useExploreAiSummary(
    orgId,
    {
      id: submittedSource?.id ?? "",
      kind: submittedSource?.kind ?? "",
      name: submittedSource?.name ?? "",
    },
    submitted === null || submittedSource === undefined
      ? null
      : {
          id: submitted.run,
          query: submitted.query,
          timeRange: { from: submitted.from, to: submitted.to },
          intervalMs: intervalFor({ from: submitted.from, to: submitted.to }),
        },
  );

  const guide = useExploreGuide(orgId, datasource ?? { id: "", kind: "" });
  // The start help stands below the editor and the AI row: it comes once both have their height.
  const editorSettled = useQueryEditorSettled(datasource?.kind);
  const aiStatus = useQuery(aiStatusQuery(orgId));
  const startSettled = editorSettled && !awaitsFirstAnswer(aiStatus);
  const succeeded = result.data?.some((outcome) => "result" in outcome) === true;
  const firstResultTip = useTip("explore.first-result", succeeded);
  const runShortcutTip = useTip("explore.run-shortcut", succeeded && ranWithMouse);
  const stepsTip = useTip("explore.steps", succeeded && startedNoCode);

  // A query handed over to be saved ("Als Panel speichern" in Fragen) opens the save dialog once
  // it is in the editor, for someone who may save analyses.
  const saveOnArrival = useRef(handoff?.save === true);
  // That dialog shows the query in full before it is saved: it was written in the chat.
  const [savingHandoff, setSavingHandoff] = useState(false);
  useEffect(() => {
    if (saveDialog === null) {
      setSavingHandoff(false);
      // The next dialog captures the exploration anew, or saves none.
      setExplorationDraft(null);
    }
  }, [saveDialog]);
  const mayCreateAny =
    permissions.has("analyses:write") ||
    (folders.data ?? []).some((folder) => folder.access?.write === true);
  useEffect(() => {
    if (saveOnArrival.current && mayCreateAny && datasource !== undefined && query !== null) {
      saveOnArrival.current = false;
      setSaveDialog("save");
      setSavingHandoff(true);
    }
  }, [mayCreateAny, datasource, query]);

  // A list read again in vain keeps the page, and with it what is being written.
  const listFailure = pageFailure(datasources);
  if (listFailure !== null) {
    return (
      <FormAlert>
        <p>
          {listFailure.error === null ? t("common.loading") : errorMessage(t, listFailure.error)}
        </p>
        <Button
          size="small"
          className="notice__action"
          onClick={listFailure.retry}
          disabled={datasources.isFetching}
        >
          {t("common.retry")}
        </Button>
      </FormAlert>
    );
  }
  if (datasources.isPending || awaitingSource) {
    return <Skeleton lines={4} />;
  }
  if (datasource === undefined || query === null) {
    return (
      <EmptyState
        icon="dataSources"
        title={t("explore.noDatasources.title")}
        actions={
          permissions.has("datasources:write") ? (
            <Link to="/data-sources/new" search={{}} className={buttonClass()}>
              <Icon name="plus" />
              {t("explore.noDatasources.add")}
            </Link>
          ) : undefined
        }
      >
        {permissions.has("datasources:write")
          ? t("explore.noDatasources.textAdmin")
          : t("explore.noDatasources.text")}
      </EmptyState>
    );
  }

  // What the drawn result belongs to: its range and its place in the page.
  const drawnRun = outdated ? shownRun : submitted;
  const current = more.of === submitted ? more : { pages: [], loading: false, error: null };
  const outcomes = appendPages(result.data ?? [], REF_ID, current.pages);
  // The run on its way has no next page yet.
  const nextCursor = outdated ? undefined : documentsOf(outcomes)[0]?.documents.nextCursor;

  async function loadMore(cursor: string) {
    const run = submitted;
    if (run === null) {
      return;
    }
    setMore({ of: run, pages: current.pages, loading: true, error: null });
    const keep = (update: (pages: DocumentSet[]) => typeof more) =>
      setMore((state) => (state.of === run ? update(state.pages) : state));
    moreAbort.current?.abort();
    const controller = new AbortController();
    moreAbort.current = controller;
    try {
      const timeRange = { from: run.from, to: run.to };
      const response = await runQuery(
        orgId,
        {
          queries: [{ refId: REF_ID, datasourceId: run.datasourceId, query: run.query, cursor }],
          timeRange,
          maxDataPoints: MAX_DATA_POINTS,
          intervalMs: intervalFor(timeRange),
          variables: run.variables,
        },
        controller.signal,
      );
      const [outcome] = outcomesOf(response, [REF_ID]);
      if (outcome !== undefined && "result" in outcome && outcome.result.shape === "documents") {
        const page = outcome.result.documents;
        keep((pages) => ({ of: run, pages: [...pages, page], loading: false, error: null }));
      } else {
        const message =
          outcome !== undefined && "error" in outcome
            ? errorBodyMessage(t, outcome.error)
            : t("documents.more.failed");
        keep((pages) => ({ of: run, pages, loading: false, error: message }));
      }
    } catch (problem) {
      // Stopped on purpose (a new run, or the page was left): nothing to report.
      if (controller.signal.aborted) {
        return;
      }
      keep((pages) => ({ of: run, pages, loading: false, error: errorMessage(t, problem) }));
    }
  }
  // An entry goes into the editor without running; a data source the caller can no longer pick
  // is never loaded (the server hides such entries, so this only guards a stale list).
  function loadEntry(entry: HistoryEntry): DatasourceSummary | undefined {
    const target = list.find((d) => d.id === entry.datasourceId);
    if (target === undefined) {
      return undefined;
    }
    const from = datasource?.id;
    setChosen(target.id);
    setFilterError(null);
    writePreference(LAST_DATASOURCE_KEY, target.id);
    setQueries((current) => ({ ...current, [target.id]: entry.query }));
    setStoredQueries((current) => ({ ...current, [target.id]: entry.query }));
    setDetached(null);
    setPendingText((current) => ({ ...current, [target.id]: false }));
    setLoads((n) => n + 1);
    offerUndo(target, queries[target.id] ?? null, entry.query, () => {
      if (from !== undefined && from !== target.id) {
        setChosen(from);
        writePreference(LAST_DATASOURCE_KEY, from);
      }
    });
    return target;
  }
  /** Offers to put back the query `value` replaced, where there was another one. */
  function offerUndo(
    target: DatasourceSummary,
    before: unknown,
    value: unknown,
    // Puts back what else the change took.
    restore?: () => void,
  ) {
    if (
      before === null ||
      !hasQuery(before, target.kind) ||
      JSON.stringify(before) === JSON.stringify(value)
    ) {
      return;
    }
    showToast({
      message: t("explore.guide.replaced"),
      undo: () => {
        setQueries((current) => ({ ...current, [target.id]: before }));
        setPendingText((current) => ({ ...current, [target.id]: false }));
        setLoads((n) => n + 1);
        restore?.();
      },
    });
  }
  /**
   * Copies a link to what is on screen: the saved analysis where it opens the same for everyone,
   * else the state. An analysis without a range of its own opens with the one Explore starts with.
   */
  function shareCurrent() {
    if (datasource === undefined) {
      return;
    }
    const opensAlike =
      saved !== null &&
      (saved.analysis.model.timeRange !== null ||
        (range.from === START_RANGE.from && range.to === START_RANGE.to));
    let url: string;
    if (saved !== null && !dirty && opensAlike) {
      url = shareUrl(window.location.origin, { analysis: saved.analysis.id });
    } else {
      const value = encodeShare({
        orgId,
        datasourceId: datasource.id,
        query,
        range,
        steps: storableTransformations(steps),
        panel: panelType ?? undefined,
      });
      if (value.length > MAX_SHARE_CHARS) {
        showToast({ message: t("explore.share.tooLong") });
        return;
      }
      url = shareUrl(window.location.origin, { share: value });
    }
    void writeClipboard(url).then((done) =>
      showToast({ message: done ? t("explore.share.copied") : t("explore.share.failed") }),
    );
  }
  /**
   * Puts a query from the guide into the editor (a starter, a schema action, a cheat sheet
   * entry), runs it when asked, and offers to undo replacing a query that was there.
   */
  function applyGuideQuery(
    value: unknown,
    how: "run" | "insert",
    noCode = false,
    // Puts back what else the change took (a step folded into the query).
    restore?: () => void,
  ) {
    const target = datasource;
    if (target === undefined) {
      return;
    }
    const before = query;
    setQueries((current) => ({ ...current, [target.id]: value }));
    setPendingText((current) => ({ ...current, [target.id]: false }));
    setFilterError(null);
    // A new editor, so editors with state of their own (MongoDB stages) start from the query.
    setLoads((n) => n + 1);
    if (how === "run") {
      run(range, value, target, true);
    }
    // Whatever was written before can come back, whether the new query runs or not.
    offerUndo(target, before, value, restore);
    if (noCode) {
      setStartedNoCode(true);
      if (phone) {
        setPhoneCard("steps");
      }
      // The steps are where the result is shaped without code: the way to add one gets focus.
      requestAnimationFrame(() => stepsButton.current?.focus());
    }
  }
  /** Puts a trace query into the editor and runs it, without the undo toast of a guide query. */
  function runTraceQuery(value: unknown) {
    const target = datasource;
    if (target === undefined) {
      return;
    }
    setQueries((current) => ({ ...current, [target.id]: value }));
    setPendingText((current) => ({ ...current, [target.id]: false }));
    setLoads((n) => n + 1);
    run(range, value, target, true);
  }
  /** What Explore offers a trace: open one by its id, go back to the list, filter by a value. */
  const traceHost =
    datasource === undefined || familyOf(datasource.kind) !== "trace"
      ? undefined
      : {
          open: (traceId: string) => {
            // The list the trace is opened from stays the way back, also across linked traces.
            const from =
              submitted !== null && traceMode(submitted.query) !== "traceId"
                ? submitted.query
                : traceReturn;
            runTraceQuery({ traceId });
            setTraceReturn(from);
          },
          back:
            traceReturn === null
              ? undefined
              : () => {
                  runTraceQuery(traceReturn);
                },
          widen:
            range.from === "now-24h" && range.to === "now"
              ? undefined
              : () => {
                  const next = { from: "now-24h", to: "now" };
                  setRange(next);
                  run(next);
                },
          reset: () => {
            const target = datasource;
            setQueries((current) => ({ ...current, [target.id]: emptyQuery(target.kind) }));
            setLoads((n) => n + 1);
            setSubmitted(null);
          },
          filter: (key: string, value: string) => {
            const base = parseTraceSearch(
              traceReturn !== null && traceMode(traceReturn) === "search" ? traceReturn : {},
            );
            runTraceQuery(
              traceSearchQuery({
                ...base,
                tags: [...base.tags.filter(([name]) => name !== key), [key, value]],
              }),
            );
          },
        };
  function openCheatSheet(topic?: string) {
    setHelpFocus(topic === undefined ? undefined : snippetOfTopic(guide, topic));
    if (phone) {
      setPhoneCard("help");
    } else {
      setHelpOpen(true);
    }
  }
  const kindShapes = kinds.data?.find((k) => k.kind === datasource.kind)?.shapes ?? ["frame"];
  const kindName = kinds.data?.find((k) => k.kind === datasource.kind)?.name ?? datasource.kind;
  // Nothing written and nothing run yet: the start panel shows instead of the hint.
  // The pattern builder has a start of its own (board Graph083, frame 3).
  const blank =
    (submitted === null || submitted.datasourceId !== datasource.id) &&
    patternOf(query) === undefined &&
    (!hasQuery(query, datasource.kind) ||
      JSON.stringify(query) === JSON.stringify(emptyQuery(datasource.kind)));
  // A hint next to a failed run, else next to a result cut at the row limit without a time filter.
  const failure =
    result.error ??
    outcomes.flatMap((outcome) => ("error" in outcome ? [outcome.error] : []))[0] ??
    null;
  const problem = failure === null ? null : problemOf(failure);
  const truncated = outcomes.some(
    (outcome) =>
      "result" in outcome &&
      outcome.result.shape === "frame" &&
      outcome.result.frame.meta?.rowsTruncated === true,
  );
  const hint: Hint | null =
    guide.guide === undefined || submitted === null
      ? null
      : problem !== null
        ? hintFor(guide.guide.errors, problem)
        : truncated && !/\$__time|timeRange/.test(queryText(submitted.query))
          ? { id: "rowLimit", text: "help.hint.rowLimit", params: {}, topic: "time" }
          : null;
  const takesDocuments = kindShapes.includes("documents");
  // Paths to suggest for the projection: those of the last result's documents.
  const resultFields = documentsOf(outcomes).flatMap(({ documents }) =>
    projectionPaths(schemaOf(documents)),
  );
  // One list of steps for the result: the projection (edited under the query) and the
  // analysis steps after it, run once for the panel and the steps editor.
  const projection = projectionFor(steps, REF_ID);
  const projected = projection !== undefined && projectionApplies(projection);
  // A projection step the server would refuse waits for a fix before it leaves the page.
  const blocked = hasProjectionProblems(steps);
  const stepsRun = runPanelSteps(
    deferredSteps,
    outcomes,
    calendar,
    graphSteps === undefined ? undefined : stepped.data,
  );
  // The suggestion follows what the panel will get: documents, or the frame of a projection.
  // With a trace step, that is what the steps left: a smaller trace, a table or a graph.
  const traceStepped = deferredSteps.some((step) => step.disabled !== true && isTraceStep(step));
  const results: QueryResult[] = traceStepped
    ? [
        ...stepsRun.traces.map((x) => ({ shape: "trace" as const, trace: x.trace })),
        ...stepsRun.graphs.map((g) => ({ shape: "graph" as const, graph: g.graph })),
        ...stepsRun.frames.map((f) => ({ shape: "frame" as const, frame: f.frame })),
      ]
    : [
        ...outcomes.flatMap((o) =>
          "result" in o && !(projected && o.result.shape === "documents") ? [o.result] : [],
        ),
        ...(projected
          ? stepsRun.frames.map((f) => ({ shape: "frame" as const, frame: f.frame }))
          : []),
      ];
  const shapes: Shape[] = projected ? [...new Set<Shape>([...kindShapes, "frame"])] : kindShapes;
  const choices = panelsForShapes(shapes);
  const type = panelType ?? (results.length > 0 ? suggestPanel(results) : "table");
  // A saved analysis keeps its visualization options while its type stays.
  const savedLook =
    saved !== null && saved.analysis.model.visualization.type === type
      ? saved.analysis.model.visualization
      : undefined;
  const ownLook =
    viewLook !== null &&
    viewLook.type === type &&
    viewLook.analysis === (saved?.analysis.id ?? null)
      ? viewLook.options
      : {};
  const panel: PanelModel = {
    id: "explore",
    type,
    title: "",
    grid: { x: 0, y: 0, w: 12, h: 8 },
    targets:
      submitted === null
        ? []
        : [{ refId: REF_ID, datasourceId: submitted.datasourceId, query: submitted.query }],
    transformations: steps,
    options: { ...(savedLook?.options ?? {}), ...ownLook },
    fieldConfig: savedLook?.fieldConfig ?? {},
  };

  // Documents get their own views as on the board: the documents, their schema, and the table
  // of a projection. The views are visualizations; the projection stays a visible step.
  const docsResult = outcomes.some(
    (outcome) => "result" in outcome && outcome.result.shape === "documents",
  );
  // Logs are a view on the same documents (board Logs.dc.html): offered where the view finds a
  // time to read, chosen first for log sources. Nothing about the result changes with it.
  const logDocuments = documentsOf(outcomes)[0]?.documents;
  const logSource = submittedKind === undefined ? undefined : logSourceOf(submittedKind);
  const logsOffer =
    logDocuments === undefined || logSource === undefined || submitted === null
      ? "none"
      : logsOfferFor(
          logSource,
          resolveFields(
            logSource,
            logDocuments.documents,
            readFieldChoice(submitted.datasourceId),
            timeFieldOf(submitted.query),
          ),
        );
  const logsOffered = logsOffer !== "none";
  const logsPicked =
    logsChoice !== null && submitted !== null && logsChoice.source === submitted.datasourceId
      ? logsChoice.logs
      : logsOffer === "preselect";
  // A graph source shows its schema and the query plan beside the result (board Graph083).
  const submittedFamily = submittedKind === undefined ? undefined : familyOf(submittedKind);
  const graphTabs = submittedFamily === "cypher" || submittedFamily === "gsql";
  const tabNames: ResultTab[] = docsResult
    ? [...(logsOffered ? (["logs"] as const) : []), "documents", "schema", "result", "inspect"]
    : graphTabs
      ? ["result", "graphSchema", "plan", "inspect"]
      : ["result", "inspect"];
  const view: ResultTab =
    tab === "inspect"
      ? "inspect"
      : graphTabs && (tab === "graphSchema" || tab === "plan")
        ? tab
        : logsOffered && logsPicked
          ? "logs"
          : docsResult && type === "documents"
            ? "documents"
            : docsResult && type === "schema"
              ? "schema"
              : "result";
  // The documents and their schema as the query answered them, before any projection.
  const viewPanel: PanelModel =
    (view === "documents" || view === "schema") && projected
      ? { ...panel, transformations: [] }
      : panel;
  // A table of documents needs a projection first; the view offers to add one.
  const tableWaits = docsResult && view === "result" && !projected && type === "table";
  const topFields = [...new Set(resultFields)].filter((path) => !path.includes(".")).slice(0, 12);
  // The documents view names the count once, here beside the tabs; its status line says the
  // rest (cut off, more at the source, how long the query took).
  const countOnly = view === "documents";
  const sizeLabel = resultSize(t, language, outcomes, !countOnly && nextCursor !== undefined);
  // Its time stays with a kept result, so the words above it do not shift for a moment.
  const timed = timing?.run === submitted || (outdated && timing?.run === drawnRun);
  const tookMs = timed ? timing?.ms : undefined;

  const viewName = (name: ResultTab): string =>
    // With documents, the third view is their table, or the chart picked instead.
    name === "result" && docsResult
      ? type === "documents" || type === "schema" || type === "table"
        ? t("explore.tab.table")
        : visualizationName(t, type)
      : t(`explore.tab.${name === "graphSchema" ? "schema" : name}`);
  function chooseView(name: ResultTab) {
    if (name === "inspect" || name === "graphSchema" || name === "plan") {
      setTab(name);
      return;
    }
    setTab("result");
    if (submitted !== null) {
      setLogsChoice({ source: submitted.datasourceId, logs: name === "logs" });
    }
    if (name === "logs") {
      return;
    }
    if (name === "documents" || name === "schema") {
      setPanelType(name);
    } else if (type === "documents" || type === "schema") {
      setPanelType("table");
    }
  }

  /** The editor as an analysis model; `base` gives the name and the queries beyond the first. */
  function currentModel(
    base: AnalysisModel | undefined,
    keepRange: boolean,
    target: DatasourceSummary,
    text: unknown,
  ): AnalysisModel {
    const sameType = base?.visualization.type === type;
    return {
      schemaVersion: ANALYSIS_SCHEMA_VERSION,
      title: base?.title ?? "",
      description: base?.description,
      timeRange: keepRange ? range : null,
      targets: [
        { refId: REF_ID, datasourceId: target.id, query: normalizeQuery(text, target.kind) },
        ...(base?.targets.slice(1) ?? []),
      ],
      steps: storableTransformations(steps),
      visualization: {
        type,
        options: sameType ? { ...(base?.visualization.options ?? {}), ...ownLook } : ownLook,
        fieldConfig: sameType ? (base?.visualization.fieldConfig ?? {}) : {},
      },
      // A template from typed text keeps its inputs while its `$name`s stay in the text.
      ...(base?.parameters === undefined
        ? {}
        : {
            parameters: base.parameters.filter((p) =>
              textParameters(queryText(text)).includes(p.name),
            ),
          }),
    };
  }

  /** The inputs the save dialog asks about: a pattern's parameters, or a Cypher text's `$name`s. */
  function templateOf(text: unknown, target: DatasourceSummary): SaveTemplate | undefined {
    const pattern = patternOf(text);
    const common = { orgId, datasourceId: target.id, refId: REF_ID };
    if (pattern !== undefined) {
      const parameters = pattern.parameters ?? [];
      return parameters.length === 0 ? undefined : { ...common, parameters, typesEditable: false };
    }
    if (familyOf(target.kind) !== "cypher" || !isRecord(text) || typeof text.cypher !== "string") {
      return undefined;
    }
    const names = textParameters(text.cypher);
    if (names.length === 0) return undefined;
    const known = [...(saved?.analysis.model.parameters ?? []), ...(declared[target.id] ?? [])];
    return {
      ...common,
      typesEditable: true,
      parameters: names.map(
        (name) => known.find((p) => p.name === name) ?? { name, type: "string" as const },
      ),
    };
  }

  /** The query and model with the inputs the save dialog set. */
  function withInputs(
    model: AnalysisModel,
    parameters: PatternParameter[] | undefined,
  ): AnalysisModel {
    if (parameters === undefined) return model;
    const [first, ...rest] = model.targets;
    const pattern = first === undefined ? undefined : patternOf(first.query);
    if (first !== undefined && pattern !== undefined) {
      return {
        ...model,
        targets: [{ ...first, query: { pattern: { ...pattern, parameters } } }, ...rest],
      };
    }
    return { ...model, parameters };
  }
  const mine =
    saved === null
      ? null
      : currentModel(
          saved.analysis.model,
          saved.analysis.model.timeRange !== null,
          datasource,
          query,
        );
  const mineDetached =
    detached === null
      ? null
      : currentModel(
          detached.analysis.model,
          detached.analysis.model.timeRange !== null,
          datasource,
          query,
        );
  // The first render after loading is what "unchanged" means.
  if (saved !== null && saved.baseline === null && mine !== null) {
    setSaved({ ...saved, baseline: editedPart(mine) });
  }
  const dirty =
    saved !== null &&
    saved.baseline !== null &&
    mine !== null &&
    editedPart(mine) !== saved.baseline;
  // Changes of the analysis whose address was left: like those of an open one, they are nowhere else.
  const changedDetached =
    saved === null &&
    detached !== null &&
    mineDetached !== null &&
    detached.baseline !== null &&
    editedPart(mineDetached) !== detached.baseline;
  // Text in a field of the editor that is not in the query.
  const texts = unparsed[datasource.id] ?? {};
  const halfWritten = Object.keys(texts).length > 0;
  // Without an open analysis: a query that gave no result yet and that no other place has, or steps
  // (the history has none). Opening an analysis puts its own in place of them.
  const ranHere =
    submitted !== null &&
    submitted.datasourceId === datasource.id &&
    succeeded &&
    !outdated &&
    JSON.stringify(submitted.query) === JSON.stringify(normalizeQuery(query, datasource.kind));
  const loose =
    halfWritten ||
    (saved === null &&
      (detached === null || mineDetached === null) &&
      ((hasQuery(query, datasource.kind) &&
        !ranHere &&
        [emptyQuery(datasource.kind), storedQueries[datasource.id]].every(
          (known) => JSON.stringify(known) !== JSON.stringify(query),
        )) ||
        (steps.length > 0 && JSON.stringify(steps) !== JSON.stringify(storedSteps))));
  // What is worth having again after the next sign-in, asked about or not.
  const holdsWork =
    saved === null && (hasQuery(query, datasource.kind) || steps.length > 0 || detached !== null);
  /** Keeps the work in this tab for the sign-in after a session that ended; false if not all of it. */
  function keepWork(): boolean {
    return (
      datasource !== undefined &&
      !Object.keys(texts).some((field) => field.startsWith(NO_WAY_BACK)) &&
      keepExplore({ userId: meId, orgId }, saved?.analysis.id, {
        saved: saved ?? detached,
        source: datasource.id,
        query,
        texts,
        range,
        steps,
        panelType,
        viewLook,
      })
    );
  }
  const allFolders = folders.data ?? [];
  const mayWrite = saved?.analysis.access.write ?? false;
  const mayCreate =
    permissions.has("analyses:write") || allFolders.some((folder) => folder.access?.write === true);

  // A copy is a new analysis: the server takes no query into it from a source the person may not
  // query. Said before the click. With the right on every source, a missing one is in the trash.
  const copyBlocked =
    datasources.data !== undefined &&
    !permissions.has("datasources:query") &&
    saved?.analysis.model.targets
      .slice(1)
      .some((target) => !list.some((source) => source.id === target.datasourceId)) === true
      ? t("analyses.explore.copyBlocked")
      : undefined;
  /** Opens "Save as", or says why there is none (the shortcut, and Save where it means a copy). */
  function openSaveAs(prepare?: () => void) {
    persist.reset();
    if (copyBlocked !== undefined) {
      showErrorToast(copyBlocked);
      return;
    }
    prepare?.();
    setSaveDialog("saveAs");
  }

  /** A saved or created analysis becomes the open one; `baseline` is what it matched. */
  function adopt(analysis: Analysis, baseline: string | null) {
    const full = withModel(analysis);
    if (full === null) {
      return;
    }
    setSaved((current) => ({
      analysis: full,
      baseline,
      openedAt: current?.analysis.id === full.id ? current.openedAt : Date.now(),
    }));
    setDetached(null);
    setStoredQueries((current) => ({
      ...current,
      ...Object.fromEntries(full.model.targets.map((target) => [target.datasourceId, target.query])),
    }));
    setStoredSteps(asSteps(full.model.steps));
    setConflict(null);
    client.setQueryData(analysisQuery(orgId, full.id).queryKey, full);
    void client.invalidateQueries({ queryKey: [ANALYSES_KEY, orgId, "list"] });
    if (analysisId !== full.id) {
      // The editor holds what was just saved: nothing to ask about.
      void navigate({
        to: "/explore",
        search: { analysis: full.id },
        replace: true,
        ignoreBlocker: true,
      });
    }
  }

  async function showConflict(
    current: Analysis,
    compareOnly: boolean,
    retry?: (version: number) => void,
  ) {
    const full = withModel(current);
    if (full === null) {
      return;
    }
    const authorName = await fetchVersions(orgId, full.id, { limit: 1 })
      .then((page) => page.items[0]?.authorName ?? null)
      .catch(() => null);
    setConflict({ newer: { analysis: full, authorName }, compareOnly, retry });
  }

  /** The keys per label an exploration is saved with: stored, then chosen. */
  function chosenKeys(
    chosen: Readonly<Record<string, string | null>> = explorationKeys,
  ): Record<string, string | null> {
    const stored = saved?.analysis.model.exploration?.keys;
    const kept: Record<string, string | null> = {};
    if (stored !== null && typeof stored === "object") {
      for (const [label, key] of Object.entries(stored as Record<string, unknown>)) {
        if (key === null || typeof key === "string") kept[label] = key;
      }
    }
    return { ...kept, ...chosen };
  }

  /** Opens the save dialog's exploration part (or none), captured from the panel now. */
  function startDraft(asked: boolean) {
    const source = explorationSource.current;
    setExplorationDraft(asked && source !== null ? draftOf(source, chosenKeys()) : null);
  }

  /**
   * The model with the exploration on screen (board Graph084, frame 11) when it is saved as one:
   * asked for ("Erkundung speichern"), or the open analysis already is one.
   */
  function withExploration(model: AnalysisModel, asked: boolean): AnalysisModel {
    const source = explorationSource.current;
    if (source === null || (!asked && saved?.analysis.model.exploration === undefined)) {
      return model;
    }
    const exploration = draftOf(source, chosenKeys()).captured;
    return { ...model, exploration: exploration as unknown as Record<string, unknown> };
  }

  function saveCurrent(version?: number, asExploration = false) {
    if (datasource === undefined || query === null || saving.current) {
      return;
    }
    if (saved === null) {
      if (mayCreate) {
        persist.reset();
        startDraft(asExploration);
        setSaveDialog("save");
      }
      return;
    }
    if (!mayWrite) {
      openSaveAs(() => startDraft(asExploration || saved.analysis.model.exploration !== undefined));
      return;
    }
    // A plain analysis saved as an exploration (frame 11): the dialog asks how its nodes are
    // found again, and it is kept as an exploration of its own next to the analysis.
    if (asExploration && saved.analysis.model.exploration === undefined) {
      openSaveAs(() => startDraft(true));
      return;
    }
    const model = withExploration(
      currentModel(
        saved.analysis.model,
        saved.analysis.model.timeRange !== null,
        datasource,
        query,
      ),
      asExploration,
    );
    saving.current = true;
    persist.mutate(
      () =>
        saveAnalysis(orgId, saved.analysis.id, {
          model,
          version: version ?? saved.analysis.version,
        }),
      {
        onSuccess: (analysis) => {
          if (model.exploration !== undefined) setSavedHere(analysis.id);
          adopt(analysis, editedPart(model));
          showToast({ message: t("analyses.explore.savedToast", { title: analysis.title }) });
        },
        onError: (error) => {
          const current = analysisFromConflict(error);
          if (current !== null) {
            void showConflict(current, false);
          } else {
            showErrorToast(errorMessage(t, error));
          }
        },
      },
    );
  }

  function submitDialog(mode: SaveMode, values: SaveValues) {
    if (datasource === undefined || query === null || saving.current) {
      return;
    }
    if (mode === "save" || mode === "saveAs") {
      const plain = withInputs(
        {
          ...currentModel(saved?.analysis.model, values.keepRange, datasource, query),
          title: values.title,
          description: values.description === "" ? undefined : values.description,
        },
        values.parameters,
      );
      // The exploration as the dialog showed it, with the keys chosen there.
      const model: AnalysisModel =
        explorationDraft === null
          ? plain
          : {
              ...plain,
              exploration: explorationDraft.captured as unknown as Record<string, unknown>,
            };
      // "Speichern als…" of an exploration with its notes (frame 17): copied once it exists.
      const notesFrom =
        mode === "saveAs" && values.withNotes === true && model.exploration !== undefined
          ? (saved?.analysis.id ?? null)
          : null;
      // The labels and choices of a pattern's inputs belong to the pattern in the editor too.
      if (values.parameters !== undefined && patternOf(query) !== undefined) {
        setQueries((all) => ({ ...all, [datasource.id]: model.targets[0]?.query }));
      }
      saving.current = true;
      persist.mutate(() => createAnalysis(orgId, { model, folderId: values.folderId }), {
        onSuccess: (analysis) => {
          setSaveDialog(null);
          if (model.exploration !== undefined) setSavedHere(analysis.id);
          if (notesFrom !== null) {
            copyNotes(orgId, analysis.id, notesFrom).catch((error: unknown) =>
              showErrorToast(errorMessage(t, error)),
            );
          }
          adopt(analysis, editedPart(model));
          showToast({
            message: t("analyses.explore.savedIn", {
              place: placeLabel(t, allFolders, analysis.folderId),
            }),
            action: {
              label: t("analyses.explore.showInList"),
              run: () =>
                void navigate({
                  to: "/explore/saved",
                  search: analysis.folderId === null ? {} : { folder: analysis.folderId },
                }),
            },
          });
        },
        // Refused although it was offered: the rights on a source may have changed meanwhile.
        onError: () =>
          void client.invalidateQueries({ queryKey: datasourcesQuery(orgId).queryKey }),
      });
      return;
    }
    if (saved === null) {
      return;
    }
    const base = saved.analysis.model;
    const model =
      mode === "rename"
        ? {
            ...base,
            title: values.title,
            description: values.description === "" ? undefined : values.description,
          }
        : base;
    const send = (version: number) => {
      saving.current = true;
      persist.mutate(
        () =>
          saveAnalysis(orgId, saved.analysis.id, {
            model,
            version,
            ...(mode === "move" ? { folderId: values.folderId } : {}),
          }),
        {
          onSuccess: (analysis) => {
            setSaveDialog(null);
            adopt(analysis, saved.baseline);
            showToast({
              message:
                mode === "move"
                  ? t("analyses.list.moved", {
                      title: analysis.title,
                      place: placeLabel(t, allFolders, analysis.folderId),
                    })
                  : t("analyses.explore.savedToast", { title: analysis.title }),
            });
          },
          // Saved elsewhere meanwhile: the same choice as for a save, then this change again.
          onError: (error) => {
            const current = analysisFromConflict(error);
            if (current !== null) {
              setSaveDialog(null);
              void showConflict(current, false, send);
            }
          },
        },
      );
    };
    send(saved.analysis.version);
  }

  /** What the save dialog shows of the exploration on screen (frames 11 and 13). */
  function explorationSaving(draft: ExplorationDraft): SaveExploration {
    return {
      keys: draft.keys,
      suggestions: draft.suggestions,
      counts: draftCounts(draft),
      onKeys: (keys) => {
        setExplorationKeys(keys);
        const source = explorationSource.current;
        if (source !== null) setExplorationDraft(draftOf(source, chosenKeys(keys)));
      },
      notes: saved === null ? 0 : (explorationCounts(saved.analysis)?.notes ?? 0),
    };
  }

  const groups = placeGroups(t, allFolders, permissions.has("analyses:write"));
  const firstPlace = groups[0]?.places[0]?.id ?? null;

  function chooseSource(next: string) {
    setChosen(next);
    setFilterError(null);
    // The schema shown was the other source's.
    setPhoneCard((current) => (current === "schema" ? null : current));
    writePreference(LAST_DATASOURCE_KEY, next);
  }
  function chooseRange(next: TextRange) {
    setRange(next);
    if (submitted !== null) {
      run(next);
    }
  }
  function toggleHelp() {
    setHelpFocus(undefined);
    if (phone) {
      switchPhoneCard("help");
    } else {
      setHelpOpen((open) => !open);
    }
  }
  function toggleLive() {
    if (!liveOn) {
      liveClient(orgId).restart();
    }
    setLiveOn(!liveOn);
  }
  const saveActions = {
    save: () => saveCurrent(),
    saveAs: () => openSaveAs(),
    rename: () => {
      persist.reset();
      setSaveDialog("rename");
    },
    move: () => {
      persist.reset();
      setSaveDialog("move");
    },
    versions: () => {
      if (saved !== null) {
        void navigate({
          to: "/explore/saved/$analysisId/versions",
          params: { analysisId: saved.analysis.id },
        });
      }
    },
    discard: () => {
      if (saved !== null) {
        setConfirmLoad(saved.analysis);
      }
    },
  };
  const runDisabled = !hasQuery(query, datasource.kind) || queryBlocked;
  const applyDraft = (draft: unknown) =>
    setQueries((current) => ({
      ...current,
      [datasource.id]:
        // A search draft is a Lucene query: the index and fields of the query stay.
        familyOf(datasource.kind) === "search" && typeof query === "object"
          ? {
              ...Object.fromEntries(Object.entries(query ?? {}).filter(([k]) => k !== "dsl")),
              ...(draft as object),
            }
          : draft,
    }));
  const aiTools = {
    orgId,
    source: { id: datasource.id, kind: datasource.kind, name: datasource.name },
    query,
    hasQuery: hasQuery(query, datasource.kind),
    onApply: applyDraft,
  };
  const queryEditor = (
    <UnparsedText
      source={datasource.id}
      restored={textsBack?.source === datasource.id ? textsBack.texts : undefined}
      onText={onUnparsed}
    >
      <QueryEditor
        key={`${datasource.id}:${loads}`}
        orgId={orgId}
        datasource={datasource}
        query={query}
        onChange={(next) => {
          setQueries((current) => ({ ...current, [datasource.id]: next }));
          const drawn = patternOf(next)?.parameters;
          if (drawn !== undefined) {
            setDeclared((current) => ({ ...current, [datasource.id]: drawn }));
          }
        }}
        samples={samples[datasource.id] ?? {}}
        onSamples={(next) => setSamples((current) => ({ ...current, [datasource.id]: next }))}
        onSaveTemplate={
          mayCreate
            ? () => {
                persist.reset();
                setSaveDialog(saved === null ? "save" : "saveAs");
              }
            : undefined
        }
        onRun={() => run()}
        onPendingText={(pending) =>
          setPendingText((current) =>
            current[datasource.id] === pending ? current : { ...current, [datasource.id]: pending },
          )
        }
        previewRun={() => {
          // Previews run over the range Explore shows, resolved when asked; Explore has no variables.
          const resolved = resolveRange(range, Date.now());
          const now = Date.now();
          return {
            range: resolved.ok ? resolved.range : { from: now - 3_600_000, to: now },
            variables: {},
          };
        }}
      />
    </UnparsedText>
  );
  function showSchema(open: boolean) {
    setSchemaOpen(open);
    writePreference(schemaKey, open ? "open" : "closed");
  }
  const helpShown = helpOpen && guide.guide !== undefined;
  // A graph source shows its schema per label in the Schema tab and the builder instead of the
  // flat list (board Graph083, notes).
  const flatSchema = familyOf(datasource.kind) !== "cypher" && familyOf(datasource.kind) !== "gsql";
  const schemaListed = flatSchema && listsSchema(guide);
  const schemaShown = schemaListed && schemaOpen;
  const stepsShown = stepsOpen ?? steps.length > 0;
  const railOpen = helpShown || historyOpen || schemaShown || stepsShown;
  /** Closes a card: beside the result as `close` says, on a phone back to the result. */
  const hideCard = (name: SideCardName, close: () => void) =>
    closeCard(cardId(name), () => (phone ? setPhoneCard(null) : close()));
  const cheatSheet = () => (
    <ExploreCheatSheet
      id={cardId("help")}
      state={guide}
      focus={helpFocus}
      onInsert={(value) => applyGuideQuery(value, "insert")}
      onClose={() => hideCard("help", () => setHelpOpen(false))}
    />
  );
  const historyPanel = () => (
    <HistoryPanel
      id={cardId("history")}
      orgId={orgId}
      sources={list}
      onClose={() => hideCard("history", () => setHistoryOpen(false))}
      onLoad={(entry) => {
        loadEntry(entry);
        setPhoneCard(null);
      }}
      onRun={(entry) => {
        const target = loadEntry(entry);
        run(range, entry.query, target, true);
      }}
    />
  );
  const stepsProps = {
    compact: true,
    steps,
    refIds: [REF_ID],
    inputs: namedInputs(outcomes),
    run: stepsRun,
    kindOf: () =>
      submitted === null
        ? undefined
        : list.find((source) => source.id === submitted.datasourceId)?.kind,
  };
  // Made from the query that ran, so there is none for another source chosen since.
  const stepsQuery =
    submitted !== null && submitted.datasourceId !== datasource.id ? null : (
      <StepsQuery
        kind={datasource.kind}
        steps={steps}
        query={submitted?.query ?? query}
        onTakeOver={(value, stepId) => {
          const kept = steps;
          setSteps((all) => all.filter((step) => step.id !== stepId));
          applyGuideQuery(value, "run", false, () => setSteps(kept));
        }}
      />
    );
  const start = (
    <ExploreStart
      state={guide}
      source={datasource}
      kindName={kindName}
      onUse={(value, options) => applyGuideQuery(value, "run", options.steps)}
      onCheatSheet={() => openCheatSheet()}
    />
  );
  // The size stands once: a network counts its nodes and edges in its own panel.
  const countedInPanel = view === "result" && type === "network";
  const barSize =
    sizeLabel === null
      ? null
      : countOnly || tookMs === undefined
        ? countedInPanel
          ? null
          : sizeLabel
        : countedInPanel
          ? t("explore.size.time", { ms: tookMs })
          : t("explore.size.timed", { size: sizeLabel, ms: tookMs });
  /** The card in the result's place on a phone, while there is something in it. */
  const shownCard =
    !phone ||
    (phoneCard === "schema" && !schemaListed) ||
    (phoneCard === "help" && guide.guide === undefined)
      ? null
      : // A step is being added since the window was wider: its dialog belongs to the card.
        (phoneCard ?? (addingStep ? "steps" : null));
  // A kept result says that it is on its way to a new one, in the place of the live state.
  const barLive =
    lasting && outdated
      ? t("explore.refreshing")
      : liveText === null
        ? null
        : `${liveText.label}: ${liveText.detail}`;
  /** Each panel is named by its tab, or by itself while the tabs are a select. */
  const panelName = (name: ResultTab) =>
    phone || resultLevel >= TABS_SELECT_FROM
      ? { "aria-label": viewName(name) }
      : { "aria-labelledby": `${tabsId}-${name}-tab` };
  const cannotGoOn =
    submitted === null
      ? t("explore.result.notRun")
      : blocked
        ? t("documents.projection.blockedExplore")
        : result.data === undefined
          ? t("explore.notRun.title")
          : undefined;
  const mayExport = permissions.has("data:export");
  const mayAdd = permissions.has("dashboards:write");
  const look =
    submitted === null
      ? undefined
      : {
          value: type,
          options: choices.map(({ panel: choice }) => ({
            value: choice.type,
            label: t(choice.name),
          })),
          onChange: setPanelType,
        };
  function showSteps(open: boolean) {
    setStepsOpen(open);
    setAddingStep(false);
  }
  function addStep() {
    // Both: turning a phone on its side keeps the card, beside the result then.
    setStepsOpen(true);
    if (phone) {
      setPhoneCard("steps");
    }
    // Documents need a projection first, and a full list says so in the card: there is no
    // dialog then, so none is waited for.
    setAddingStep(offersSteps(steps, stepsProps.inputs, stepsProps.run));
  }
  // The schema of the source stands apart from the schema of the documents in the result.
  const schemaName = tabNames.includes("schema")
    ? t("explore.schema.ofSource")
    : t("explore.schema.title");
  const phoneViews: { key: PhoneView; label: string }[] = [
    ...(submitted === null
      ? [
          {
            key: "start" as const,
            label: t(blank ? "explore.guide.start" : "explore.notRun.title"),
          },
        ]
      : tabNames.map((name) => ({
          key: name,
          label:
            name === view && sizeLabel !== null && !countedInPanel
              ? `${viewName(name)} · ${sizeLabel}`
              : viewName(name),
        }))),
    ...(schemaListed ? [{ key: "card-schema" as const, label: schemaName }] : []),
    {
      key: "card-steps",
      label:
        steps.length === 0
          ? t("analysis.steps.title")
          : `${t("analysis.steps.title")} ${steps.length}`,
    },
    ...(shownCard === "history"
      ? [{ key: "card-history" as const, label: t("explore.history.button") }]
      : []),
    ...(shownCard === "help"
      ? [{ key: "card-help" as const, label: t("explore.guide.cheatSheet") }]
      : []),
  ];
  const phoneBar = (
    <PhoneResultBar<PhoneView>
      views={{
        idBase: tabsId,
        tabs: phoneViews,
        value: shownCard !== null ? `card-${shownCard}` : submitted === null ? "start" : view,
        onChange: (key) => {
          const card = SIDE_CARDS.find((name) => key === `card-${name}`);
          setPhoneCard(card ?? null);
          const chosen = tabNames.find((name) => name === key);
          if (chosen !== undefined && submitted !== null) {
            chooseView(chosen);
          }
        },
      }}
      look={shownCard === null ? look : undefined}
      entries={[
        { key: "addStep", label: t("analysis.steps.add"), icon: "plus", onSelect: addStep },
        ...(mayExport
          ? [
              {
                key: "export",
                label: t("analysis.export.button"),
                icon: "download" as const,
                reason: cannotGoOn,
                onSelect: () => setExporting(true),
              },
            ]
          : []),
        ...(submitted === null || summary.tool === undefined
          ? []
          : [
              {
                ...summary.tool.entry,
                // The summary stands above the result: a card there would hide it.
                onSelect: () => {
                  setPhoneCard(null);
                  summary.tool?.entry.onSelect();
                },
              },
            ]),
        ...(mayAdd
          ? [
              {
                key: "add",
                label: t("explore.addToDashboard"),
                icon: "dashboards" as const,
                reason: cannotGoOn,
                onSelect: () => setAdding(true),
              },
            ]
          : []),
      ]}
    />
  );
  // At the foot the time stands with its count, also where the count is shown elsewhere (the
  // select on a phone, a network's own panel): alone it reads as a stray mark.
  const footSize =
    sizeLabel === null || countOnly || tookMs === undefined
      ? sizeLabel
      : t("explore.size.timed", { size: sizeLabel, ms: tookMs });
  const schemaCard = (
    <SchemaList
      state={guide}
      onUse={(value) => applyGuideQuery(value, "run")}
      searchRef={schemaSearch}
      id={cardId("schema")}
      onClose={() => hideCard("schema", () => showSchema(false))}
    />
  );
  const stepsCard = (
    <SideCard
      id={cardId("steps")}
      title={t("analysis.steps.title")}
      count={steps.length}
      help={
        <Toggletip label={t("explore.steps.help")} icon="help" align="end">
          {t("analysis.steps.lead")}
        </Toggletip>
      }
      closeLabel={t("explore.steps.close")}
      onClose={() => hideCard("steps", () => showSteps(false))}
    >
      <StepsEditor
        {...stepsProps}
        bare
        adding={addingStep}
        onAdding={setAddingStep}
        onChange={(next) => {
          // It stays when its last step goes: the focus is in it.
          setStepsOpen(true);
          setSteps(next);
        }}
      />
      {stepsQuery}
    </SideCard>
  );
  const cardOnPhone =
    shownCard === null ? null : (
      <PhoneCard
        name={shownCard}
        // A start without a query goes on with the first step.
        startAt={
          shownCard === "steps" && startedNoCode ? ".steps__add-button, button.select" : undefined
        }
        // Back closes the list of steps to add before the card it belongs to.
        onClose={() => (addingStep ? setAddingStep(false) : setPhoneCard(null))}
      >
        {shownCard === "help" ? cheatSheet() : null}
        {shownCard === "history" ? historyPanel() : null}
        {shownCard === "schema" ? schemaCard : null}
        {shownCard === "steps" ? stepsCard : null}
      </PhoneCard>
    );
  const wideBar = (
    <ResultBar<ResultTab>
      views={
        submitted === null
          ? undefined
          : {
              idBase: tabsId,
              tabs: tabNames.map((name) => ({ key: name, label: viewName(name) })),
              value: view,
              onChange: chooseView,
              panelIdOf: (name) => `${tabsId}-${name}`,
            }
      }
      size={submitted === null ? null : barSize}
      live={barLive}
      look={look}
      steps={{
        count: steps.length,
        open: stepsShown,
        controls: stepsShown ? cardId("steps") : undefined,
        onToggle: () => showSteps(!stepsShown),
        onAdd: addStep,
        ref: stepsButton,
      }}
      onExport={mayExport ? () => setExporting(true) : undefined}
      summary={submitted === null ? undefined : summary.tool}
      onAdd={mayAdd ? () => setAdding(true) : undefined}
      blocked={cannotGoOn}
      onLevelChange={setResultLevel}
    />
  );
  const resultBar = phone ? phoneBar : wideBar;
  // Until the asked for analysis is in the editor, the page has no name of its own.
  const analysisPending =
    saved?.analysis.id !== analysisId &&
    refused !== analysisId &&
    (requested.isFetching || found !== undefined);

  return (
    <div className="explore">
      <ExplorePlace
        analysis={saved?.analysis ?? (analysisPending ? undefined : null)}
        folders={allFolders}
        dirty={dirty}
        meId={meId}
      />
      <SaveShortcuts
        onSave={() => saveCurrent()}
        onSaveAs={() => {
          if (!mayCreate) {
            return;
          }
          if (saved === null) {
            persist.reset();
            startDraft(false);
            setSaveDialog("save");
          } else {
            openSaveAs(() => startDraft(saved.analysis.model.exploration !== undefined));
          }
        }}
        onOpen={permissions.has("analyses:read") ? () => setOpening(true) : undefined}
      />
      <LeaveGuard
        dirty={dirty || changedDetached || (saved !== null && halfWritten)}
        loose={loose}
        holds={holdsWork}
        text={
          saved !== null
            ? t("analyses.leave.text", { title: saved.analysis.title })
            : detached !== null && changedDetached
              ? t("analyses.leave.text", { title: detached.analysis.title })
              : t("analyses.leave.textUnnamed")
        }
        keep={keepWork}
      />
      <SpokenSize
        run={submitted?.run}
        text={
          result.isFetching || sizeLabel === null || tookMs === undefined
            ? null
            : t("explore.size.spoken", { size: sizeLabel, ms: tookMs })
        }
      />
      <SpokenLive text={barLive} />
      {loadError === null ? null : <FormAlert>{loadError}</FormAlert>}
      {fromLink ? <Notice role="status">{t("explore.share.review")}</Notice> : null}
      {requested.isError && (requested.data === undefined || gone) ? (
        <FormAlert>{errorMessage(t, requested.error)}</FormAlert>
      ) : null}
      {newer !== null && conflict === null && saved !== null ? (
        <ConflictNotice
          newer={{ analysis: newer, authorName: newerAuthor.data ?? null }}
          workingVersion={saved.analysis.version}
          onCompare={() =>
            setConflict({
              newer: { analysis: newer, authorName: newerAuthor.data ?? null },
              compareOnly: true,
            })
          }
          onLoad={() => (dirty ? setConfirmLoad(newer) : load(newer))}
        />
      ) : null}
      <WorkBar
        sources={list}
        source={datasource}
        onSource={chooseSource}
        saved={saved?.analysis ?? null}
        meId={meId}
        onOpen={permissions.has("analyses:read") ? () => setOpening(true) : undefined}
        history={{
          on: phone ? shownCard === "history" : historyOpen,
          toggle: () => (phone ? switchPhoneCard("history") : setHistoryOpen((open) => !open)),
          controls: historyOpen ? cardId("history") : undefined,
        }}
        onCopyLink={shareCurrent}
        help={
          guide.guide === undefined
            ? undefined
            : {
                on: phone ? shownCard === "help" : helpOpen,
                toggle: toggleHelp,
                controls: helpShown ? cardId("help") : undefined,
              }
        }
        schema={
          schemaListed
            ? {
                on: schemaOpen,
                toggle: () => showSchema(!schemaOpen),
                controls: schemaShown ? cardId("schema") : undefined,
              }
            : undefined
        }
        range={range}
        onRange={chooseRange}
        live={{ on: liveOn, toggle: toggleLive }}
        save={
          mayCreate || mayWrite
            ? {
                dirty,
                mayWrite,
                busy: persist.isPending,
                copyBlocked,
                actions: saveActions,
              }
            : undefined
        }
        running={lasting}
        runDisabled={runDisabled}
        onRun={(withMouse) => {
          if (withMouse) {
            setRanWithMouse(true);
          }
          run();
        }}
      />
      <div className={railOpen ? "explore__body" : "explore__body explore__body--whole"}>
        <div className="explore__main">
          {saved?.analysis.model.description === undefined ? null : (
            <p className="explore-saved__description">{saved.analysis.model.description}</p>
          )}
          {saved !== null ? (
            <OtherQueries
              first={REF_ID}
              source={datasource}
              others={saved.analysis.model.targets.slice(1)}
              sources={list}
            />
          ) : null}
          {rangeError === null ? null : <FormAlert>{rangeError}</FormAlert>}
          {filterError === null ? null : <FormAlert>{filterError}</FormAlert>}
          <ExploreAiFrame
            key={datasource.id}
            {...aiTools}
            // On a phone the time range belongs to the query, not to the row above it (D8).
            footStart={phone ? <TimeRangePicker value={range} onChange={chooseRange} /> : undefined}
          >
            {queryEditor}
          </ExploreAiFrame>
          {takesDocuments ? (
            <ProjectionEditor
              projection={projection}
              fields={[...new Set(resultFields)]}
              onChange={(next) =>
                // The projection joins the one list of steps, before the analysis steps.
                setSteps((all) => asSteps(withProjection(all, REF_ID, next)))
              }
            />
          ) : null}
          {blank && startSettled && submitted !== null ? start : null}
          <TipJump tip={firstResultTip} target={`${tabsId}-tip`} />
          <TipJump tip={runShortcutTip} target={`${tabsId}-tip`} keyboardOnly />
          <TipJump tip={stepsTip} target={`${tabsId}-tip`} />
          {submitted === null ? (
            // The row stands there before the first run too, over what says how to begin.
            blank && !startSettled ? null : (
              <section
                id={`${tabsId}-view`}
                className="explore__result"
                aria-label={t("explore.result")}
              >
                {resultBar}
                {cardOnPhone ??
                  (blank ? (
                    start
                  ) : (
                    <EmptyState icon="explore" title={t("explore.notRun.title")}>
                      <span className="keyboard-only">
                        <KeysInText
                          text={t("explore.notRun.text", { keys: KEYS_SLOT })}
                          id="explore.run"
                        />
                      </span>
                      <span className="touch-only">{t("explore.notRun.textTouch")}</span>
                    </EmptyState>
                  ))}
              </section>
            )
          ) : (
            <section
              id={`${tabsId}-view`}
              className="explore__result"
              aria-label={t("explore.result")}
              aria-busy={result.isFetching}
              data-card={shownCard ?? undefined}
            >
              {resultBar}
              {cardOnPhone}
              {blocked ? (
                <FieldError announce={false}>{t("documents.projection.blockedExplore")}</FieldError>
              ) : null}
              {summary.tool?.dialog}
              {summary.card}
              {/*
                The tab panels in a box of their own: the bar, the summary, "load more" and the
                hints above and below take their natural height, the box the rest (explore.css).
              */}
              <div className="explore__panels">
                {/* Every tab's panel exists, so every aria-controls points at an element. */}
                {tabNames
                  .filter((name) => name !== "inspect")
                  .map((name) => (
                    <div
                      key={name}
                      className="explore__panel"
                      role="tabpanel"
                      id={`${tabsId}-${name}`}
                      {...panelName(name)}
                      hidden={view !== name}
                    >
                      {view !== name ? null : name === "graphSchema" ? (
                        <LazyPiece
                          source={GRAPH_SCHEMA}
                          props={{
                            orgId,
                            datasource: { id: submitted.datasourceId, kind: submittedKind ?? "" },
                            onUseLabel:
                              submitted.datasourceId === datasource.id
                                ? (label: string) => {
                                    // The label opens in the builder as a new node.
                                    const current = patternOf(query) ?? { nodes: [] };
                                    setQueries((all) => ({
                                      ...all,
                                      [datasource.id]: {
                                        pattern: addNode(current, [label]).pattern,
                                      },
                                    }));
                                    setLoads((n) => n + 1);
                                  }
                                : undefined,
                          }}
                          pending={<p className="loading">{t("common.loading")}</p>}
                        />
                      ) : name === "plan" ? (
                        <LazyPiece
                          source={PLAN}
                          props={{
                            orgId,
                            datasource: { id: submitted.datasourceId, kind: submittedKind ?? "" },
                            query:
                              submitted.datasourceId === datasource.id ? query : submitted.query,
                            variables:
                              submitted.datasourceId === datasource.id
                                ? runVariables(
                                    query,
                                    samples[datasource.id] ?? {},
                                    declared[datasource.id] ?? [],
                                  )
                                : submitted.variables,
                            onInspect: () => setTab("inspect"),
                          }}
                          pending={<p className="loading">{t("common.loading")}</p>}
                        />
                      ) : name === "logs" && logDocuments !== undefined ? (
                        <LogsView
                          key={submitted.datasourceId}
                          kind={submittedKind ?? ""}
                          datasourceId={submitted.datasourceId}
                          documents={logDocuments}
                          range={{ from: submitted.from, to: submitted.to }}
                          volume={logsVolume.answer}
                          query={submitted.datasourceId === datasource.id ? query : submitted.query}
                          timeField={timeFieldOf(submitted.query)}
                          draftPending={pendingText[submitted.datasourceId] === true}
                          onQuery={
                            submitted.datasourceId === datasource.id
                              ? (next) => {
                                  // The filter joins the query in the editor, visibly, and runs.
                                  setFilterError(null);
                                  setQueries((all) => ({ ...all, [datasource.id]: next }));
                                  run(range, next);
                                }
                              : undefined
                          }
                          onOrder={
                            submittedKind === "loki" && submitted.datasourceId === datasource.id
                              ? (order) => {
                                  // More lines than loaded: Loki answers the oldest going forward.
                                  // Built from the query that was run, never from an unrun draft.
                                  const { direction: _old, ...rest } = parseLokiQuery(
                                    submitted.query,
                                  );
                                  const next =
                                    order === "oldest"
                                      ? { ...rest, direction: "forward" as const }
                                      : rest;
                                  setQueries((all) => ({ ...all, [datasource.id]: next }));
                                  setRange(submitted.range);
                                  run(submitted.range, next);
                                }
                              : undefined
                          }
                          sourceOrder={
                            submittedKind === "loki" &&
                            parseLokiQuery(submitted.query).direction === "forward"
                              ? "oldest"
                              : "newest"
                          }
                          onRange={(from, to) => {
                            const next = {
                              from: new Date(from).toISOString(),
                              to: new Date(to).toISOString(),
                            };
                            setRange(next);
                            run(next);
                          }}
                        />
                      ) : tableWaits ? (
                        <div className="explore__project">
                          <p>{t("explore.table.lead")}</p>
                          <Button
                            disabled={topFields.length === 0}
                            onClick={() =>
                              setSteps((all) =>
                                asSteps(
                                  withProjection(all, REF_ID, {
                                    columns: topFields.map((path) => ({ path })),
                                  }),
                                ),
                              )
                            }
                          >
                            {t("explore.table.project")}
                          </Button>
                        </div>
                      ) : (
                        <PanelHostContext
                          value={{
                            orgId,
                            userId: meId,
                            exportsHeld: permissions.has("data:export"),
                            ...(countOnly ? { countBeside: { ms: tookMs } } : {}),
                            ...(traceHost === undefined
                              ? {}
                              : { traces: { ...traceHost, splitDetail: true } }),
                            ...(EXPLORABLE.has(datasource.kind)
                              ? {
                                  exploration: {
                                    orgId,
                                    analysisId:
                                      saved?.analysis.model.exploration === undefined
                                        ? null
                                        : saved.analysis.id,
                                    title:
                                      saved?.analysis.model.exploration === undefined
                                        ? null
                                        : saved.analysis.title,
                                    stored: saved?.analysis.model.exploration,
                                    mayWrite,
                                    mayShare: permissions.has("dashboards:share"),
                                    fresh: savedHere,
                                    register: registerExploration,
                                    ...(mayCreate || mayWrite
                                      ? {
                                          save: () => saveCurrent(undefined, true),
                                          saveAs: () => openSaveAs(() => startDraft(true)),
                                          copyBlocked,
                                        }
                                      : {}),
                                  },
                                }
                              : {}),
                            keepViewOptions: (patch) =>
                              setViewLook((current) => ({
                                type,
                                analysis: saved?.analysis.id ?? null,
                                options: {
                                  ...(current !== null &&
                                  current.type === type &&
                                  current.analysis === (saved?.analysis.id ?? null)
                                    ? current.options
                                    : {}),
                                  ...patch,
                                },
                              })),
                          }}
                        >
                          <PanelBody
                            panel={viewPanel}
                            title={t("explore.result")}
                            range={
                              moving && live.at !== undefined && live.at > submitted.to
                                ? { from: live.at - length, to: live.at }
                                : {
                                    from: (drawnRun ?? submitted).from,
                                    to: (drawnRun ?? submitted).to,
                                  }
                            }
                            pending={result.isPending}
                            reading={
                              submittedKind !== undefined && GRAPH_STREAM_KINDS.has(submittedKind)
                                ? exploreReadingKey(orgId)
                                : undefined
                            }
                            error={result.error}
                            onRetry={() => void result.refetch()}
                            fetching={result.isFetching}
                            outcomes={outcomes}
                            revision={`${(drawnRun ?? submitted).run}:${current.pages.length}:${result.dataUpdatedAt}`}
                            onFilter={
                              isMongoQuery(submitted.query) &&
                              submitted.datasourceId === datasource.id
                                ? (_refId, path, value) => {
                                    // The filter joins the query in the editor (the one that gave this
                                    // result, or the draft typed since) as a visible $match stage, and runs.
                                    // Text that does not parse, in the query or still in a field, is never
                                    // replaced: the filter waits for it.
                                    if (pendingText[datasource.id] === true) {
                                      setFilterError(t("documents.filter.refused.draft"));
                                      return;
                                    }
                                    const added = addMatch(parseMongoQuery(query), path, value);
                                    if ("refused" in added) {
                                      setFilterError(
                                        t(`documents.filter.refused.${added.refused}`),
                                      );
                                      return;
                                    }
                                    setFilterError(null);
                                    setQueries((current) => ({
                                      ...current,
                                      [datasource.id]: added.query,
                                    }));
                                    run(range, added.query);
                                  }
                                : undefined
                            }
                            distribution={{
                              // Over the whole result of the run shown, in the database; each run
                              // asks again, loading more pages does not.
                              identity: JSON.stringify([
                                submitted.datasourceId,
                                submitted.query,
                                submitted.range,
                              ]),
                              manual: submitted.run,
                              run: (_refId, ask, signal) => {
                                const timeRange = { from: submitted.from, to: submitted.to };
                                return fetchDistribution(
                                  orgId,
                                  {
                                    datasourceId: submitted.datasourceId,
                                    query: submitted.query,
                                    timeRange,
                                    intervalMs: intervalFor(timeRange),
                                    variables: submitted.variables,
                                    ...ask,
                                  },
                                  signal,
                                );
                              },
                            }}
                            stepsRun={viewPanel === panel ? stepsRun : undefined}
                            kindOf={(id) => list.find((source) => source.id === id)?.kind}
                          />
                        </PanelHostContext>
                      )}
                    </div>
                  ))}
                <div
                  className="explore__panel"
                  role="tabpanel"
                  id={`${tabsId}-inspect`}
                  {...panelName("inspect")}
                  hidden={view !== "inspect"}
                >
                  {view === "inspect" ? (
                    <Inspect
                      outcomes={
                        logsVolume.outcome === undefined
                          ? outcomes
                          : [...outcomes, logsVolume.outcome]
                      }
                    />
                  ) : null}
                </div>
              </div>
              {phone || resultLevel >= FOOT_FROM ? (
                <ResultFoot size={footSize} live={barLive} />
              ) : null}
              {nextCursor === undefined ? null : (
                <div className="explore__more">
                  <Button disabled={current.loading} onClick={() => void loadMore(nextCursor)}>
                    {current.loading ? t("common.loading") : t("documents.more.load")}
                  </Button>
                </div>
              )}
              {current.error === null ? null : <FormAlert>{current.error}</FormAlert>}
              {hint === null ? null : (
                <ErrorHelp
                  hint={hint}
                  onCheatSheet={(topic) => openCheatSheet(topic)}
                  // A graph source has no flat schema list: its schema is the Schema tab.
                  onSchema={() => {
                    if (graphTabs) {
                      setTab("graphSchema");
                      return;
                    }
                    // The card first: only then there is a field to go to.
                    if (phone) {
                      if (schemaListed) {
                        flushSync(() => setPhoneCard("schema"));
                      }
                    } else if (!schemaOpen) {
                      flushSync(() => showSchema(true));
                    }
                    schemaSearch.current?.focus();
                  }}
                />
              )}
            </section>
          )}
          {/* Below the result they come with: above it they would push it down as it is read. */}
          <Tip tip={firstResultTip} id={`${tabsId}-tip`} after={`${tabsId}-view`}>
            <KeysInText
              text={t(guide.guide?.tip ?? "help.source.plugin.tip", { keys: KEYS_SLOT })}
              id="explore.helpPanel"
            />
          </Tip>
          <Tip tip={runShortcutTip} id={`${tabsId}-tip`} after={`${tabsId}-view`} keyboardOnly>
            <KeysInText text={t("explore.tip.runShortcut", { keys: KEYS_SLOT })} id="explore.run" />
          </Tip>
          <Tip tip={stepsTip} id={`${tabsId}-tip`} after={`${tabsId}-view`}>
            {t("explore.tip.stepsAtResult")}
          </Tip>
        </div>
        {/* The steps and what to do with the result, beside it as on the blueprint. */}
        {railOpen && !phone ? (
          <div className="explore__rail">
            {helpShown ? cheatSheet() : null}
            {historyOpen ? historyPanel() : null}
            <Held
              until={!blank || stepsShown || (startSettled && !guide.schemaWaiting)}
              className="explore__rail-parts"
            >
              {schemaShown ? schemaCard : null}
              {stepsShown ? stepsCard : null}
            </Held>
          </div>
        ) : null}
      </div>
      {exporting && submitted !== null ? (
        <ExportDialog
          results={exportResults(stepsRun)}
          run={(choice, signal) => {
            const timeRange = { from: submitted.from, to: submitted.to };
            return exportQuery(
              orgId,
              {
                queries: [
                  { refId: REF_ID, datasourceId: submitted.datasourceId, query: submitted.query },
                ],
                timeRange,
                maxDataPoints: MAX_DATA_POINTS,
                intervalMs: intervalFor(timeRange),
                variables: submitted.variables,
                // As stored: without the columns that still wait for a path.
                steps: storableTransformations(steps),
                format: choice.format,
                language: choice.language,
                ...(choice.frame === undefined ? {} : { frame: choice.frame }),
                title: submittedSource?.name ?? datasource.name,
              },
              signal,
            );
          }}
          onClose={() => setExporting(false)}
        />
      ) : null}
      {adding && submitted !== null ? (
        <AddToDashboardDialog
          orgId={orgId}
          panel={
            // A saved analysis without changes goes in linked, so the panel follows its saves.
            saved !== null && !dirty
              ? {
                  ...panel,
                  title: saved.analysis.title,
                  transformations: [],
                  targets: [],
                  analysisId: saved.analysis.id,
                }
              : {
                  ...panel,
                  title: saved?.analysis.title ?? submittedSource?.name ?? datasource.name,
                  transformations: storableTransformations(steps),
                }
          }
          range={submitted.range}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {opening ? (
        <OpenDialog
          orgId={orgId}
          onOpen={(analysis) => {
            setOpening(false);
            if (analysis.id === saved?.analysis.id) {
              return;
            }
            // The leave guard asks first while the editor holds unsaved changes.
            void navigate({ to: "/explore", search: { analysis: analysis.id } });
          }}
          onClose={() => setOpening(false)}
        />
      ) : null}
      {saveDialog === null ? null : (
        <SaveAnalysisDialog
          mode={saveDialog}
          initial={{
            title:
              saved === null
                ? ""
                : saveDialog === "saveAs"
                  ? t("analyses.list.copyOf", { title: saved.analysis.title })
                  : saved.analysis.title,
            description: saved?.analysis.model.description ?? "",
            folderId: saved === null ? firstPlace : saved.analysis.folderId,
            keepRange: saved !== null && saved.analysis.model.timeRange !== null,
          }}
          folders={allFolders}
          canTop={permissions.has("analyses:write")}
          summary={{
            sourceName: datasource.name,
            sourceKind: datasource.kind,
            queries: saved?.analysis.model.targets.length ?? 1,
            steps: asSteps(storableTransformations(steps)).length,
            visualization: visualizationName(t, type),
          }}
          rangeLabel={rangeLabel(t, dateLocale, range, timeZone)}
          busy={persist.isPending}
          error={
            persist.isError
              ? saveDialog === "saveAs" && copyBlocked !== undefined
                ? copyBlocked
                : errorMessage(t, persist.error)
              : undefined
          }
          query={savingHandoff && saveDialog === "save" ? query : undefined}
          template={
            saveDialog === "save" || saveDialog === "saveAs"
              ? templateOf(query, datasource)
              : undefined
          }
          exploration={
            (saveDialog === "save" || saveDialog === "saveAs") && explorationDraft !== null
              ? explorationSaving(explorationDraft)
              : undefined
          }
          onSubmit={(values) => submitDialog(saveDialog, values)}
          onClose={() => setSaveDialog(null)}
        />
      )}
      {conflict === null || saved === null || mine === null ? null : (
        <ConflictDialog
          base={saved.analysis.model}
          mine={mine}
          newer={conflict.newer}
          openedAt={saved.openedAt}
          compareOnly={conflict.compareOnly}
          busy={persist.isPending}
          onOverwrite={() => {
            const version = conflict.newer.analysis.version;
            if (conflict.retry === undefined) {
              saveCurrent(version);
            } else {
              conflict.retry(version);
            }
          }}
          onLoad={() => {
            const target = conflict.newer.analysis;
            setConflict(null);
            if (dirty) {
              setConfirmLoad(target);
            } else {
              load(target);
            }
          }}
          onSaveCopy={() => {
            setConflict(null);
            openSaveAs();
          }}
          copyBlocked={copyBlocked}
          onClose={() => setConflict(null)}
        />
      )}
      {confirmLoad === null ? null : (
        <ConfirmDialog
          title={
            confirmLoad.version === saved?.analysis.version
              ? t("analyses.discard.title")
              : t("analyses.discard.loadTitle", { version: confirmLoad.version })
          }
          confirmLabel={
            confirmLoad.version === saved?.analysis.version
              ? t("analyses.discard.confirm")
              : t("analyses.discard.loadConfirm", { version: confirmLoad.version })
          }
          onCancel={() => setConfirmLoad(null)}
          onConfirm={() => {
            const target = confirmLoad;
            setConfirmLoad(null);
            load(target);
          }}
        >
          {t("analyses.discard.text")}
        </ConfirmDialog>
      )}
    </div>
  );
}

/**
 * Asks before the editor's content is lost: with unsaved changes to an analysis (`dirty`) on every
 * way out, and with a query or steps nothing else holds (`loose`) before an analysis or a shared
 * state from the address takes their place. A session that ended asks nothing: the work is kept,
 * also what nobody is asked about (`holds`).
 */
function LeaveGuard({
  dirty,
  loose,
  holds,
  text,
  keep,
}: {
  dirty: boolean;
  loose: boolean;
  holds: boolean;
  text: string;
  keep: () => boolean;
}) {
  const { t } = useI18n();
  const leave = useLeaveGuard(
    dirty || loose,
    text,
    {
      title: t("analyses.leave.title"),
      confirm: t("analyses.leave.discard"),
      cancel: t("analyses.leave.stay"),
    },
    () => !dirty,
    replacesEditor,
    keep,
    dirty,
    dirty || loose || holds,
  );
  return leave.dialog;
}

/** Whether a move within Explore puts something else into the editor; plain Explore keeps it. */
function replacesEditor(current: { search: object }, next: { search: object }): boolean {
  const from: ExploreSearch = current.search;
  const to: ExploreSearch = next.search;
  return to.share !== undefined || (to.analysis !== undefined && to.analysis !== from.analysis);
}

/** The cards beside the result. */
const SIDE_CARDS = ["help", "history", "schema", "steps"] as const;
type SideCardName = (typeof SIDE_CARDS)[number];
/** What the select above the result offers on a phone. */
type PhoneView = ResultTab | "start" | `card-${SideCardName}`;

/** Closes a card. A focus inside it goes to the button that opens it, or to "More" with it. */
function closeCard(id: string | undefined, close: () => void) {
  const card = id === undefined ? null : document.getElementById(id);
  const inside = card?.contains(document.activeElement) === true;
  const opener =
    document.querySelector<HTMLElement>(`[aria-controls="${id}"]`) ??
    document.querySelector<HTMLElement>(".toolbar-row__more button, .result-phone button");
  close();
  if (inside) {
    opener?.focus();
  }
}

type ResultTab = "logs" | "documents" | "schema" | "result" | "graphSchema" | "plan" | "inspect";

/** The time field an Elasticsearch or OpenSearch query names, for the logs view. */
function timeFieldOf(query: unknown): string | undefined {
  return typeof query === "object" &&
    query !== null &&
    typeof (query as { timeField?: unknown }).timeField === "string"
    ? (query as { timeField: string }).timeField
    : undefined;
}

/** How big the query's answer is, in words: documents, rows, or nodes and edges. */
/** `more`: further pages exist, so the documents counted are those loaded so far. */
function resultSize(
  t: ReturnType<typeof useI18n>["t"],
  language: string,
  outcomes: readonly TargetOutcome[],
  more: boolean,
) {
  const n = (value: number) => value.toLocaleString(language);
  let documents = 0;
  let rows = 0;
  let nodes = 0;
  let edges = 0;
  let spans = 0;
  const shapes = new Set<string>();
  for (const outcome of outcomes) {
    if (!("result" in outcome)) continue;
    const result = outcome.result;
    shapes.add(result.shape);
    if (result.shape === "documents") documents += result.documents.documents.length;
    else if (result.shape === "frame") rows += result.frame.fields[0]?.values.length ?? 0;
    else if (result.shape === "graph") {
      nodes += result.graph.nodes.length;
      edges += result.graph.edges.length;
    } else if (result.shape === "trace") spans += result.trace.spans.length;
  }
  if (shapes.size !== 1) return null;
  if (shapes.has("documents")) {
    if (more) {
      return t("explore.size.documentsLoaded", { count: n(documents) });
    }
    return t(documents === 1 ? "explore.size.documentsOne" : "explore.size.documentsMany", {
      count: n(documents),
    });
  }
  if (shapes.has("graph")) return t("explore.size.graph", { nodes: n(nodes), edges: n(edges) });
  if (shapes.has("trace")) {
    return t(spans === 1 ? "explore.size.spansOne" : "explore.size.spansMany", { count: n(spans) });
  }
  return t(rows === 1 ? "explore.size.rowsOne" : "explore.size.rowsMany", { count: n(rows) });
}
