import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button, buttonClass } from "../../../components/Button";
import { CodeBlock } from "../../../components/CodeBlock";
import { IconButton } from "../../../components/IconButton";
import type { MenuEntry } from "../../../components/Menu";
import { MenuSheet } from "../../../components/MenuSheet";
import { Notice } from "../../../components/Notice";
import { Prose } from "../../../components/Prose";
import { ResultFrame } from "../../../components/ResultFrame";
import { RowButton } from "../../../components/RowButton";
import { useI18n } from "../../../i18n/i18n";
import { writeClipboard } from "../../../lib/clipboard";
import { showErrorToast, showToast } from "../../../lib/toasts";
import { useLate } from "../../../lib/useLate";
import { usePhone } from "../../../styles/breakpoints";
import { AnswerResult } from "./AnswerResult";
import type { ChatError, ChatProvider, Feedback, Outcome, Usage } from "./api";
import { EditQuery } from "./EditQuery";
import { ErrorText, HowAnswered, queryLanguage } from "./HowAnswered";
import { useOpenInExplore } from "./openInExplore";
import { PANEL_TYPES, queryResultOf, viewsOf } from "./result";
import type { SourceRights } from "./rights";
import { SavePanelDialog } from "./SavePanelDialog";
import { answerText, lastAsked, lastQuery, queryText, resultsOf, type Step } from "./turn";
import "./ask.css";

/** The steps of an answer open by themselves when it takes this long. */
const STEPS_OPEN_MS = 2000;
/** From here on the page says that it takes longer. */
const TAKES_LONG_MS = 8000;

/** What a person may still do with a stored answer; absent while it is written. */
export interface AnswerActions {
  rating: Feedback | undefined;
  onRate: (rating: Feedback | null) => void;
  /** Runs the changed query of a call; a refusal throws. */
  onRunChanged: (callId: string, query: unknown) => Promise<void>;
  /** A new answer about the result of a changed query. */
  onSummarize: (resultId: string) => void;
}

export interface AnswerProps {
  question: string;
  steps: readonly Step[];
  provider: ChatProvider | undefined;
  usage: Usage | undefined;
  outcome: Outcome | undefined;
  error: ChatError | undefined;
  /** Its words are withheld: one of its results shows less than the model saw. */
  withheld?: boolean | undefined;
  /** A query was changed since: the words belong to the first one. */
  textOfFirstQuery?: boolean | undefined;
  running: boolean;
  rights: SourceRights;
  actions?: AnswerActions | undefined;
  /** Another answer is being written: no new one can be asked for. */
  busy: boolean;
  /** Questions to go on with, under the last answer only. */
  followUps?: readonly string[] | undefined;
  onFollowUp: (question: string) => void;
  /** Asks the same question again, after a stop or a failure. */
  onAgain?: (() => void) | undefined;
  /** Where the person can look after the provider; absent where they may not. */
  providerLink?: { to: "server" | "org" } | undefined;
}

/**
 * An answer (board Ask091, frames 2 to 7): the words first, then the result they rest on, then one
 * closed line on how it came about, then what can be done with it. Nothing is framed twice and
 * nothing says "assistant": the question above and the words are enough.
 */
