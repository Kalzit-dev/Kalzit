import { type ChangeEvent, type FocusEvent, type KeyboardEvent, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";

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
}

/**
 * The text of a number field (`type="number"`) whose number counts while it is typed. What is
 * typed stays as it is until the field is left or Enter is pressed; then the field shows the
 * number that counts, also one changed from outside. A number outside the limits counts as the
 * nearest one that is allowed, and `note` says the limits. For a field whose number counts only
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

  return {
    /** The limits, while the typed number is outside them or was just set to one of them. */
    note: outside || atLimit ? limits : undefined,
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
        setDraft({ text, before });
        setLimited(null);
        // "-" or "1e" on the way to a number: the browser gives no text for it.
        if (input.validity.badInput) return;
        if (text.trim() === "") {
          report(required ? before : undefined);
          return;
        }
        const next = allowed(Number(text));
        if (waits?.(next) !== true) report(next);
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
