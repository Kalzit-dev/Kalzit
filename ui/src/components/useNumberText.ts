import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  useLayoutEffect,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";
import { useSettled } from "../lib/useSettled";

export interface NumberTextOptions {
  /** The number that counts now; undefined for an empty field. */
  value: number | undefined;
  /** Called with a number within the limits, or undefined when the field was emptied. */
  onChange: (value: number | undefined) => void;
  min?: number | undefined;
  max?: number | undefined;
  /** Takes whole numbers only; a fraction is rounded. */
  whole?: boolean;
  /** It cannot be empty: left empty, the number it had before comes back. */
  required?: boolean;
  /** Numbers that change another field too: they count only once the field is left. */
  waits?: ((value: number) => boolean) | undefined;
}

/** What is being typed, and the number that counted before. */
interface Draft {
  text: string;
  before: number | undefined;
  /** The number last passed on, for a parent that hands it back a moment later. */
  sent: number | undefined;
}

/** How long the limits wait before they are read out, so the digits on the way say nothing. */
const SAY_AFTER_MS = 600;

const drafts = new Set<() => void>();

/**
 * Takes what stands in a number field as if the field were left, and draws the page with it. For
 * a shortcut that saves while the field keeps the focus.
 */
export function settleNumberDrafts(): void {
  if (drafts.size === 0) return;
  flushSync(() => {
    for (const settle of [...drafts]) settle();
  });
}

/**
 * The text of a number field (`type="number"`) whose number counts while it is typed. What is
 * typed stays as it is until the field is left or Enter is pressed; then the field shows the
 * number that counts, also one changed from outside. A number outside the limits counts as the
 * nearest one that is allowed, and `note` says the limits (`said`: the same for a polite live
 * region, with what the field was set to). For a field whose number counts only
 * once it is left, take `NumberInput`.
 */
export function useNumberText({
  value,
  onChange,
  min,
  max,
  whole = false,
  required = false,
  waits,
}: NumberTextOptions) {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState<Draft | null>(null);
  // The limit a number was set to when the field was left: the limits stay on show with it.
  const [limited, setLimited] = useState<number | null>(null);

  // The value a draft was first drawn with: the answer to its own number. Another one that comes
  // later was set elsewhere (an undo, a reset) and ends the draft.
  const [known, setKnown] = useState({ draft, value });
  if (known.draft !== draft || known.value !== value) {
    setKnown({ draft, value });
    if (draft !== null && known.draft === draft && value !== draft.sent) setDraft(null);
  }

  const allowed = (typed: number) =>
    Math.min(
      Math.max(whole ? Math.round(typed) : typed, min ?? Number.NEGATIVE_INFINITY),
      max ?? Number.POSITIVE_INFINITY,
    );
  const isOutside = (typed: number) =>
    (min !== undefined && typed < min) || (max !== undefined && typed > max);
  const report = (next: number | undefined) => {
    if (next !== value) onChange(next);
  };

  const typed = draft === null || draft.text.trim() === "" ? null : Number(draft.text);
  const outside = typed !== null && isOutside(typed);

  const settle = () => {
    if (draft === null) return;
    setDraft(null);
    if (typed === null) return;
    const next = allowed(typed);
    setLimited(outside ? next : null);
    report(next);
  };

  useLayoutEffect(() => {
    if (draft === null) return;
    drafts.add(settle);
    return () => {
      drafts.delete(settle);
    };
  });

  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 10 });
  const limits =
    min !== undefined && max !== undefined
      ? t("common.number.range", { min: number.format(min), max: number.format(max) })
      : min !== undefined
        ? t("common.number.atLeast", { min: number.format(min) })
        : max !== undefined
          ? t("common.number.atMost", { max: number.format(max) })
          : undefined;
  const atLimit = draft === null && limited !== null && limited === value;
  const note = outside || atLimit ? limits : undefined;
  const said =
    note !== undefined && atLimit
      ? t("common.number.set", { value: number.format(limited ?? 0), limits: note })
      : (note ?? "");

  return {
    /** What a polite live region next to the field says: the limits, or what it was set to. */
    said: useSettled(said, SAY_AFTER_MS),
    /** The limits, while the typed number is outside them or was just set to one of them. */
    note,
    /** For the `Input`. */
    input: {
      type: "number" as const,
      min,
      max,
      value: draft?.text ?? (value === undefined ? "" : String(value)),
      "aria-invalid": outside ? (true as const) : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const text = input.value;
        const before = draft === null ? value : draft.before;
        setLimited(null);
        const pass = (next: number | undefined) => {
          setDraft({ text, before, sent: next });
          report(next);
        };
        // "-" or "1e" on the way to a number: the browser gives no text for it.
        if (input.validity.badInput) {
          pass(value);
          return;
        }
        if (text.trim() === "") {
          pass(required ? before : undefined);
          return;
        }
        const next = allowed(Number(text));
        pass(waits?.(next) === true ? value : next);
      },
      onBlur: (event: FocusEvent<HTMLInputElement>) => {
        // What is no number ("-") has no text that React could replace.
        if (event.currentTarget.validity.badInput) event.currentTarget.value = "";
        settle();
      },
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter" && !isComposingKey(event)) settle();
      },
    },
  };
}
