import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { useI18n } from "../../../i18n/i18n";
import { AI_STATUS_QUERY_KEY } from "../api";
import {
  type AskBody,
  type AskHandlers,
  CHATS_KEY,
  type ChatMessage,
  chatQuery,
  type Question,
} from "./api";
import { keptOf, placeOf, sendQuestion } from "./asking";
import type { ChatContext } from "./ContextButton";
import type { SourceChoice } from "./sources";
import { addCall, addText, type Exchange, exchangesOf, type LiveAnswer, setRecord } from "./turn";

const NO_MESSAGES: readonly ChatMessage[] = [];

/** A question that was not asked: the server refused it, it was stopped, or nothing was chosen. */
export interface Refusal {
  /** Absent when it was only stopped. */
  error?: unknown;
  /** Why it was not even sent, in words. */
  reason?: string | undefined;
  /** Asked again on request; absent when it is back in the field. */
  question?: string | undefined;
}

export interface Conversation {
  /** The stored questions with their answers. */
  exchanges: readonly Exchange[];
  /** Those sent from this page whose answer is not stored yet, oldest first. */
  lives: readonly LiveAnswer[];
  /** An answer is being written. */
  running: boolean;
  /** The place of the question asked last, which the page brings to the top. */
  asked: { index: number; run: number } | null;
  refusal: Refusal | null;
  refuse: (refusal: Refusal | null) => void;
  /** The server deleted the chat meanwhile (its retention, another window): a new one began. */
  lost: boolean;
  /** Asks a question, or for the summary of a changed result. */
  ask: (question: string, resultId?: string) => void;
  stop: () => void;
}

/**
 * The questions and answers of one chat: the stored ones, and those asked here until the server
 * has stored their answers. Each question looks after itself alone, so one that is stopped and
 * still settles does not touch the one asked after it.
 */
