import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type KeyboardEvent, type MouseEvent, useRef, useState } from "react";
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
import { providerFor, useAiNotice } from "../AiNotice";
import { aiLimitReason } from "../calls";
import { aiErrorText, aiReasonText } from "../reasons";
import { useAiStatusFor } from "../useAiStatus";
import { AnswerSources } from "./AnswerSources";
import { AskComposer } from "./AskComposer";
import { AskStart } from "./AskStart";
import { AskTurn, type TurnActions } from "./AskTurn";
import { chatQuery, chatsQuery, type Feedback, rateAnswer, runChangedQuery } from "./api";
import { ChatList, ChatListFoot } from "./ChatList";
import type { ChatContext } from "./ContextButton";
import { usePlaceInView, useReadingPlace, useWindowFrom } from "./reading";
import type { SourceRights } from "./rights";
import { choiceOf, useAskSources } from "./sources";
import { stepsOf } from "./turn";
import { useConversation } from "./useConversation";
import "./ask.css";

/** From this width on the chats stand beside the conversation. */
const CHATS_FROM_REM = 112;
/** From here on the sources as well: words and a result of 50rem keep their room beside both. */
const SOURCES_FROM_REM = 157;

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
      onNew={() => {
        setMade(undefined);
        setPage((now) => ({ ...now, count: now.count + 1 }));
      }}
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

