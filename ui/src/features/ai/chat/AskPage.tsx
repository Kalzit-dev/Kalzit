import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { Breadcrumbs } from "../../../components/Breadcrumbs";
import { Button, buttonClass } from "../../../components/Button";
import { Drawer } from "../../../components/Drawer";
import { FloatingAction } from "../../../components/FloatingAction";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { Notice } from "../../../components/Notice";
import { Page } from "../../../components/Page";
import { Skeleton } from "../../../components/Skeleton";
import { useI18n } from "../../../i18n/i18n";
import { isComposingKey } from "../../../lib/ime";
import { loadFailure } from "../../../lib/loadFailure";
import { useDocumentTitle } from "../../../lib/useDocumentTitle";
import { useCurrentOrg, useOrgPermissions } from "../../../org/useOrg";
import { LoadFailedNotice } from "../../../shell/LoadFailedNotice";
import { usePhone } from "../../../styles/breakpoints";
import { DASHBOARDS_KEY, fetchDashboard } from "../../dashboards/api";
import { errorReason } from "../../datasources/reasons";
import { providerFor, useAiNotice } from "../AiNotice";
import { AI_STATUS_QUERY_KEY } from "../api";
import { aiLimitReason } from "../calls";
import { aiErrorText, aiReasonText } from "../reasons";
import { useAiStatusFor } from "../useAiStatus";
import { Answer, type AnswerActions } from "./Answer";
import { AnswerSources } from "./AnswerSources";
import { AskComposer } from "./AskComposer";
import { AskStart } from "./AskStart";
import {
  type AskBody,
  CHATS_KEY,
  chatQuery,
  chatsQuery,
  createChat,
  type Feedback,
  rateAnswer,
  runChangedQuery,
  streamAsk,
} from "./api";
import { ChatList, ChatListFoot } from "./ChatList";
import type { ChatContext } from "./ContextButton";
import { useReadingPlace, useWindowFrom } from "./reading";
import type { SourceRights } from "./rights";
import { useAskSources } from "./sources";
import { addCall, addText, exchangesOf, type LiveAnswer, setRecord, stepsOf } from "./turn";
import { useWhen } from "./when";
import "./ask.css";

/** How often, and how far apart, the page asks again for an answer the server is still storing. */
const SETTLE_ATTEMPTS = 8;
const SETTLE_WAIT_MS = 250;
/** From this width on the sources of the answer stand beside it, then the chats as well. */
const SOURCES_FROM_REM = 80;
const CHATS_FROM_REM = 112;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * "Ask" (boards Ask091 and FullWidth, frame 9): a question, the answer in words, the result it
 * rests on, and one line on how it came about; the composer stays at the lower edge. The route
 * exists only while AI is usable (`routes.tsx`).
 */
export function AskPage() {
  const org = useCurrentOrg();
  const { chat, dashboard, source, q } = useSearch({ from: "/_app/ask" });
  const address = chat ?? `new:${dashboard ?? ""}:${source ?? ""}:${q ?? ""}`;
  // A new chat, or another one from the history, starts the page over. A chat this page made only
  // gets its address: what was typed meanwhile and the place that is read stay.
  const [page, setPage] = useState({ address, count: 0 });
  const [made, setMade] = useState<string | undefined>(undefined);
  if (page.address !== address) {
    const stays = chat !== undefined && chat === made;
    setPage({ address, count: stays ? page.count : page.count + 1 });
    if (!stays) {
      setMade(undefined);
    }
  }
  if (org === undefined) {
    return null;
  }
  return (
    <AskChat
      key={`${org.id}:${page.count}`}
      orgId={org.id}
      address={chat}
      made={made}
      onMade={setMade}
      start={{ dashboard, source, q }}
    />
  );
}

/** What a link starts a new chat with: a dashboard as context, a source, a question. */
interface ChatStart {
  dashboard: string | undefined;
  source: string | undefined;
  q: string | undefined;
}