export function useConversation({
  orgId,
  chatId,
  stored,
  choice,
  context,
  onMade,
  takeBack,
}: {
  orgId: string;
  chatId: string | undefined;
  /** The stored messages of the chat. */
  stored: readonly ChatMessage[] | undefined;
  choice: SourceChoice;
  /** The dashboard asked about. */
  context: ChatContext | null;
  /** A new chat got its first answer: it has an address now. */
  onMade: (chatId: string) => void;
  /** Puts a question back into the field; false where another text stands there by now. */
  takeBack: (question: string) => boolean;
}): Conversation {
  const { language } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [lives, setLives] = useState<readonly LiveAnswer[]>([]);
  const [asked, setAsked] = useState<Conversation["asked"]>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The chat that is gone; what it held is no longer shown.
  const [lostId, setLostId] = useState<string | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const runs = useRef(0);
  // A chat created for a question that was then refused or stopped, used for the next try.
  const created = useRef<string | undefined>(undefined);

  // Leaving the page stops the answer, and what settles it afterwards changes nothing anymore.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  const gone = lostId !== undefined && lostId === chatId;
  const messages = gone ? NO_MESSAGES : (stored ?? NO_MESSAGES);
  const [first] = lives;
  // The stored messages before the first question that shows its own answer still.
  const own = first === undefined ? -1 : placeOf(messages, first.question, first.from);
  const count = own < 0 ? messages.length : own;
  // Kept while an answer is written: the turns above it are not drawn again with each word.
  const exchanges = useMemo(() => exchangesOf(messages.slice(0, count)), [messages, count]);
  const running = lives.some((live) => live.phase === "waiting" || live.phase === "streaming");

  function change(run: number, to: (live: LiveAnswer) => LiveAnswer) {
    setLives((all) => all.map((live) => (live.run === run ? to(live) : live)));
  }

  /** The question did not stay with the server: it goes back to the person. */
  function giveBack(run: number, question: Question, error?: unknown) {
    setLives((all) => all.filter((live) => live.run !== run));
    setAsked((now) => (now?.run === run ? null : now));
    if (question.resultId !== undefined) {
      setRefusal(error === undefined ? null : { error });
    } else if (takeBack(question.text)) {
      setRefusal(error === undefined ? null : { error });
    } else {
      setRefusal({ error, question: question.text });
    }
    if (isApiError(error, "conflict")) {
      void queryClient.invalidateQueries({ queryKey: [AI_STATUS_QUERY_KEY, orgId] });
    }
  }

  async function run(question: Question, body: AskBody) {
    runs.current += 1;
    const id = runs.current;
    const controller = new AbortController();
    abort.current = controller;
    const from = messages.length;
    setRefusal(null);
    if (!gone) {
      setLostId(undefined);
    }
    setAsked({ index: exchanges.length + lives.length, run: id });
    setLives((all) => [
      ...all,
      { run: id, from, question, steps: [], phase: "waiting", at: Date.now() },
    ]);
    const handlers: AskHandlers = {
      onMeta: ({ provider }) => change(id, (live) => ({ ...live, provider })),
      onText: (part) =>
        change(id, (live) => ({
          ...live,
          phase: "streaming",
          steps: addText(live.steps, part),
        })),
      onTool: (call) =>
        change(id, (live) => ({
          ...live,
          phase: "streaming",
          steps: addCall(live.steps, call),
        })),
      onToolResult: (callId, record) =>
        change(id, (live) => ({ ...live, steps: setRecord(live.steps, callId, record) })),
      onDone: (done) =>
        change(id, (live) => ({
          ...live,
          phase: done.outcome === "failed" ? "error" : "done",
          usage: done.usage,
          outcome: done.outcome,
          error: done.error ?? live.error,
          followUps: done.followUps,
        })),
      onError: (error) =>
        change(id, (live) => ({ ...live, phase: "error", outcome: "failed", error })),
    };
    let start = from;
    const sent = await sendQuestion({
      orgId,
      chatId: gone ? created.current : (chatId ?? created.current),
      body,
      create: choice.create,
      signal: controller.signal,
      handlers,
      onChat: (made) => {
        created.current = made;
      },
      onLost: () => {
        start = 0;
        setLostId(chatId);
        setLives((all) =>
          all.filter((live) => live.run === id).map((live) => ({ ...live, from: 0 })),
        );
        setAsked({ index: 0, run: id });
      },
    });
    if (sent.outcome === "refused") {
      giveBack(id, question, sent.error);
      return;
    }
    if (sent.outcome === "unsent") {
      giveBack(id, question);
      return;
    }
    if (sent.outcome === "stopped") {
      change(id, (live) => ({ ...live, phase: "stopped", outcome: "stopped" }));
    } else if (sent.outcome === "broken") {
      change(id, (live) => ({ ...live, phase: "error", outcome: "failed" }));
    }
    void queryClient.invalidateQueries({ queryKey: [AI_STATUS_QUERY_KEY, orgId] });
    void queryClient.invalidateQueries({ queryKey: [CHATS_KEY, orgId, "list"] });
    const kept = await keptOf({
      load: () => queryClient.fetchQuery({ ...chatQuery(orgId, sent.chatId), staleTime: 0 }),
      question,
      from: start,
      waits: sent.outcome === "stopped",
      wanted: () => mounted.current,
    });
    if (!mounted.current) {
      // The person went elsewhere meanwhile; the page does not take them back.
      return;
    }
    if (kept?.what === "nothing" && sent.outcome === "stopped") {
      giveBack(id, question);
      return;
    }
    if (sent.chatId !== chatId) {
      onMade(sent.chatId);
      void navigate({
        to: "/ask",
        search: { chat: sent.chatId },
        replace: true,
        resetScroll: false,
      });
    }
    if (kept?.what === "answer") {
      // The stored answer takes the place of the one that was written, in the same elements. A
      // question asked since stands behind it.
      const { end } = kept;
      setLives((all) =>
        all
          .filter((live) => live.run !== id)
          .map((live) => ({ ...live, from: Math.max(live.from, end) })),
      );
    }
  }

  return {
    exchanges,
    lives,
    running,
    asked,
    refusal,
    refuse: setRefusal,
    lost: lostId !== undefined,
    ask: (text, resultId) => {
      const about = context === null ? {} : { dashboard: context };
      void run(
        { text, ...(resultId === undefined ? {} : { resultId }), ...about },
        resultId === undefined
          ? {
              text,
              datasourceIds: choice.send === undefined ? undefined : [...choice.send],
              language,
              dashboardId: context?.id,
            }
          : { resultId, language },
      );
    },
    stop: () => abort.current?.abort(),
  };
}
