import { Link } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import type { TimeRange } from "../../api/generated/shapes";
import { Button, buttonClass } from "../../components/Button";
import { Textarea } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import type { MenuEntry } from "../../components/Menu";
import { ToolbarMenu } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import { Keys } from "../../shortcuts/Keys";
import { matchesShortcut, shortcutText } from "../../shortcuts/registry";
import { QueryEditorFrame } from "../datasources/editors/EditorShell";
import { AiAnswer } from "./AiAnswer";
import { useAiNotice } from "./AiNotice";
import { type AiCallMeta, aiLimitReason } from "./calls";
import { aiReasonText } from "./reasons";
import { useAiReadableSources } from "./source/useAiReadable";
import { useAiCall } from "./useAiCall";
import { featureUsable, useAiStatus, useAiStatusFor } from "./useAiStatus";
import "./ai-calls.css";

/** The longest request of a draft, as the server takes it. */
export const MAX_DRAFT_REQUEST = 4000;

export interface AiSource {
  id: string;
  kind: string;
  name: string;
}

/** "Why is this button off": the used-up limit, as text for `aria-describedby` and the tooltip. */
function useLimitText(orgId: string): string | undefined {
  const { t } = useI18n();
  const { status } = useAiStatusFor(orgId);
  const limit = aiLimitReason(status);
  return limit === undefined ? undefined : aiReasonText(t, limit);
}

/** The line under an explanation or a draft: who answered, and whether the schema went along. */
function schemaNote(
  t: ReturnType<typeof useI18n>["t"],
  meta: AiCallMeta | undefined,
): string | undefined {
  if (meta === undefined) {
    return undefined;
  }
  return meta.schema === true ? t("ai.call.sentSchema") : t("ai.call.sentQueryOnly");
}

export interface ExploreAiToolsProps {
  orgId: string;
  source: AiSource;
  query: unknown;
  /** Whether the editor holds a query to explain. */
  hasQuery: boolean;
  /** Replaces the query in the editor with the draft. */
  onApply: (query: unknown) => void;
}

/**
 * "Explain" and "Draft" and what they open, each on its own, for the places a page has for them:
 * the header above the editor, or (`framed`, board Explore091, frame 4b) the head of the editor's
 * frame and the part under it. A draft is only offered: "Apply" puts it into the editor, where Run
 * sends it through the same read-only checks as any query.
 */