/** A question the server refused, while the field held another text by then. */
interface Refusal {
  error: unknown;
  /** Asked again on request; absent when it is back in the field. */
  question?: string | undefined;
}

function AskChat({
  orgId,
  address,
  made,
  onMade,
  start,
}: {
  orgId: string;
  /** The chat in the address. */
  address: string | undefined;
  /** The chat this page made, which shows before its address is there. */
  made: string | undefined;
  onMade: (chatId: string) => void;
  start: ChatStart;
}) {
  const chatId = made ?? address;
  const { t, language } = useI18n();
  useDocumentTitle("ai.chat.title");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const permissions = useOrgPermissions();
  const when = useWhen();
  const { status } = useAiStatusFor(orgId);
  const notice = useAiNotice(orgId);
  const { sources, loaded } = useAskSources(orgId);
  const stored = useQuery({ ...chatQuery(orgId, chatId ?? ""), enabled: chatId !== undefined });
  const chats = useQuery(chatsQuery(orgId));
  // Chats are not kept: there is no history to show.
  const keepsChats = chats.data?.retentionDays !== 0;
  const showsSources = useWindowFrom(SOURCES_FROM_REM);
  const showsChats = useWindowFrom(CHATS_FROM_REM) && keepsChats;
  const [historyOpen, setHistoryOpen] = useState(false);

  // The sources chosen here; null: those of the chat, or every open one.
  const [picked, setPicked] = useState<string[] | null>(
    start.source === undefined ? null : [start.source],
  );
  const [draft, setDraft] = useState(start.q ?? "");
  // The dashboard asked about: chosen here (null: none), else the linked one or the last one.
  const [chosenContext, setChosenContext] = useState<ChatContext | null | undefined>(undefined);
  const linked = useQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "ask-linked", start.dashboard ?? ""],
    queryFn: ({ signal }) => fetchDashboard(orgId, start.dashboard ?? "", signal),
    enabled: start.dashboard !== undefined,
  });
  const [live, setLive] = useState<LiveAnswer | null>(null);
  // Stored messages shown while an answer is live: the ones before its question.
  const [shownBefore, setShownBefore] = useState(0);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The server deleted the chat meanwhile (its retention, another window): a new one began.
  const [lostChat, setLostChat] = useState(false);
  // The place in the conversation of the question asked last; the page makes room below it.
  const [asked, setAsked] = useState<{ index: number; at: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  // A chat created for a question the server then refused, used for the next try.
  const created = useRef<string | undefined>(undefined);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  // Leaving the page stops the answer, and what settles it afterwards changes nothing anymore.
  const phone = usePhone();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  const messages = stored.data?.messages ?? [];
  const running = live !== null && (live.phase === "waiting" || live.phase === "streaming");
  const exchanges = exchangesOf(live === null ? messages : messages.slice(0, shownBefore));
  const openIds = sources.filter((source) => source.open).map((source) => source.id);
  const storedIds = stored.data?.datasourceIds ?? [];
  // Chosen sources the person can no longer pick (deleted, out of reach) drop out.
  const chosen = (picked ?? (storedIds.length > 0 ? storedIds : openIds)).filter(
    (id) => !loaded || sources.some((source) => source.id === id),
  );
  // None named asks every open source, also one that is opened later.
  const asksAll = openIds.length === 0 || openIds.every((id) => chosen.includes(id));
  const lastAsked = messages.findLast((message) => message.role === "user");
  const context: ChatContext | null =
    chosenContext !== undefined
      ? chosenContext
      : linked.data !== undefined
        ? { id: linked.data.id, title: linked.data.model.title || linked.data.title }
        : lastAsked?.role === "user"
          ? (lastAsked.content.dashboard ?? null)
          : null;
  const rights: SourceRights = {
    orgId,
    mayQuery: (id) => sources.some((source) => source.id === id && source.mayQuery),
    maySave: permissions.has("dashboards:write"),
    context: context ?? undefined,
  };
  const limit = aiLimitReason(status);
  const limitText = limit === undefined ? undefined : aiReasonText(t, limit);
  const provider = providerFor(status, "chat");
  const providerLink =
    provider?.scope === "org"
      ? permissions.has("settings:write")
        ? ({ to: "org" } as const)
        : undefined
      : permissions.isServerAdmin
        ? ({ to: "server" } as const)
        : undefined;

  const storedExchanges = exchanges.length;
  const topIndex = asked?.index ?? storedExchanges - 1;
  const { topRef, endRef, endAway, toEnd } = useReadingPlace(
    asked !== null
      ? `asked:${asked.at}`
      : // A chat that is opened starts at its last question; a single one starts at the top.
        storedExchanges > 1
        ? "opened"
        : undefined,
  );

  async function settle(id: string | undefined, isNew: boolean, stopped: boolean, before: number) {
    void queryClient.invalidateQueries({ queryKey: [AI_STATUS_QUERY_KEY, orgId] });
    void queryClient.invalidateQueries({ queryKey: [CHATS_KEY, orgId, "list"] });
    if (id === undefined) {
      return;
    }
    let found = false;
    // A stopped answer is stored by the server a moment after the request closed: wait for it,
    // so the page shows it and the next question does not find the chat still answering.
    for (let attempt = 0; attempt < (stopped ? SETTLE_ATTEMPTS : 1); attempt++) {
      try {
        const chat = await queryClient.fetchQuery({ ...chatQuery(orgId, id), staleTime: 0 });
        found = true;
        if (
          !stopped ||
          (chat.messages.length > before + 1 && chat.messages.at(-1)?.role === "assistant")
        ) {
          break;
        }
      } catch {
        // The page shows what it has; the next visit loads the chat again.
        break;
      }
      await wait(SETTLE_WAIT_MS);
      if (!mounted.current) {
        break;
      }
    }
    if (!mounted.current) {
      // The person went elsewhere meanwhile; the page does not take them back.
      return;
    }
    if (isNew) {
      onMade(id);
      void navigate({ to: "/ask", search: { chat: id }, replace: true, resetScroll: false });
    }
    if (found) {
      // The stored answer takes the place of the one that was written, in the same elements.
      setLive(null);
    }
  }

  function ask(text: string) {
    const question = text.trim();
    if (question === "" || running || limit !== undefined) {
      return;
    }
    notice.guard("chat", () => {
      // Only what was asked leaves the field.
      setDraft((current) => (current.trim() === question ? "" : current));
      void run(question);
    });
  }

  /** "Summarize again": the next message is about the result of a changed query. */
  function summarize(resultId: string) {
    if (!running && limit === undefined) {
      notice.guard("chat", () => void run(t("ai.chat.edit.summarizeQuestion"), resultId));
    }
  }

  async function run(question: string, resultId?: string) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    let isNew = chatId === undefined;
    let id = chatId ?? created.current;
    let before = live === null ? messages.length : shownBefore;
    const askedAbout = context;
    const begin = () => {
      const at = Date.now();
      setShownBefore(before);
      setAsked({ index: exchangesOf(messages.slice(0, before)).length, at });
      setLive({
        question: {
          text: question,
          ...(resultId === undefined ? {} : { resultId }),
          ...(askedAbout === null ? {} : { dashboard: askedAbout }),
        },
        steps: [],
        phase: "waiting",
        at,
      });
    };
    setRefusal(null);
    setLostChat(false);
    begin();
    const update = (change: (current: LiveAnswer) => LiveAnswer) => {
      if (abort.current === controller) {
        setLive((current) => (current === null ? current : change(current)));
      }
    };
    const body: AskBody =
      resultId === undefined
        ? {
            text: question,
            datasourceIds: asksAll ? [] : chosen,
            language,
            dashboardId: askedAbout?.id,
          }
        : { resultId, language };
    let started = false;
    const send = (target: string) =>
      streamAsk(
        orgId,
        target,
        body,
        {
          onMeta: (meta) => {
            started = true;
            update((s) => ({ ...s, provider: meta.provider }));
          },
          onText: (part) =>
            update((s) => ({ ...s, phase: "streaming", steps: addText(s.steps, part) })),
          onTool: (call) =>
            update((s) => ({ ...s, phase: "streaming", steps: addCall(s.steps, call) })),
          onToolResult: (callId, record) =>
            update((s) => ({ ...s, steps: setRecord(s.steps, callId, record) })),
          onDone: (done) =>
            update((s) => ({
              ...s,
              phase: done.outcome === "failed" ? "error" : "done",
              usage: done.usage,
              outcome: done.outcome,
              error: done.error ?? s.error,
              followUps: done.followUps,
            })),
          onError: (error) => update((s) => ({ ...s, phase: "error", outcome: "failed", error })),
        },
        controller.signal,
      );
    try {
      if (id === undefined) {
        id = (await createChat(orgId, asksAll ? [] : chosen)).id;
        created.current = id;
      }
      // The answer before may still be finishing on the server (a stop a moment ago).
      for (let attempt = 1; ; attempt++) {
        try {
          await send(id);
          break;
        } catch (error) {
          if (started || controller.signal.aborted) {
            throw error;
          }
          if (isApiError(error, "not_found") && !isNew && resultId === undefined) {
            // The chat is gone: the question begins a new one.
            isNew = true;
            before = 0;
            id = (await createChat(orgId, asksAll ? [] : chosen)).id;
            created.current = id;
            begin();
            setLostChat(true);
            continue;
          }
          if (errorReason(error)?.reason !== "ai.chat_busy" || attempt >= SETTLE_ATTEMPTS) {
            throw error;
          }
          await wait(SETTLE_WAIT_MS);
        }
      }
    } catch (error) {
      if (controller.signal.aborted) {
        update((s) => ({ ...s, phase: "stopped", outcome: "stopped" }));
      } else if (!started) {
        // Refused before anything was stored: the question goes back into the field, unless the
        // person wrote something else there meanwhile; then the notice offers it.
        setLive(null);
        setAsked(null);
        const typed = fieldRef.current?.value.trim() ?? "";
        if (resultId === undefined && typed === "") {
          setDraft((current) => (current.trim() === "" ? question : current));
          setRefusal({ error });
        } else {
          setRefusal({ error, question: resultId === undefined ? question : undefined });
        }
        if (isApiError(error, "conflict")) {
          void queryClient.invalidateQueries({ queryKey: [AI_STATUS_QUERY_KEY, orgId] });
        }
        return;
      } else {
        update((s) => ({ ...s, phase: "error", outcome: "failed" }));
      }
    }
    if (abort.current === controller) {
      abort.current = null;
    }
    await settle(id, isNew, controller.signal.aborted, before);
  }

  function stop() {
    abort.current?.abort();
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (isComposingKey(event) || event.defaultPrevented) {
      return;
    }
    if (event.key === "Escape" && running) {
      event.preventDefault();
      stop();
    }
  }

  /** Puts a suggested question into the field, to be read and changed before it is sent. */
  function suggest(question: string) {
    setDraft(question);
    fieldRef.current?.focus();
  }

  /** Rates a stored answer at once; the server's word follows. */
  function rate(seq: number, rating: Feedback | null) {
    if (chatId === undefined) {
      return;
    }
    const key = chatQuery(orgId, chatId).queryKey;
    queryClient.setQueryData(key, (chat) =>
      chat === undefined
        ? chat
        : {
            ...chat,
            messages: chat.messages.map((message) =>
              message.seq === seq && message.role === "assistant"
                ? { ...message, feedback: rating ?? undefined }
                : message,
            ),
          },
    );
    rateAnswer(orgId, chatId, seq, rating).catch(() => {
      void queryClient.invalidateQueries({ queryKey: key });
    });
  }

  async function runChanged(seq: number, callId: string, query: unknown) {
    if (chatId === undefined) {
      return;
    }
    const message = await runChangedQuery(orgId, chatId, seq, callId, query);
    queryClient.setQueryData(chatQuery(orgId, chatId).queryKey, (chat) =>
      chat === undefined
        ? chat
        : { ...chat, messages: chat.messages.map((one) => (one.seq === seq ? message : one)) },
    );
  }

  const title = stored.data?.title || t("ai.chat.newChat");
  const empty = exchanges.length === 0 && live === null;
  const failure = chatId !== undefined && live === null ? loadFailure(stored) : null;
  const turns = [
    ...exchanges.map(({ question, askedAt, answer }, place) => ({
      // The turn that is written keeps its elements when its stored answer takes over.
      place,
      question,
      askedAt,
      seq: answer?.seq,
      rating: answer?.feedback,
      answer:
        answer === undefined
          ? undefined
          : {
              steps: stepsOf(answer.content),
              provider: answer.content.provider,
              usage: answer.content.usage,
              outcome: answer.content.outcome,
              error: answer.content.error,
              withheld: answer.content.withheld,
              textOfFirstQuery: answer.content.textOfFirstQuery,
              followUps: answer.content.followUps,
            },
      running: false,
    })),
    ...(live === null
      ? []
      : [
          {
            place: exchanges.length,
            question: live.question,
            askedAt: live.at,
            seq: undefined,
            rating: undefined,
            answer: {
              steps: live.steps,
              provider: live.provider,
              usage: live.usage,
              outcome: live.outcome,
              error: live.error,
              withheld: false,
              textOfFirstQuery: false,
              followUps: live.followUps,
            },
            running,
          },
        ]),
  ];
  const lastSteps = turns.at(-1)?.answer?.steps ?? [];
  const historyTitle = t("ai.chat.history");

  return (
    <Page
      title={chatId === undefined ? t("ai.chat.title") : title}
      titleHidden
      width="reading"
      start={
        showsChats ? (
          <nav className="ask-side" aria-label={historyTitle}>
            <h2 className="ask-label">{historyTitle}</h2>
            <ChatList orgId={orgId} current={chatId} />
            <ChatListFoot orgId={orgId} />
          </nav>
        ) : undefined
      }
      aside={
        showsSources && lastSteps.some((step) => step.kind === "call") ? (
          <AnswerSources
            steps={lastSteps}
            kindOf={(id) => sources.find((source) => source.id === id)?.kind}
          />
        ) : undefined
      }
      footer={
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere beside the field stops the answer, as in the conversation.
        <div className="ask-foot" onKeyDown={onKey}>
          <FloatingAction
            icon="arrowDown"
            label={t(running ? "ai.chat.toNew" : "ai.chat.toEnd")}
            visible={endAway && !empty}
            onClick={toEnd}
            focusAfter={fieldRef}
          />
          {lostChat ? <Notice>{t("ai.chat.lostChat")}</Notice> : null}
          {refusal === null ? null : (
            <Notice
              tone="danger"
              role="alert"
              actions={
                refusal.question === undefined ? undefined : (
                  <Button size="small" onClick={() => ask(refusal.question ?? "")}>
                    {t("ai.chat.askAgain")}
                  </Button>
                )
              }
            >
              {refusal.question === undefined ? null : (
                <p>{t("ai.chat.notAsked", { question: refusal.question })}</p>
              )}
              <p>{aiErrorText(t, refusal.error) ?? t("ai.call.error.generic")}</p>
            </Notice>
          )}
          {limitText === undefined ? null : <Notice tone="warning">{limitText}</Notice>}
          <AskComposer
            orgId={orgId}
            fieldRef={fieldRef}
            value={draft}
            onChange={setDraft}
            onSubmit={() => ask(draft)}
            compact={!empty}
            busy={running}
            onStop={stop}
            limitReached={limitText}
            sources={sources}
            chosen={chosen}
            onSources={setPicked}
            context={context}
            onContext={(next) => {
              setChosenContext(next);
              fieldRef.current?.focus();
            }}
            status={status}
          />
        </div>
      }
    >
      <Breadcrumbs
        // A new chat is the page "Ask" itself; a stored one stands below it by its title.
        crumbs={
          chatId === undefined
            ? [{ label: t("ai.chat.title") }]
            : [{ label: t("ai.chat.title"), link: { to: "/ask", search: {} } }, { label: title }]
        }
        extra={
          <span className="ask-top">
            {keepsChats && !showsChats ? (
              <IconButton
                icon="history"
                label={historyTitle}
                aria-haspopup="dialog"
                aria-expanded={historyOpen}
                onClick={() => setHistoryOpen(true)}
              />
            ) : null}
            {phone ? (
              <IconButton
                icon="plus"
                label={t("ai.chat.newChat")}
                onClick={() => void navigate({ to: "/ask", search: {} })}
              />
            ) : (
              <Link to="/ask" search={{}} className={buttonClass({ size: "small" })}>
                <Icon name="plus" />
                {t("ai.chat.newChat")}
              </Link>
            )}
          </span>
        }
      />
      <section className="ask" aria-label={t("ai.chat.conversation")} onKeyDown={onKey}>
        {failure !== null ? (
          <LoadFailedNotice text={t("ai.chat.loadError")} failure={failure} />
        ) : chatId !== undefined && stored.isPending && live === null ? (
          <Skeleton lines={6} />
        ) : empty ? (
          <AskStart
            orgId={orgId}
            sources={sources}
            loaded={loaded}
            context={context}
            onPick={suggest}
          />
        ) : (
          turns.map(({ place, question, askedAt, answer, seq, rating, running: writes }) => {
            const last = place === turns.length - 1;
            const text =
              question.withheld === true
                ? t("ai.chat.questionWithheld")
                : question.resultId === undefined
                  ? question.text
                  : t("ai.chat.edit.summarizeQuestion");
            const actions: AnswerActions | undefined =
              seq === undefined || chatId === undefined
                ? undefined
                : {
                    rating,
                    onRate: (value) => rate(seq, value),
                    onRunChanged: (callId, query) => runChanged(seq, callId, query),
                    onSummarize: summarize,
                  };
            return (
              <div
                key={place}
                ref={place === topIndex ? topRef : undefined}
                className={asked?.index === place ? "ask-turn is-asked" : "ask-turn"}
              >
                <div className="ask-question">
                  <h2
                    className={
                      question.withheld === true
                        ? "ask-question__text is-withheld"
                        : "ask-question__text"
                    }
                  >
                    {text}
                  </h2>
                  <time className="ask-question__time" dateTime={new Date(askedAt).toISOString()}>
                    {when.short(askedAt)}
                  </time>
                </div>
                {answer === undefined ? (
                  <p className="ask-quiet">{t("ai.chat.noAnswer")}</p>
                ) : (
                  <Answer
                    {...answer}
                    question={text}
                    running={writes}
                    busy={running}
                    rights={rights}
                    actions={actions}
                    followUps={last ? answer.followUps : undefined}
                    onFollowUp={suggest}
                    onAgain={
                      last && question.resultId === undefined && question.withheld !== true
                        ? () => ask(question.text)
                        : undefined
                    }
                    providerLink={providerLink}
                  />
                )}
              </div>
            );
          })
        )}
        <span ref={endRef} className="ask__end" />
        <p className="visually-hidden" role="status">
          {running
            ? t("ai.chat.working")
            : live !== null || asked !== null
              ? t("ai.chat.answerReady")
              : null}
        </p>
      </section>
      <Drawer
        title={historyTitle}
        open={historyOpen && !showsChats}
        onClose={() => setHistoryOpen(false)}
        footer={<ChatListFoot orgId={orgId} />}
      >
        <ChatList orgId={orgId} current={chatId} onOpen={() => setHistoryOpen(false)} />
      </Drawer>
      {notice.dialog}
    </Page>
  );
}
