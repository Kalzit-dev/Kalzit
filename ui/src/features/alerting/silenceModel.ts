import { useEffect, useState } from "react";
import type { MessageKey, Translate } from "../../i18n/i18n";
import { fromWall } from "../../lib/zonedTime";
import type { Matcher, MatcherOp } from "./api";
import { FIELD_LABEL, labelNameValid } from "./ruleModel";

/** The limits of a silence the server checks too (docs/api/alerting.md). */
export const MAX_MATCHERS = 20;
export const MAX_DAYS = 90;
export const MAX_COMMENT = 500;

const OP_TEXT: Record<MatcherOp, string> = { "=": "=", "!=": "≠", "=~": "=~" };

/** A matcher as written in the list: `team=lager`, `instance=~lager-api-[23]`. */
export function matcherText(matcher: Matcher): string {
  return `${matcher.label}${OP_TEXT[matcher.op]}${matcher.value}`;
}

/** The comparisons with their words (board Redesign089, frame 14): "= gleich", "≠ ungleich". */
export const MATCHER_OPS: readonly { op: MatcherOp; key: MessageKey }[] = [
  { op: "=", key: "alerting.silences.op.eq" },
  { op: "!=", key: "alerting.silences.op.ne" },
  { op: "=~", key: "alerting.silences.op.re" },
];

/** What the dialog starts with. */
export interface DialogStart {
  matchers: Matcher[];
  /** The instance the conditions come from, as `key=value` text. */
  from?: string | undefined;
  /** The name of the rule whose instance was asked for and is not there any more. */
  goneFrom?: string | undefined;
  /** It is not shown because its data is hidden from the person: it may well exist. */
  hidden?: boolean | undefined;
}

/** `name=value` pairs from an address (a routed group's "Stummschalten") as equality matchers,
 * at most [`MAX_MATCHERS`]; the value may itself hold "=". */
export function labelMatchers(pairs: readonly string[]): Matcher[] {
  return pairs.slice(0, MAX_MATCHERS).map((pair) => {
    const at = pair.indexOf("=");
    return { label: pair.slice(0, at), op: "=", value: pair.slice(at + 1) };
  });
}

export const DURATIONS = [
  { value: "3600", key: "alerting.silences.duration.hour" },
  { value: "14400", key: "alerting.silences.duration.hours4" },
  { value: "86400", key: "alerting.silences.duration.day" },
  { value: "until", key: "alerting.silences.duration.until" },
] as const;

/** How long typing pauses before the affected instances are asked for. */
export const PREVIEW_DELAY_MS = 300;

/** The value after it stopped changing for a moment, so typing does not ask on every key. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * The current time, new every minute: the dialog's "Von jetzt … bis …" stays true while it is
 * open, and the relative durations count from the moment of saving (`silenceEndsAt`).
 */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * When a new silence ends: a relative duration ("3600") counts from `from`, the moment of saving;
 * "until" is the typed end (NaN when empty).
 */
export function silenceEndsAt(duration: string, until: number, from: number): number {
  return duration === "until" ? until : from + Number(duration) * 1000;
}

/** A datetime-local value in the person's time zone, as Unix milliseconds (NaN when empty). */
export function inputTime(text: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text);
  if (match === null) return Number.NaN;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return fromWall({ year, month, day, hour, minute, second: 0, millisecond: 0 });
}

function regexValid(value: string): boolean {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a matcher cannot be sent: a label name as for rules, or one of the two only the server
 * gives (`alertname`, and the field name of a table's column), and a valid pattern.
 */
export function matcherProblem(matcher: Matcher): boolean {
  const name = matcher.label.trim();
  return (
    !(name === "alertname" || name === FIELD_LABEL || labelNameValid(name)) ||
    (matcher.op === "=~" && !regexValid(matcher.value))
  );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A span as short as the list's second line needs it (board Redesign089, frame 14): whole days
 * from a day on, otherwise hours and minutes ("2 h 10 min", "45 min"), at least a minute. Days
 * come back as a count, since German bends the word after "noch" and "in" differently.
 */
export function spanParts(ms: number): { days: number } | { hours: number; minutes: number } {
  const span = Math.max(MINUTE, ms);
  if (span >= DAY) {
    return { days: Math.floor(span / DAY) };
  }
  const minutes = Math.floor(span / MINUTE);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** "noch 2 h 10 min", "noch 3 Tage": how long an active silence still holds. */
export function leftText(t: Translate, ms: number): string {
  const parts = spanParts(ms);
  if ("days" in parts) {
    return parts.days === 1
      ? t("alerting.silences.leftDay")
      : t("alerting.silences.leftDays", { count: parts.days });
  }
  return t("alerting.silences.left", { duration: hoursMinutes(t, parts) });
}

/** "beginnt in 4 Tagen", "beginnt in 45 min": when a planned silence starts. */
export function startsInText(t: Translate, ms: number): string {
  const parts = spanParts(ms);
  if ("days" in parts) {
    return parts.days === 1
      ? t("alerting.silences.startsInDay")
      : t("alerting.silences.startsInDays", { count: parts.days });
  }
  return t("alerting.silences.startsIn", { duration: hoursMinutes(t, parts) });
}

function hoursMinutes(t: Translate, parts: { hours: number; minutes: number }): string {
  if (parts.hours === 0) return t("alerting.silences.span.m", { m: parts.minutes });
  if (parts.minutes === 0) return t("alerting.silences.span.h", { h: parts.hours });
  return t("alerting.silences.span.hm", { h: parts.hours, m: parts.minutes });
}
