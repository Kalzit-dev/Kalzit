import type { Ref } from "react";
import { useI18n } from "../../../i18n/i18n";
import { Answer } from "./Answer";
import type { ChatMessage, Feedback, Question } from "./api";
import type { SourceRights } from "./rights";
import { type LiveAnswer, stepsOf } from "./turn";
import { useWhen } from "./when";
import "./ask.css";

/** What a person can do with the answers of the chat, by the number of the stored message. */
export interface TurnActions {
  rate: (seq: number, rating: Feedback | null) => void;
  /** Runs the changed query of a call; a refusal throws. */
  runChanged: (seq: number, callId: string, query: unknown) => Promise<void>;
  summarize: (resultId: string) => void;
  again: (question: string) => void;
  suggest: (question: string) => void;
}

/**
 * One question with its answer, stored or still written. It gets the stored message itself, so a
 * key in the composer or a word of the answer below it draws nothing here again; and it keeps its
 * elements when the stored answer takes the place of the one that was written.
 */
export function AskTurn({
  place,
  question,
  askedAt,
  stored,
  live,
  last,
  top,
  topRef,
  busy,
  rights,
  actions,
  providerLink,
}: {
  place: number;
  question: Question;
  askedAt: number;
  stored?: Extract<ChatMessage, { role: "assistant" }> | undefined;
  live?: LiveAnswer | undefined;
  /** The last one of the chat: it offers questions to go on with. */
  last: boolean;
  /** It was asked last from this page and gets the room to reach the top of the window. */
  top: boolean;
  topRef: Ref<HTMLDivElement> | undefined;
  /** Another answer is being written. */
  busy: boolean;
  rights: SourceRights;
  actions: TurnActions;
  providerLink: { to: "server" | "org" } | undefined;
}) {
  const { t } = useI18n();
  const when = useWhen();
  const withheld = question.withheld === true;
  const text = withheld
    ? t("ai.chat.questionWithheld")
    : question.resultId === undefined
      ? question.text
      : t("ai.chat.edit.summarizeQuestion");
  const running = live !== undefined && (live.phase === "waiting" || live.phase === "streaming");
  const answer =
    live !== undefined
      ? { ...live, withheld: false, textOfFirstQuery: false }
      : stored === undefined
        ? undefined
        : { ...stored.content, steps: stepsOf(stored.content) };
  return (
    <div ref={topRef} data-place={place} className={top ? "ask-turn is-asked" : "ask-turn"}>
      <div className="ask-question">
        <h2 className={withheld ? "ask-question__text is-withheld" : "ask-question__text"}>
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
          question={text}
          steps={answer.steps}
          provider={answer.provider}
          usage={answer.usage}
          outcome={answer.outcome}
          error={answer.error}
          withheld={answer.withheld}
          textOfFirstQuery={answer.textOfFirstQuery}
          running={running}
          busy={busy}
          rights={rights}
          actions={
            stored === undefined
              ? undefined
              : {
                  rating: stored.feedback,
                  onRate: (rating) => actions.rate(stored.seq, rating),
                  onRunChanged: (callId, query) => actions.runChanged(stored.seq, callId, query),
                  onSummarize: actions.summarize,
                }
          }
          followUps={last ? answer.followUps : undefined}
          onFollowUp={actions.suggest}
          onAgain={
            last && question.resultId === undefined && !withheld
              ? () => actions.again(question.text)
              : undefined
          }
          providerLink={providerLink}
        />
      )}
    </div>
  );
}
