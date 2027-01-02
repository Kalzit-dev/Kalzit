import { useId } from "react";
import type { Frame } from "../api/generated/shapes";
import { Checkbox } from "../components/Checkbox";
import { useI18n } from "../i18n/i18n";
import { rowCount } from "./frame";
import { useOptionShown } from "./optionFilter";
import "./panels.css";
import "../features/dashboards/ui/shared.css";
import { Field, Input } from "../components/Field";
import { Hint } from "../components/Hint";
import { Select } from "../components/Select";
import { useNumberText } from "../components/useNumberText";

const EMPTY_REASONS = {
  noData: "dashboards.panels.empty.noData",
  noTimeSeries: "dashboards.panels.empty.noTimeSeries",
  noValues: "dashboards.panels.empty.noValues",
  noPositive: "dashboards.panels.empty.noPositive",
} as const;

type EmptyReason = keyof typeof EMPTY_REASONS;

/** What a panel shows when the data has nothing it can draw, and why. */
export function EmptyPanel({ reason }: { reason: EmptyReason }) {
  const { t } = useI18n();
  return <p className="panel-empty">{t(EMPTY_REASONS[reason])}</p>;
}

/**
 * Why there is nothing to draw: without any row the query found no data, which says more than the
 * panel's own reason. An empty result also has no values to tell a column's type by, so a number
 * column can arrive as text and the panel's reason would be wrong.
 */
export function emptyReason(frames: readonly Frame[], otherwise: EmptyReason): EmptyReason {
  return frames.every((frame) => rowCount(frame) === 0) ? "noData" : otherwise;
}

/** A labelled select over fixed choices, as every panel editor needs a few. */
export function SelectField<T extends string>({
  id,
  label,
  value,
  choices,
  onChange,
  hint,
}: {
  id?: string;
  label: string;
  value: T;
  choices: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  hint?: string;
}) {
  const own = useId();
  const fieldId = id ?? own;
  const shown = useOptionShown(label, value);
  if (!shown) {
    return null;
  }
  return (
    <div className="option-field" data-option="">
      <Field label={label} id={fieldId}>
        {hint === undefined ? null : <Hint id={`${fieldId}-hint`}>{hint}</Hint>}
        <Select
          id={fieldId}
          value={value}
          aria-describedby={hint === undefined ? undefined : `${fieldId}-hint`}
          onChange={(picked) => {
            const next = choices.find(([choice]) => choice === picked);
            if (next !== undefined) {
              onChange(next[0]);
            }
          }}
        >
          {choices.map(([choice, text]) => (
            <option key={choice} value={choice}>
              {text}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

/**
 * A number input, empty for undefined unless `required`. What is typed counts at once, within the
 * limits; see `useNumberText`.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  hint,
  placeholder,
  required = false,
  waits,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  /** 1 takes whole numbers only. */
  step?: number | "any";
  hint?: string;
  placeholder?: string;
  /** The option always has a number: left empty, the one before comes back. */
  required?: boolean;
  /** Numbers that change another option too: they count only once the field is left. */
  waits?: (value: number) => boolean;
}) {
  const id = useId();
  const shown = useOptionShown(label, value);
  const { note, said, input } = useNumberText({
    value,
    onChange,
    min,
    max,
    whole: step === 1,
    required,
    waits,
  });
  if (!shown) {
    return null;
  }
  return (
    <div className="option-field" data-option="">
      <Field label={label} id={id} hint={note}>
        {hint === undefined ? null : <Hint id={`${id}-about`}>{hint}</Hint>}
        <Input
          {...input}
          id={id}
          inputMode="decimal"
          step={step ?? "any"}
          placeholder={placeholder}
          aria-describedby={hint === undefined ? undefined : `${id}-about`}
        />
        <span className="visually-hidden" aria-live="polite">
          {said}
        </span>
      </Field>
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  maxLength,
  hint,
  mono,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  hint?: string;
  mono?: boolean;
}) {
  const id = useId();
  const shown = useOptionShown(label, value);
  if (!shown) {
    return null;
  }
  return (
    <div className="option-field" data-option="">
      <Field label={label} id={id}>
        {hint === undefined ? null : <Hint id={`${id}-hint`}>{hint}</Hint>}
        <Input
          id={id}
          mono={mono === true}
          value={value}
          maxLength={maxLength}
          aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </Field>
    </div>
  );
}

export function CheckboxField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** A line under the box saying what the option does. */
  hint?: string;
}) {
  const id = useId();
  const shown = useOptionShown(label, checked);
  if (!shown) {
    return null;
  }
  return (
    <Checkbox
      id={id}
      label={label}
      description={hint}
      data-option=""
      checked={checked}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
}
