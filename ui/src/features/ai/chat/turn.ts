import type { MessageKey } from "../../../i18n/i18n";
import type {
  ChatError,
  ChatMessage,
  ChatProvider,
  Outcome,
  Question,
  ResultRecord,
  ToolCall,
  ToolRecord,
  Turn,
  Usage,
} from "./api";

/**
 * An answer as the chat shows it: its text and its tool calls in the order they came. A stored
 * answer has rounds (each the model's text, then the calls it made); a streamed one arrives as
 * text and calls in turn. Both become the same steps.
 */
export type Step = { kind: "text"; text: string } | { kind: "call"; call: ToolCall };

export function stepsOf(turn: Turn): Step[] {
  const steps: Step[] = [];
  for (const round of turn.rounds) {
    if (round.text.trim() !== "") {
      steps.push({ kind: "text", text: round.text });
    }
    for (const call of round.calls) {
      steps.push({ kind: "call", call });
    }
  }
  return steps;
}

export function addText(steps: readonly Step[], text: string): Step[] {
  const last = steps.at(-1);
  if (last?.kind === "text") {
    return [...steps.slice(0, -1), { kind: "text", text: last.text + text }];
  }
  return [...steps, { kind: "text", text }];
}

export function addCall(steps: readonly Step[], call: ToolCall): Step[] {
  return [...steps, { kind: "call", call }];
}

export function setRecord(steps: readonly Step[], id: string, record: ToolRecord): Step[] {
  return steps.map((step) =>
    step.kind === "call" && step.call.id === id
      ? { kind: "call", call: { ...step.call, record } }
      : step,
  );
}

/** The queries an answer ran: free queries and panels, which the header counts. */
export function queriesRun(steps: readonly Step[]): number {
  return steps.filter(
    (step) =>
      step.kind === "call" &&
      (step.call.name === "run_query" || step.call.name === "run_panel") &&
      step.call.record?.status === "ok",
  ).length;
}

/** All words of an answer, for Copy and for the screen reader. */
export function answerText(steps: readonly Step[]): string {
  return steps
    .filter((step): step is { kind: "text"; text: string } => step.kind === "text")
    .map((step) => step.text.trim())
    .join("\n\n");
}

const TOOL_LABELS: Record<string, MessageKey> = {
  list_datasources: "ai.chat.tool.list_datasources",
  get_schema: "ai.chat.tool.get_schema",
  run_query: "ai.chat.tool.run_query",
  find_panels: "ai.chat.tool.find_panels",
  run_panel: "ai.chat.tool.run_panel",
  propose_query: "ai.chat.tool.propose_query",
};

/** The catalog key that names what a tool did, or undefined for a tool this UI does not know. */
export function toolLabelKey(name: string): MessageKey | undefined {
  return Object.hasOwn(TOOL_LABELS, name) ? TOOL_LABELS[name] : undefined;
}

/** An answer being written: its steps so far and how far it got. */
export interface LiveAnswer {
  /** Counts the questions sent from the page. */
  run: number;
  /** The stored messages before this place belong to earlier questions. */
  from: number;
  question: Question;
  steps: Step[];
  provider?: ChatProvider | undefined;
  usage?: Usage | undefined;
  outcome?: Outcome | undefined;
  /** A failed answer's error body. */
  error?: ChatError | undefined;
  followUps?: string[] | undefined;
  phase: "waiting" | "streaming" | "done" | "stopped" | "error";
  /** When the question was sent. */
  at: number;
}

/** A question with its answer, as the conversation shows them one after the other. */
export interface Exchange {
  question: Question;
  askedAt: number;
  /** The stored answer; absent while it is written or when none came. */
  answer?: Extract<ChatMessage, { role: "assistant" }> | undefined;
}

/** The stored messages as questions with their answers. */
export function exchangesOf(messages: readonly ChatMessage[]): Exchange[] {
  const exchanges: Exchange[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      exchanges.push({ question: message.content, askedAt: message.createdAt });
    } else {
      const last = exchanges.at(-1);
      if (last !== undefined) {
        last.answer = message;
      }
    }
  }
  return exchanges;
}

const RUNS = new Set(["run_query", "run_panel"]);

/** What shows of a call: the newest result of a query the person changed, else the first. */
export function shownRecord(call: ToolCall, first = false): ToolRecord | undefined {
  return first ? call.record : (call.changed?.at(-1)?.record ?? call.record);
}

/** One result under an answer, with the call it came from. */
export interface ShownResult {
  call: ToolCall;
  record: ToolRecord;
  result: ResultRecord;
}

/**
 * The results an answer rests on, which stand under its words: those of its last query, or of
 * every panel it asked where it asked panels. Earlier queries stay in its steps.
 */
export function resultsOf(steps: readonly Step[], first = false): ShownResult[] {
  const calls = steps.flatMap((step) => {
    if (step.kind !== "call" || !RUNS.has(step.call.name)) {
      return [];
    }
    const record = shownRecord(step.call, first);
    const results = record?.status === "ok" ? (record.results ?? []) : [];
    const good = results.filter((result) => result.error === undefined && result.data);
    return record === undefined || good.length === 0
      ? []
      : [good.map((result) => ({ call: step.call, record, result }))];
  });
  const last = calls.at(-1);
  if (last?.[0]?.call.name === "run_panel") {
    return calls.filter((results) => results[0]?.call.name === "run_panel").flat();
  }
  return last ?? [];
}

/** The last query an answer asked, whatever became of it. */
export function lastAsked(steps: readonly Step[]): ToolCall | undefined {
  return steps
    .flatMap((step) => (step.kind === "call" && RUNS.has(step.call.name) ? [step.call] : []))
    .at(-1);
}

/** The last query of an answer that ran or was proposed: what its actions work on. */
export function lastQuery(steps: readonly Step[], first = false) {
  for (const step of [...steps].reverse()) {
    if (
      step.kind !== "call" ||
      (step.call.name !== "run_query" && step.call.name !== "propose_query")
    ) {
      continue;
    }
    const record = shownRecord(step.call, first);
    if (record?.status === "ok" && record.query !== undefined && record.datasource !== undefined) {
      return { call: step.call, record, datasource: record.datasource, query: record.query };
    }
  }
  return undefined;
}

/** The query text a record ran or proposes, as Copy takes it: the text, else its JSON. */
export function queryText(query: unknown): string {
  if (query !== null && typeof query === "object") {
    for (const key of ["sql", "expr", "cypher", "gsql", "lucene", "aql", "gremlin", "sqlpp"]) {
      const text = (query as Record<string, unknown>)[key];
      if (typeof text === "string") {
        return text;
      }
    }
    return JSON.stringify(query, null, 2);
  }
  return typeof query === "string" ? query : "";
}

/** Days until `expiresAt`, rounded up; 0 when it is today or past. */
export function daysLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / (24 * 3600 * 1000)));
}