export function useExploreAiTools(
  { orgId, source, query, hasQuery, onApply }: ExploreAiToolsProps,
  framed: boolean,
): {
  buttons: ReactNode;
  /** Both as the entries of one icon, where a switch leaves no room for them (a phone). */
  short: ReactNode;
  /** Why both are blocked; the buttons point at it. */
  limit: ReactNode;
  /** The request and the answer; null while there is neither. */
  panel: ReactNode;
  dialog: ReactNode;
} {
  const { t } = useI18n();
  const explain = useAiCall(orgId);
  const draft = useAiCall(orgId);
  const notice = useAiNotice(orgId);
  const limitText = useLimitText(orgId);
  const limitId = useId();
  const requestId = useId();
  const [asking, setAsking] = useState(false);
  const [request, setRequest] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const explainRef = useRef<HTMLButtonElement>(null);
  const draftRef = useRef<HTMLButtonElement>(null);
  const shortRef = useRef<HTMLSpanElement>(null);
  const blocked = limitText !== undefined;

  function runExplain() {
    notice.guard("explain", () => {
      draft.reset();
      explain.start({ kind: "explain", datasourceId: source.id, query });
    });
  }

  function runDraft(event: FormEvent) {
    event.preventDefault();
    const text = request.trim();
    if (text === "") {
      inputRef.current?.focus();
      return;
    }
    notice.guard("draft", () => {
      explain.reset();
      draft.start({ kind: "draft", datasourceId: source.id, request: text, query });
    });
  }

  function closeExplanation() {
    explain.reset();
    if (framed) {
      (explainRef.current ?? shortRef.current?.querySelector("button"))?.focus();
    }
  }

  function closeDraft() {
    draft.reset();
    if (framed) {
      (draftRef.current ?? shortRef.current?.querySelector("button"))?.focus();
    }
  }

  function toggleAsking() {
    setAsking(!asking);
    if (!asking) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }

  const drafted = draft.state.done?.draft;
  const draftText = draft.state.done?.draftText ?? draft.state.text;

  const buttons = (
    <>
      <Button
        ref={explainRef}
        variant="ghost"
        size="small"
        onClick={runExplain}
        disabled={blocked || !hasQuery}
        aria-describedby={blocked ? limitId : undefined}
        title={limitText}
      >
        <Icon name="sparkle" />
        {t("ai.call.explain")}
      </Button>
      <Button
        ref={draftRef}
        variant="ghost"
        size="small"
        // In the frame it looks held down while its field is open, as the board draws it.
        {...(framed ? { pressed: asking } : { "aria-expanded": asking })}
        aria-controls={asking ? requestId : undefined}
        onClick={toggleAsking}
        disabled={blocked}
        aria-describedby={blocked ? limitId : undefined}
        title={limitText}
      >
        <Icon name="sparkle" />
        {t("ai.call.draft")}
      </Button>
    </>
  );
  const short = (
    <span className="ai-tools__short" ref={shortRef}>
      <ToolbarMenu
        icon="sparkle"
        size="small"
        label={t("ai.call.tools")}
        entries={[
          {
            key: "explain",
            label: t("ai.call.explain"),
            icon: "sparkle",
            disabled: !hasQuery,
            reason: limitText,
            onSelect: runExplain,
          },
          {
            kind: "checkbox",
            key: "draft",
            label: t("ai.call.draft"),
            icon: "sparkle",
            checked: asking,
            reason: limitText,
            onSelect: toggleAsking,
          },
        ]}
      />
    </span>
  );
  const limit = blocked ? (
    <span className="ai-tools__limit" id={limitId}>
      {limitText}
    </span>
  ) : null;
  const form = asking ? (
    <form
      className={framed ? "ai-tools__ask ai-tools__ask--framed" : "ai-tools__ask"}
      id={requestId}
      onSubmit={runDraft}
    >
      <label className="visually-hidden" htmlFor={`${requestId}-text`}>
        {t("ai.call.draftLabel")}
      </label>
      <Textarea
        ref={inputRef}
        id={`${requestId}-text`}
        className="ai-tools__request"
        rows={2}
        maxLength={MAX_DRAFT_REQUEST}
        placeholder={t("ai.call.draftPlaceholder")}
        value={request}
        onChange={(event) => setRequest(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (matchesShortcut("explore.aiDraft", event) && !isComposingKey(event)) {
            runDraft(event);
          }
        }}
      />
      <div className="ai-tools__ask-actions">
        {draft.state.phase === "waiting" || draft.state.phase === "streaming" ? (
          <Button size="small" onClick={draft.stop}>
            {t("ai.call.stop")}
          </Button>
        ) : (
          <>
            {framed ? <Keys id="explore.aiDraft" /> : null}
            <Button size="small" type="submit" disabled={blocked || request.trim() === ""}>
              {t("ai.call.draftSend")}
            </Button>
          </>
        )}
      </div>
    </form>
  ) : null;
  const answers = (
    <>
      <AiAnswer
        title={t("ai.call.explanationTitle")}
        call={explain}
        framed={framed}
        footnote={schemaNote(t, explain.state.meta)}
        onClose={closeExplanation}
      />
      <AiAnswer
        title={t("ai.call.draftTitle")}
        call={draft}
        framed={framed}
        code
        body={
          <>
            <pre className="ai-answer__code ai-answer__code--draft">
              <code>{draftText}</code>
            </pre>
            {draft.state.phase === "done" && drafted === null ? (
              <p className="ai-answer__hint">{t("ai.call.draftUnfit")}</p>
            ) : null}
          </>
        }
        footnote={
          draft.state.phase === "done" || draft.state.phase === "stopped"
            ? `${t("ai.call.draftNotRun", { keys: shortcutText("editor.undo") })} ${schemaNote(t, draft.state.meta) ?? ""}`.trim()
            : undefined
        }
        actions={
          <>
            <Button
              // The page's one filled button is Run query.
              variant={framed ? "secondary" : "primary"}
              size="small"
              disabled={drafted === undefined || drafted === null}
              onClick={() => {
                if (drafted !== undefined && drafted !== null) {
                  onApply(drafted);
                  closeDraft();
                  setAsking(false);
                }
              }}
            >
              {t("ai.call.apply")}
            </Button>
            <Button variant="ghost" size="small" onClick={closeDraft}>
              {t("ai.call.discard")}
            </Button>
          </>
        }
      />
    </>
  );
  const answered = explain.state.phase !== "idle" || draft.state.phase !== "idle";
  return {
    buttons,
    short,
    limit,
    panel:
      asking || answered ? (
        <>
          {form}
          {answers}
        </>
      ) : null,
    dialog: notice.dialog,
  };
}