export function Answer({
  question,
  steps,
  provider,
  usage,
  outcome,
  error,
  withheld = false,
  textOfFirstQuery = false,
  running,
  rights,
  actions,
  busy,
  followUps = [],
  onFollowUp,
  onAgain,
  providerLink,
}: AnswerProps) {
  const { t } = useI18n();
  const askOnId = useId();
  // The steps follow the clock while it is written, until the person opens or closes them.
  const [stepsOpen, setStepsOpen] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState(false);
  const words = answerText(steps);
  const late = useLate(running && words === "", STEPS_OPEN_MS);
  const long = useLate(running && words === "", TAKES_LONG_MS);
  const last = lastQuery(steps, first);
  const changes = last?.call.changed ?? [];
  const changed = changes.length > 0 && !first;
  const shown = resultsOf(steps, first);
  // Without a result there is a reason: its last query failed, or it may not be read anymore.
  const asked = shown.length > 0 || running ? undefined : lastAsked(steps);
  const source = last?.datasource.id;
  const mayQuery = source !== undefined && rights.mayQuery(source);
  const proposals = steps.flatMap((step) =>
    step.kind === "call" && step.call.name === "propose_query" && step.call.record?.status === "ok"
      ? [step.call.record]
      : [],
  );
  const failed = outcome === "failed" || (error !== undefined && !running);

  return (
    <article
      className="ask-answer"
      aria-label={t("ai.chat.answerTo", { question })}
      aria-busy={running || undefined}
    >
      {/* The room decides whether the result stands under the words or beside them. */}
      <div className="ask-answer__room">
        <div className={shown.length === 0 ? "ask-answer__main" : "ask-answer__main has-result"}>
          <div className="ask-answer__words">
            {withheld ? (
              <Notice icon="lock">{t("ai.chat.answerWithheld")}</Notice>
            ) : words === "" ? null : (
              <Prose
                text={words}
                streaming={running}
                muted={textOfFirstQuery && changed}
                announce={running ? "sentences" : "off"}
              />
            )}
            {textOfFirstQuery && changes.length > 0 ? (
              <Notice
                actions={
                  first ? (
                    <Button size="small" variant="ghost" onClick={() => setFirst(false)}>
                      {t("ai.chat.edit.toChanged")}
                    </Button>
                  ) : (
                    <>
                      {actions === undefined ? null : (
                        <Button
                          size="small"
                          disabled={busy}
                          onClick={() => actions.onSummarize(changes.at(-1)?.id ?? "")}
                        >
                          {t("ai.chat.edit.summarize")}
                        </Button>
                      )}
                      <Button size="small" variant="ghost" onClick={() => setFirst(true)}>
                        {t("ai.chat.edit.toFirst")}
                      </Button>
                    </>
                  )
                }
              >
                {t(first ? "ai.chat.edit.firstShown" : "ai.chat.edit.textOfFirst")}
              </Notice>
            ) : null}
            {outcome === "stopped" ? (
              <div className="ask-row">
                <p className="ask-quiet">{t("ai.chat.stopped")}</p>
                {onAgain === undefined ? null : (
                  <Button size="small" variant="ghost" disabled={busy} onClick={onAgain}>
                    {t("ai.chat.askAgain")}
                  </Button>
                )}
              </div>
            ) : null}
            {outcome === "toolLimit" ? <p className="ask-quiet">{t("ai.chat.toolLimit")}</p> : null}
            {asked?.record?.status === "error" && !failed ? (
              <Notice tone="warning">
                <ErrorText error={asked.record.error} />
              </Notice>
            ) : null}
            {failed ? (
              <Notice
                tone="danger"
                role="alert"
                actions={
                  <>
                    {onAgain === undefined ? null : (
                      <Button size="small" disabled={busy} onClick={onAgain}>
                        {t("common.retry")}
                      </Button>
                    )}
                    {providerLink === undefined ? null : (
                      <Link
                        to={
                          providerLink.to === "server"
                            ? "/admin/server/$section"
                            : "/admin/org/$section"
                        }
                        params={{ section: "ai" }}
                        className={buttonClass({ variant: "ghost", size: "small" })}
                      >
                        {t("ai.chat.toAiSettings")}
                      </Link>
                    )}
                  </>
                }
              >
                <ErrorText error={error} />
                {providerLink === undefined ? <p>{t("ai.chat.tellAdmin")}</p> : null}
              </Notice>
            ) : null}
          </div>
          {asked?.record?.withheld === true ? (
            <ResultFrame
              label={t("ai.chat.result.figure", { what: t("ai.chat.result.hidden") })}
              state="withheld"
              message={t("ai.chat.withheld")}
            />
          ) : null}
          {shown.length === 0 ? null : (
            <div className="ask-answer__results">
              {shown.map((one) => (
                <AnswerResult
                  // A changed query shows its own result, from the first ten rows on.
                  key={`${one.call.id}:${first ? 0 : (one.call.changed?.length ?? 0)}:${one.result.refId}`}
                  shown={one}
                  rights={rights}
                />
              ))}
            </div>
          )}
          <div className="ask-answer__rest">
            {proposals.map((record, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: proposals stand in the answer's order.
              <section key={index} className="ask-proposal" aria-label={t("ai.chat.proposal")}>
                {record.proposal?.title ? (
                  <h3 className="ask-proposal__title">{record.proposal.title}</h3>
                ) : null}
                {record.proposal?.explanation ? <p>{record.proposal.explanation}</p> : null}
                {record.query === undefined || record === last?.record ? null : (
                  <CodeBlock
                    code={queryText(record.query)}
                    language={queryLanguage(record.query)}
                    caption={record.datasource?.name}
                    maxLines={12}
                  />
                )}
                <p className="ask-quiet">{t("ai.chat.proposalHint")}</p>
              </section>
            ))}
            {long ? <p className="ask-quiet">{t("ai.chat.takesLong")}</p> : null}
            <HowAnswered
              steps={steps}
              running={running}
              failed={failed}
              writing={words !== ""}
              provider={provider}
              usage={usage}
              last={last}
              changed={changed}
              open={running ? (stepsOpen ?? late) : open}
              onToggle={running ? setStepsOpen : setOpen}
              onEdit={
                actions !== undefined && !withheld && mayQuery && last?.call.name === "run_query"
                  ? () => {
                      setOpen(true);
                      setEditing(true);
                    }
                  : undefined
              }
              editor={
                editing && actions !== undefined && last !== undefined ? (
                  <EditQuery
                    orgId={rights.orgId}
                    datasource={last.datasource}
                    query={last.query}
                    onRun={(query) => actions.onRunChanged(last.call.id, query)}
                    onDone={() => {
                      setEditing(false);
                      setFirst(false);
                    }}
                  />
                ) : undefined
              }
            />
            {running ? null : (
              <AnswerBar
                words={withheld ? "" : words}
                last={mayQuery ? last : undefined}
                title={last?.record.proposal?.title ?? question}
                dashboard={
                  shown.find((one) => one.record.dashboard !== undefined)?.record.dashboard
                }
                rights={rights}
                // Nothing was answered: there is nothing to rate.
                actions={failed ? undefined : actions}
              />
            )}
            {running || followUps.length === 0 ? null : (
              <section className="ask-on" aria-labelledby={askOnId}>
                <h3 id={askOnId} className="ask-label">
                  {t("ai.chat.askOn")}
                </h3>
                <ul className="ask-plain ask-plain--rows">
                  {followUps.slice(0, 3).map((text) => (
                    <li key={text}>
                      <RowButton icon="ask" onClick={() => onFollowUp(text)}>
                        {text}
                      </RowButton>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** What can be done with an answer: two actions in words, three as icons. */
function AnswerBar({
  words,
  last,
  title,
  dashboard,
  rights,
  actions,
}: {
  words: string;
  /** The query of the answer, on a source the person may query. */
  last: ReturnType<typeof lastQuery>;
  title: string;
  dashboard: { id: string; title: string } | undefined;
  rights: SourceRights;
  actions: AnswerActions | undefined;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const navigate = useNavigate();
  const openInExplore = useOpenInExplore();
  const [saving, setSaving] = useState(false);
  const save = last !== undefined && rights.maySave ? () => setSaving(true) : undefined;
  const explore =
    last === undefined
      ? undefined
      : () => openInExplore({ datasourceId: last.datasource.id, query: last.query });
  const openDashboard =
    dashboard === undefined
      ? undefined
      : () =>
          void navigate({
            to: "/dashboards/$dashboardId",
            params: { dashboardId: dashboard.id },
            search: {},
          });
  const copy = async () => {
    if (await writeClipboard(words)) {
      showToast({ message: t("ai.chat.copied") });
    } else {
      showErrorToast(t("ai.chat.copyFailed"));
    }
  };
  const worded = [
    save === undefined
      ? undefined
      : ({ key: "save", label: t("ai.chat.saveAsPanel"), icon: "plusSquare", run: save } as const),
    explore === undefined
      ? undefined
      : ({
          key: "explore",
          label: t("ai.chat.openInExplore"),
          icon: "explore",
          run: explore,
        } as const),
    openDashboard === undefined
      ? undefined
      : ({
          key: "dashboard",
          label: t("ai.chat.openDashboard"),
          icon: "dashboards",
          run: openDashboard,
        } as const),
  ].filter((one) => one !== undefined);
  // One line on a phone: the first action in a short word, the others behind "More".
  const folds = phone && worded.length > 1;
  const buttons = folds ? worded.slice(0, 1) : worded;
  const rest: MenuEntry[] = folds
    ? [
        ...worded
          .slice(1)
          .map(({ key, label, icon, run }) => ({ key, label, icon, onSelect: run })),
        ...(words === ""
          ? []
          : [
              {
                key: "copy",
                label: t("ai.chat.copyAnswer"),
                icon: "copy" as const,
                onSelect: () => void copy(),
              },
            ]),
      ]
    : [];
  const result = last?.record.results?.[0];
  const kept = queryResultOf(result?.data, result?.truncated);
  const rating = actions?.rating;
  if (buttons.length === 0 && words === "" && actions === undefined) {
    return null;
  }
  return (
    <div className="ask-bar">
      {buttons.map(({ key, label, icon, run }) => (
        <Button
          key={key}
          size={phone ? undefined : "small"}
          variant={key === "save" ? "secondary" : "ghost"}
          icon={icon}
          onClick={run}
          aria-label={phone && key === "save" ? label : undefined}
        >
          {phone && key === "save" ? t("ai.chat.save.submit") : label}
        </Button>
      ))}
      <span className="ask-bar__icons">
        {words === "" || folds ? null : (
          <IconButton icon="copy" label={t("ai.chat.copyAnswer")} onClick={() => void copy()} />
        )}
        {actions === undefined ? null : (
          <>
            <IconButton
              icon="thumbUp"
              label={t("ai.chat.helpful")}
              pressed={rating === "helpful"}
              onClick={() => actions.onRate(rating === "helpful" ? null : "helpful")}
            />
            <IconButton
              icon="thumbDown"
              label={t("ai.chat.notHelpful")}
              pressed={rating === "notHelpful"}
              onClick={() => actions.onRate(rating === "notHelpful" ? null : "notHelpful")}
            />
          </>
        )}
        {rest.length === 0 ? null : (
          <MenuSheet framed={false} label={t("ai.chat.more")} icon="more" entries={rest} />
        )}
      </span>
      {saving && last !== undefined ? (
        <SavePanelDialog
          orgId={rights.orgId}
          datasourceId={last.datasource.id}
          query={last.query}
          title={title}
          types={
            kept === undefined
              ? ["table"]
              : [...new Set(viewsOf(kept).map((view) => PANEL_TYPES[view]))]
          }
          context={dashboard ?? rights.context}
          onClose={() => setSaving(false)}
        />
      ) : null}
    </div>
  );
}
