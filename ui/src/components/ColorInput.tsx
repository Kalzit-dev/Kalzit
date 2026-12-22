import { type ReactNode, useEffect, useId, useState } from "react";
import { type HexColor, isHexColor, parseHexColor } from "../lib/hexColor";
import { isComposingKey } from "../lib/ime";
import { Field, Input, useFieldControl } from "./Field";
import "./colorInput.css";

/** What stands in the hex field, for the line under it. */
export interface TypedColor {
  /** The typed colour, or the last one while the text is none; null when there is neither. */
  color: HexColor | null;
  /** The text is no colour (an untouched "#" is not wrong yet). */
  invalid: boolean;
}

export interface ColorStatus {
  text: ReactNode;
  /** Shown as an error: no colour, or one with too little contrast. */
  problem?: boolean;
  /** Marks the hex field invalid; as `TypedColor.invalid` when left out. */
  invalid?: boolean;
}

export interface ColorInputProps {
  /** The colour, `#rrggbb`; none yet when left out. */
  value: string | null | undefined;
  /**
   * The colour once it is a full one, in lower case; null while the text is none, so a form can
   * hold back its button. A short `#rgb` counts when the field is left or Enter is pressed.
   */
  onChange: (color: HexColor | null) => void;
  /** Names the browser's colour picker. */
  pickerLabel: string;
  /** Names the text field. */
  hexLabel: string;
  /** Both labels shown above their controls, in a form; else only the text field's. */
  labelled?: boolean;
  /** Takes six digits without the `#` too. */
  hashOptional?: boolean;
  /** The line under the fields: what is wrong, or the contrast. Announced politely. */
  status?: ((typed: TypedColor) => ColorStatus) | undefined;
}

/** The typed text, with the `#` that six digits may leave out where the field allows it. */
function withHash(text: string, hashOptional: boolean): string {
  const typed = text.trim();
  return hashOptional && /^[0-9a-f]{6}$/i.test(typed) ? `#${typed}` : typed;
}

/**
 * Any colour: the browser's picker and a hex field, kept in step. A value changed elsewhere
 * (undo, reset) replaces the text. A choice among named colours is a `SwatchGroup`.
 */
export function ColorInput({
  value,
  onChange,
  pickerLabel,
  hexLabel,
  labelled = false,
  hashOptional = false,
  status,
}: ColorInputProps) {
  const id = useId();
  const [text, setText] = useState<string>(value ?? "#");
  // A value changed elsewhere replaces the text, unless the text already says it.
  useEffect(() => {
    if (value !== undefined && value !== null) {
      setText((current) =>
        parseHexColor(withHash(current, hashOptional)) === value ? current : value,
      );
    }
  }, [value, hashOptional]);

  const parsed = parseHexColor(withHash(text, hashOptional));
  const known = parsed ?? (isHexColor(value) ? value : null);
  const invalid = text.trim() !== "#" && parsed === null;
  const line = status?.({ color: known, invalid });
  const statusId = `${id}-status`;

  // The short `#rgb` applies once the field is left or Enter is pressed, stored in full.
  const commit = () => {
    if (parsed !== null && parsed !== value) {
      setText(parsed);
      onChange(parsed);
    }
  };

  const picker = (
    <Picker
      id={`${id}-picker`}
      value={known}
      onChange={(next) => {
        setText(next);
        onChange(next);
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
            mono
            value={text}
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
              onChange(isHexColor(typed) ? (typed.toLowerCase() as HexColor) : null);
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
      {line === undefined ? null : (
        <p
          id={statusId}
          className={line.problem === true ? "field__error" : "field__hint"}
          role="status"
          aria-live="polite"
        >
          {line.text}
        </p>
      )}
    </div>
  );
}

function Picker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: HexColor | null;
  onChange: (color: HexColor) => void;
}) {
  return (
    <input
      {...useFieldControl()}
      id={id}
      type="color"
      className="color-input__picker"
      // The browser's picker always has a colour; black is its own start.
      value={value ?? "#000000"}
      onChange={(event) => onChange(event.currentTarget.value.toLowerCase() as HexColor)}
    />
  );
}