/**
 * "Explain" and "Draft" in the query header of Explore (board frame 8). Renders nothing unless
 * AI is usable (the caller wraps it in `AiGate`).
 */
export function ExploreAiTools(props: ExploreAiToolsProps) {
  const { buttons, limit, panel, dialog } = useExploreAiTools(props, false);
  return (
    <div className="ai-tools">
      <div className="ai-tools__bar">
        {buttons}
        {limit}
      </div>
      {panel}
      {dialog}
    </div>
  );
}

/**
 * The query editor of Explore in one frame, "Explain" and "Draft" in its head and what they open
 * under it (board Explore091, frames 4 and 4b). Without usable AI the frame has neither.
 */
export function ExploreAiFrame({
  children,
  footStart,
  ...props
}: ExploreAiToolsProps & {
  children: ReactNode;
  /** What stands first in the frame's foot (on a phone, the time range). */
  footStart?: ReactNode;
}) {
  const usable = featureUsable(useAiStatusFor(props.orgId).status, "explain");
  const { buttons, short, limit, panel, dialog } = useExploreAiTools(props, true);
  return (
    <>
      <QueryEditorFrame
        headEnd={usable ? buttons : undefined}
        headEndShort={usable ? short : undefined}
        footStart={footStart}
        assist={
          usable && (limit !== null || panel !== null) ? (
            <>
              {limit}
              {panel}
            </>
          ) : undefined
        }
      >
        {children}
      </QueryEditorFrame>
      {dialog}
    </>
  );
}

/**
 * "Summarize" at the result of Explore (board frame 9): the button for the result bar and the
 * summary below it. Both are empty unless AI is usable.
 */
