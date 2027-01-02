import { isApiError } from "../../../api/client";
import { errorReason } from "../../datasources/reasons";
import {
  type AskBody,
  type AskHandlers,
  type ChatMessage,
  type ChatView,
  createChat,
  fetchChat,
  type Question,
  streamAsk,
} from "./api";

/** How often, and how far apart, the page asks again while the server still stores an answer. */
const ATTEMPTS = 8;
const WAIT_MS = 250;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** What became of a question that was sent. */
export type Sent =
  /** It went out: answered in full, stopped, or broken off after it had begun. */
  | { outcome: "answered" | "stopped" | "broken"; chatId: string }
  /** The server refused it and stored nothing. */
  | { outcome: "refused"; error: unknown }
  /** Stopped before it went out. */
  | { outcome: "unsent" };

/** Whether the chat itself is gone. A question is "not found" as well for its dashboard or source. */
async function isGone(orgId: string, chatId: string): Promise<boolean> {
  try {
    await fetchChat(orgId, chatId);
    return false;
  } catch (error) {
    return isApiError(error, "not_found");
  }
}

/**
 * Sends a question and hands its answer on as it comes. It begins a chat where there is none, or
 * where the server deleted the one it was meant for, and waits for an answer before it that is
 * still being stored. Never throws.
 */
export async function sendQuestion({
  orgId,
  chatId: known,
  body: first,
  create,
  signal,
  handlers,
  onChat,
  onLost,
}: {
  orgId: string;
  /** The chat it belongs to; absent for a new one. */
  chatId: string | undefined;
  body: AskBody;
  /** The sources a new chat begins with; without them none is begun. */
  create: readonly string[] | undefined;
  signal: AbortSignal;
  handlers: AskHandlers;
  /** A chat was created for it. */
  onChat: (chatId: string) => void;
  /** Its chat is gone: the question begins a new one. */
  onLost: () => void;
}): Promise<Sent> {
  let chatId = known;
  let body = first;
  let began = false;
  const begin = async (sources: readonly string[]) => {
    const chat = await createChat(orgId, [...sources]);
    onChat(chat.id);
    return chat.id;
  };
  try {
    if (chatId === undefined) {
      chatId = await begin(create ?? []);
    }
    for (let attempt = 1; !signal.aborted; attempt++) {
      try {
        await streamAsk(
          orgId,
          chatId,
          body,
          {
            ...handlers,
            onMeta: (meta) => {
              began = true;
              handlers.onMeta(meta);
            },
          },
          signal,
        );
        return { outcome: "answered", chatId };
      } catch (error) {
        if (signal.aborted) {
          // It may have reached the server or not: the stored chat knows.
          return { outcome: "stopped", chatId };
        }
        if (began) {
          return { outcome: "broken", chatId };
        }
        if (
          isApiError(error, "not_found") &&
          chatId === known &&
          body.resultId === undefined &&
          create !== undefined &&
          (await isGone(orgId, chatId))
        ) {
          chatId = await begin(create);
          body = { ...body, datasourceIds: [...create] };
          onLost();
        } else if (errorReason(error)?.reason === "ai.chat_busy" && attempt < ATTEMPTS) {
          await wait(WAIT_MS);
        } else {
          return { outcome: "refused", error };
        }
      }
    }
    return { outcome: "unsent" };
  } catch (error) {
    return signal.aborted ? { outcome: "unsent" } : { outcome: "refused", error };
  }
}

/** Where a question stands among the stored messages from `from` on; -1 when it is not there. */
export function placeOf(messages: readonly ChatMessage[], question: Question, from: number) {
  return messages.findIndex(
    (message, index) =>
      index >= from &&
      message.role === "user" &&
      message.content.resultId === question.resultId &&
      (question.resultId !== undefined ||
        message.content.withheld === true ||
        message.content.text === question.text),
  );
}

/** What the stored chat holds of a question: its answer, only the question, or nothing. */
export type Kept = { what: "answer" | "question"; end: number } | { what: "nothing" };

/**
 * Looks for a question in the stored chat. A stopped answer is stored a moment after the request
 * closed: with `waits` it asks a few times, so the page shows it and the next question does not
 * find the chat still answering. `undefined` when the chat could not be loaded.
 */
export async function keptOf({
  load,
  question,
  from,
  waits,
  wanted,
}: {
  load: () => Promise<ChatView>;
  question: Question;
  from: number;
  waits: boolean;
  /** Whether anybody still wants to know. */
  wanted: () => boolean;
}): Promise<Kept | undefined> {
  for (let attempt = 1; ; attempt++) {
    let messages: readonly ChatMessage[];
    try {
      messages = (await load()).messages;
    } catch {
      // The page shows what it has; the next visit loads the chat again.
      return undefined;
    }
    const place = placeOf(messages, question, from);
    if (place >= 0 && messages[place + 1]?.role === "assistant") {
      return { what: "answer", end: place + 2 };
    }
    if (!waits || attempt >= ATTEMPTS || !wanted()) {
      return place < 0 ? { what: "nothing" } : { what: "question", end: place + 1 };
    }
    await wait(WAIT_MS);
  }
}