function AskChat({
  orgId,
  address,
  made,
  onMade,
  onNew,
  start,
}: {
  orgId: string;
  /** The chat in the address. */
  address: string | undefined;
  /** The chat this page made, which shows before its address is there. */
  made: string | undefined;
  onMade: (chatId: string) => void;
  /** Starts over, also where the address stays the same. */
  onNew: () => void;
  start: ChatStart;
}) {
  const chatId = made ?? address;
  const { t } = useI18n();
  useDocumentTitle("ai.chat.title");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const permissions = useOrgPermissions();
  const { status } = useAiStatusFor(orgId);
  const notice = useAiNotice(orgId);
  const { sources, state: sourcesState, retry: retrySources } = useAskSources(orgId);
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
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const phone = usePhone();

  const choice = choiceOf({
    sources,
    state: sourcesState,
    picked,
    stored: chatId === undefined ? [] : stored.data?.datasourceIds,
    isNew: chatId === undefined,
  });
  const lastAsked = stored.data?.messages.findLast((message) => message.role === "user");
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
  const talk = useConversation({
    orgId,
    chatId,
    stored: stored.data?.messages,
    choice,
    context,
    onMade,
    takeBack: (question) => {
      // Never over what the person wrote there meanwhile.
      if (fieldRef.current?.value.trim() !== "") {
        return false;
      }
      setDraft((current) => (current.trim() === "" ? question : current));
      return true;
    },
  });
  const { exchanges, lives, running, asked, refusal } = talk;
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

  const turns = exchanges.length + lives.length;
  const places = Array.from({ length: turns }, (_, place) => place);
  const topIndex = asked?.index ?? exchanges.length - 1;
  const { topRef, endRef, endAway, toEnd } = useReadingPlace(
    asked !== null
      ? `asked:${asked.run}`
      : // A chat that is opened starts at its last question; a single one starts at the top.
        exchanges.length > 1
        ? "opened"
        : undefined,
  );
  const [list, setList] = useState<HTMLElement | null>(null);
  const inView = usePlaceInView(list, turns, showsSources);

  /** Why no question can go out now, as far as its sources are concerned. */
  const blockedText =
    choice.blocked === undefined
      ? undefined
      : stored.isError && stored.data === undefined
        ? t("ai.chat.loadError")
        : t(
            choice.blocked === "none"
              ? "ai.chat.chooseSource"
              : choice.blocked === "failed"
                ? "ai.chat.sourcesFailed"
                : "ai.chat.sourcesLoading",
          );

  function ask(text: string) {
    const question = text.trim();
    if (question === "" || running || limit !== undefined) {
      return;
    }
    if (blockedText !== undefined) {
      talk.refuse({ reason: blockedText, question });
      return;
    }
    notice.guard("chat", () => {
      // Only what was asked leaves the field.
      setDraft((current) => (current.trim() === question ? "" : current));
      talk.ask(question);
    });
  }

  /** "Summarize again": the next message is about the result of a changed query. */
  function summarize(resultId: string) {
    if (!running && limit === undefined) {
      notice.guard("chat", () => talk.ask(t("ai.chat.edit.summarizeQuestion"), resultId));
    }
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (isComposingKey(event) || event.defaultPrevented) {
      return;
    }
    if (event.key === "Escape" && running) {
      event.preventDefault();
      talk.stop();
    }
  }

  /**
   * Puts a suggested question into the field, to be read and changed before it is sent; after what
   * stands there already.
   */
  function suggest(question: string) {
    setDraft((current) =>
      current.trim() === "" || current.trim() === question
        ? question
        : `${current.trimEnd()}\n${question}`,
    );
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
  const empty = turns === 0;
  const failure = chatId !== undefined && lives.length === 0 ? loadFailure(stored) : null;
  const actions: TurnActions = { rate, runChanged, summarize, again: ask, suggest };
  const stepsAt = (place: number) => {
    const answer = exchanges[place]?.answer;
    return answer === undefined
      ? (lives[place - exchanges.length]?.steps ?? [])
      : stepsOf(answer.content);
  };
  // The column stays while one reads on, so it is there for every answer once one asked a source.
  const askedSources =
    showsSources &&
    places.some((place) => stepsAt(place).some((step) => step.kind === "call"));
  const outcome = (lives.at(-1) ?? exchanges.at(-1)?.answer?.content)?.outcome;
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
        askedSources ? (
          <AnswerSources
            steps={stepsAt(Math.min(inView ?? turns - 1, turns - 1))}
            kindOf={(id) => sources.find((source) => source.id === id)?.kind}
          />
        ) : undefined
      }
      footer={
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere beside the field stops the answer, as in the conversation.
        <div className="ask-foot" onKeyDown={onKey}>
          <FloatingAction
            placement="line"
            icon="arrowDown"
            label={t(running ? "ai.chat.toNew" : "ai.chat.toEnd")}
            visible={endAway && !empty}
            onClick={toEnd}
            focusAfter={fieldRef}
          />
          {talk.lost ? <Notice>{t("ai.chat.lostChat")}</Notice> : null}
          {choice.blocked === "failed" && refusal === null ? (
            <Notice
              tone="warning"
              actions={
                <Button size="small" onClick={retrySources}>
                  {t("common.retry")}
                </Button>
              }
            >
              {blockedText}
            </Notice>
          ) : null}
          {refusal === null ? null : (
            <Notice
              tone="danger"
              role="alert"
              actions={
                refusal.question === undefined ? undefined : (
                  <Button
                    size="small"
                    onClick={() => {
                      if (choice.blocked === "failed") {
                        retrySources();
                      }
                      ask(refusal.question ?? "");
                    }}
                  >
                    {t("ai.chat.askAgain")}
                  </Button>
                )
              }
            >
              {refusal.question === undefined ? null : (
                <p>{t("ai.chat.notAsked", { question: refusal.question })}</p>
              )}
              {refusal.reason === undefined ? null : <p>{refusal.reason}</p>}
              {refusal.error === undefined ? null : (
                <p>{aiErrorText(t, refusal.error) ?? t("ai.call.error.generic")}</p>
              )}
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
            onStop={talk.stop}
            blocked={limitText ?? blockedText}
            sources={sources}
            chosen={choice.chosen}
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
                onClick={() => {
                  if (address === undefined) {
                    onNew();
                  }
                  void navigate({ to: "/ask", search: {} });
                }}
              />
            ) : (
              <Link
                to="/ask"
                search={{}}
                className={buttonClass({ size: "small" })}
                onClick={(event: MouseEvent) => {
                  // The address may be this one already. In another tab this page stays as it is.
                  if (
                    address === undefined &&
                    !(event.ctrlKey || event.metaKey || event.shiftKey)
                  ) {
                    onNew();
                  }
                }}
              >
                <Icon name="plus" />
                {t("ai.chat.newChat")}
              </Link>
            )}
          </span>
        }
      />
      <section
        ref={setList}
        className="ask"
        aria-label={t("ai.chat.conversation")}
        onKeyDown={onKey}
      >
        {failure !== null ? (
          <LoadFailedNotice text={t("ai.chat.loadError")} failure={failure} />
        ) : chatId !== undefined && stored.isPending && lives.length === 0 ? (
          <Skeleton lines={6} />
        ) : empty ? (
          <AskStart
            orgId={orgId}
            sources={sources}
            loaded={sourcesState === "ready"}
            recent={!showsChats && !phone}
            context={context}
            onPick={suggest}
          />
        ) : (
          places.map((place) => {
            const exchange = exchanges[place];
            const live = lives[place - exchanges.length];
            const question = (exchange ?? live)?.question;
            return question === undefined ? null : (
              <AskTurn
                // A turn keeps its place, and its elements when its stored answer takes over.
                key={place}
                place={place}
                question={question}
                askedAt={exchange?.askedAt ?? live?.at ?? 0}
                stored={exchange?.answer}
                live={live}
                last={place === turns - 1}
                top={asked?.index === place}
                topRef={place === topIndex ? topRef : undefined}
                busy={running}
                rights={rights}
                actions={actions}
                providerLink={providerLink}
              />
            );
          })
        )}
        <span ref={endRef} className="ask__end" />
        <p className="visually-hidden" role="status">
          {running
            ? t("ai.chat.working")
            : asked === null
              ? null
              : t(
                  outcome === "failed"
                    ? "ai.chat.answerFailed"
                    : outcome === "stopped"
                      ? "ai.chat.answerStopped"
                      : "ai.chat.answerReady",
                )}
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