export function useExploreAiSummary(
  orgId: string,
  source: AiSource,
  /** The query that gave the result shown, and its range. */
  run: { query: unknown; timeRange: TimeRange; intervalMs?: number } | null,
): {
  button: ReactNode;
  card: ReactNode;
  /** For a toolbar: the button as an icon, its entry in "More", and the first-use notice. */
  tool?: {
    button: ReactNode;
    entry: Extract<MenuEntry, { kind?: "action" }>;
    dialog: ReactNode;
  };
} {
  const { t } = useI18n();
  const usable = featureUsable(useAiStatusFor(orgId).status, "summarize");
  const call = useAiCall(orgId);
  const notice = useAiNotice(orgId);
  const limitText = useLimitText(orgId);
  const readable = useAiReadableSources(orgId).has(source.id);
  const reasonId = useId();
  const reason =
    limitText ?? (readable ? undefined : t("ai.call.closedSource", { name: source.name }));

  function summarize() {
    if (run === null) {
      return;
    }
    notice.guard("summarize", () =>
      call.start({
        kind: "summarize",
        query: { refId: "A", datasourceId: source.id, query: run.query },
        timeRange: run.timeRange,
        ...(run.intervalMs === undefined ? {} : { intervalMs: run.intervalMs }),
      }),
    );
  }

  if (!usable) {
    return { button: null, card: null };
  }
  const button = (
    <>
      <Button
        variant="ghost"
        size="small"
        onClick={summarize}
        disabled={run === null || reason !== undefined}
        aria-describedby={reason === undefined ? undefined : reasonId}
        title={reason}
      >
        <Icon name="sparkle" />
        {t("ai.call.summarize")}
      </Button>
      {reason === undefined ? null : (
        <span className="visually-hidden" id={reasonId}>
          {reason}
        </span>
      )}
      {notice.dialog}
    </>
  );
  const card = (
    <SummaryCard
      call={call}
      title={t("ai.call.summaryTitleExplore")}
      sourceLink={{ datasourceId: source.id, name: source.name }}
      followUp={{ source: source.id, q: t("ai.chat.followUpExplore", { name: source.name }) }}
    />
  );
  const label = t("ai.call.summarize");
  return {
    button,
    card,
    tool: {
      button: (
        <IconButton icon="sparkle" label={label} disabledReason={reason} onClick={summarize} />
      ),
      entry: { key: "summarize", label, icon: "sparkle", reason, onSelect: summarize },
      dialog: notice.dialog,
    },
  };
}

/** What a summary sent, in one line: rows per query, cut or not, excluded values. */
export function sentNote(
  t: ReturnType<typeof useI18n>["t"],
  meta: AiCallMeta | undefined,
): string | undefined {
  const provider = meta?.provider;
  const results = meta?.results;
  if (provider === undefined || results === undefined) {
    return undefined;
  }
  const rows = results.reduce((sum, r) => sum + r.rows, 0);
  const excluded = results.reduce((sum, r) => sum + r.excludedValues, 0);
  const parts = [
    t(meta?.title === true ? "ai.call.sentSummaryTitled" : "ai.call.sentSummary", {
      queries: results.map((r) => r.refId).join(", "),
      rows,
      provider: provider.name,
      host: provider.host,
    }),
  ];
  if (results.some((r) => r.truncated)) {
    parts.push(t("ai.call.sentTruncated"));
  }
  if (excluded > 0) {
    parts.push(t("ai.call.sentExcluded", { count: excluded }));
  }
  return parts.join(" ");
}

export function SummaryCard({
  call,
  title,
  sourceLink,
  onClose,
  inDialog = false,
  followUp,
}: {
  call: ReturnType<typeof useAiCall>;
  title: string;
  sourceLink?: { datasourceId: string; name: string } | undefined;
  onClose?: () => void;
  /** Shown in a dialog: the dialog's X closes it, so the card draws no Close of its own. */
  inDialog?: boolean;
  /** Where "In Fragen weiterfragen" starts a chat: a dashboard or a source as its context. */
  followUp?: { dashboard?: string; source?: string; q: string } | undefined;
}) {
  const { t } = useI18n();
  // Only while the chat can be used: its provider may differ from the summary's.
  const chat = featureUsable(useAiStatus().status, "chat");
  return (
    <AiAnswer
      title={title}
      call={call}
      footnote={sentNote(t, call.state.meta)}
      sourceLink={sourceLink}
      onClose={inDialog ? undefined : (onClose ?? call.reset)}
      actions={
        followUp === undefined || !chat ? undefined : (
          <Link
            to="/ask"
            search={followUp}
            className={buttonClass({ variant: "secondary", size: "small" })}
            onClick={() => onClose?.()}
          >
            <Icon name="ask" />
            {t("ai.chat.followUp")}
          </Link>
        )
      }
    />
  );
}
