import {
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n/i18n";
import { type HexColor, isHexColor, parseHexColor } from "../lib/hexColor";
import { isComposingKey } from "../lib/ime";
import { Field, FieldError, FieldHint, Input, useFieldControl } from "./Field";
import "./colorInput.css";

/** What the hex field's text is while it is no full colour. */
export interface ColorText {
  /** Nothing typed: an optional colour is none now. */
  empty: boolean;
  /** Typed, but no colour. A short `#rgb` is neither: it counts when the field is left. */
  invalid: boolean;
}

/** What stands in the hex field, for the line under it. */
export interface TypedColor extends ColorText {
  /** The typed colour, or the value while the text is none; null when there is neither. */
  color: HexColor | null;
}

export interface ColorStatus {
  text: ReactNode;
  /** Shown as an error: no colour, or one with too little contrast. */
  problem?: boolean;
  /** Marks the hex field invalid; as `TypedColor.invalid` when left out. */
  invalid?: boolean;
}

export interface ColorInputProps {
  /** The colour, `#rrggbb`; null or left out for none. */
  value: string | null | undefined;
  /**
   * With every change, also while the pointer drags in the browser's picker: the colour once it
   * is a full one, in lower case, else null, and `text` says whether the field is empty or wrong.
   */
  onChange: (color: HexColor | null, text: ColorText) => void;
  /**
   * Once the person is done with a change: the picker is closed, the field left or Enter pressed;
   * null for an emptied field, not called for a wrong text. For a setting that is saved at once.
   */
  onCommit?: ((color: HexColor | null) => void) | undefined;
  /** Names the browser's colour picker. */
  pickerLabel: string;
  /** Names the text field. */
  hexLabel: string;
  /** Both labels shown above their controls, in a form; else only the text field's. */
  labelled?: boolean;
  /** Takes six digits without the `#` too. */
  hashOptional?: boolean;
  /**
   * The line under the fields: what is wrong, or the contrast. Announced politely. Left out, a
   * wrong text gets the kit's own words.
   */
  status?: ((typed: TypedColor) => ColorStatus) | undefined;
  /** Neither the picker nor the hex field can be used now. */
  disabled?: boolean;
  /** The hex field, to bring the focus back to it. */
  ref?: Ref<HTMLInputElement> | undefined;
}

/** The typed text, with the `#` that six digits may leave out where the field allows it. */
function withHash(text: string, hashOptional: boolean): string {
  const typed = text.trim();
  return hashOptional && /^[0-9a-f]{6}$/i.test(typed) ? `#${typed}` : typed;
}

const isEmpty = (text: string) => /^#?$/.test(text.trim());

/**
 * Any colour: the browser's picker and a hex field, kept in step. A value changed elsewhere
 * (undo, reset) replaces the text, a reset to none empties it. A choice among named colours is a
 * `SwatchGroup`.
 */
export function ColorInput({
  value,
  onChange,
  onCommit,
  pickerLabel,
  hexLabel,
  labelled = false,
  hashOptional = false,
  status,
  disabled = false,
  ref,
}: ColorInputProps) {
  const { t } = useI18n();
  const id = useId();
  const stored = parseHexColor(value ?? "");
  const [text, setText] = useState<string>(value ?? "#");
  // What was passed on last: a value that turns to none because of a half-typed text keeps it.
  const sent = useRef<HexColor | null | undefined>(undefined);
  // Changed since the last commit.
  const edited = useRef(false);

  useEffect(() => {
    const next = value ?? null;
    if (next === null) {
      if (sent.current !== null) {
        setText((current) => (isEmpty(current) ? current : "#"));
      }
      return;
    }
    // A colour is set again: a later null is a reset, not the echo of an earlier text.
    sent.current = undefined;
    setText((current) =>
      parseHexColor(withHash(current, hashOptional)) === parseHexColor(next) ? current : next,
    );
  }, [value, hashOptional]);

  const parsed = parseHexColor(withHash(text, hashOptional));
  const known = parsed ?? stored;
  const empty = isEmpty(text);
  const invalid = !empty && parsed === null;
  const line =
    status?.({ color: known, empty, invalid }) ??
    (invalid ? { text: t("common.colorInput.invalid"), problem: true } : undefined);
  const statusId = `${id}-status`;

  const change = (color: HexColor | null, state: ColorText) => {
    sent.current = color;
    edited.current = true;
    onChange(color, state);
  };

  // The short `#rgb` applies once the field is left or Enter is pressed, stored in full. A field
  // nobody typed in changes nothing.
  const commit = () => {
    if (!edited.current) {
      return;
    }
    if (parsed !== null && parsed !== stored) {
      setText(parsed);
      change(parsed, { empty: false, invalid: false });
    }
    if (!invalid) {
      edited.current = false;
      onCommit?.(parsed);
    }
  };

  const picker = (
    <Picker
      id={`${id}-picker`}
      value={known}
      disabled={disabled}
      onChange={(next) => {
        setText(next);
        change(next, { empty: false, invalid: false });
      }}
      onDone={(next) => {
        edited.current = false;
        onCommit?.(next);
      }}
    />
  );
  return (
    <div className={labelled ? "color-input color-input--labelled" : "color-input"}>
      <div className="color-input__row">
        {labelled ? (
          <Field label={pickerLabel} id={`${id}-picker`}>
            {picker}
          </Field>
        ) : (
          <>
            <label className="visually-hidden" htmlFor={`${id}-picker`}>
              {pickerLabel}
            </label>
            {picker}
          </>
        )}
        <Field label={hexLabel} id={`${id}-hex`} className="color-input__hex">
          <Input
            ref={ref}
            mono
            value={text}
            disabled={disabled}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={(line?.invalid ?? invalid) ? true : undefined}
            aria-describedby={line === undefined ? undefined : statusId}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setText(next);
              // A full `#rrggbb` applies while typing; the short `#rgb` on leaving or Enter, so
              // typing on to six digits does not pass a colour on halfway.
              const typed = withHash(next, hashOptional);
              change(isHexColor(typed) ? (typed.toLowerCase() as HexColor) : null, {
                empty: isEmpty(next),
                invalid: !isEmpty(next) && parseHexColor(typed) === null,
              });
            }}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !isComposingKey(event)) {
                event.preventDefault();
                commit();
              }
            }}
          />
        </Field>
      </div>
      {/* A polite live region: it changes with every keystroke, never interrupting. */}
      <div id={statusId} className="color-input__status" role="status" aria-live="polite">
        {line === undefined ? null : line.problem === true ? (
          <FieldError announce={false}>{line.text}</FieldError>
        ) : (
          <FieldHint>{line.text}</FieldHint>
        )}
      </div>
    </div>
  );
}

function Picker({
  id,
  value,
  disabled,
  onChange,
  onDone,
}: {
  id: string;
  value: HexColor | null;
  disabled: boolean;
  onChange: (color: HexColor) => void;
  onDone: (color: HexColor) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const done = useEffectEvent((color: string) => onDone(color.toLowerCase() as HexColor));
  // React's onChange is the input event, fired with every move in the picker; the browser's own
  // change event comes once, when it closes.
  useEffect(() => {
    const element = input.current;
    const listener = () => done(element?.value ?? "");
    element?.addEventListener("change", listener);
    return () => element?.removeEventListener("change", listener);
  }, []);
  return (
    <input
      {...useFieldControl()}
      ref={input}
      id={id}
      type="color"
      className="color-input__picker"
      disabled={disabled}
      // The browser's picker always has a colour; black is its own start.
      value={value ?? "#000000"}
      onChange={(event) => onChange(event.currentTarget.value.toLowerCase() as HexColor)}
    />
  );
}
