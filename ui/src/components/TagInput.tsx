import { type ReactNode, type Ref, useId, useRef } from "react";
import { isComposingKey } from "../lib/ime";
import { controlId, useFieldControl } from "./Field";
import { Tag } from "./Tag";
import { useRemovalFocus } from "./useRemovalFocus";
import "./tagInput.css";

export interface TagInputItem {
  /** Tells the tags apart. */
  key: string;
  text: string;
  /** The whole value, where the tag shows a part of it (a person's address behind the name). */
  title?: string | undefined;
  /** Before the text, for the eye only (initials, an "@"). */
  lead?: ReactNode;
  /** Why this one was refused, for screen readers; the field's error says it to everyone. */
  refused?: string | undefined;
  /** The name of its remove button ("Remove iban"). */
  removeLabel: string;
}

export interface TagInputProps {
  /** Names the list of tags for screen readers; outside a `Field` the input too. */
  label: string;
  tags: readonly TagInputItem[];
  /** What is being typed. */
  value: string;
  onValueChange: (value: string) => void;
  /** Enter, or a suggestion picked: the trimmed text. The place checks it and empties the input. */
  onAdd: (text: string) => void;
  onRemove: (key: string) => void;
  /** A change is being saved: nothing is removed meanwhile; the reason is the buttons' tooltip. */
  busy?: string | undefined;
  /** Shows the tags only; `empty` stands there when there are none. */
  readOnly?: boolean;
  empty?: ReactNode;
  /** Names and paths as they are written: the monospaced font, not translated. */
  mono?: boolean;
  placeholder?: string | undefined;
  /** Values the browser offers while typing; the label says who or what a value is. */
  suggestions?: readonly { value: string; label: string }[] | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}

/**
 * Several free values in one field: each is a tag with a remove button, and what is typed becomes
 * one more on Enter. Backspace in the empty input takes the last one away. Inside a `<Field>` the
 * label, hint and error belong to the input; values out of a known list are a `MultiSelect`.
 */
export function TagInput({
  label,
  tags,
  value,
  onValueChange,
  onAdd,
  onRemove,
  busy,
  readOnly = false,
  empty,
  mono = false,
  placeholder,
  suggestions,
  ref,
}: TagInputProps) {
  const field = useFieldControl();
  const generated = useId();
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const tagsRef = useRef<HTMLUListElement>(null);
  const keepPlace = useRemovalFocus(tagsRef, "button", () =>
    boxRef.current?.querySelector<HTMLElement>("input"),
  );

  function add(text: string) {
    const trimmed = text.trim();
    if (trimmed !== "") {
      onAdd(trimmed);
    }
  }

  return (
    <div className="tag-input" ref={boxRef}>
      <ul
        className="tag-input__tags"
        ref={tagsRef}
        aria-label={label}
        onFocusCapture={keepPlace}
        onClickCapture={keepPlace}
      >
        {tags.map((tag) => (
          <li key={tag.key} data-refused={tag.refused === undefined ? undefined : "true"}>
            <Tag
              mono={mono}
              {...(readOnly
                ? {}
                : {
                    removeLabel: tag.removeLabel,
                    removeTitle: busy,
                    removeDisabled: busy !== undefined,
                    onRemove: () => onRemove(tag.key),
                  })}
            >
              {tag.lead === undefined ? null : (
                <span className="tag-input__lead" aria-hidden="true">
                  {tag.lead}
                </span>
              )}
              <span
                className="tag-input__text"
                title={tag.title ?? tag.text}
                translate={mono ? "no" : undefined}
              >
                {tag.text}
              </span>
              {tag.refused === undefined ? null : (
                <span className="visually-hidden">{tag.refused}</span>
              )}
            </Tag>
          </li>
        ))}
      </ul>
      {readOnly ? (
        tags.length === 0 ? (
          <span className="tag-input__empty">{empty}</span>
        ) : null
      ) : (
        <input
          {...field}
          ref={ref}
          id={controlId(field, generated)}
          aria-label={field === null ? label : undefined}
          className="tag-input__input"
          value={value}
          placeholder={placeholder}
          list={suggestions === undefined ? undefined : listId}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            const next = event.currentTarget.value;
            // Picked from the browser's list: the whole value arrives at once, not letter by letter.
            const picked =
              next.length - value.length > 1 && suggestions?.some((entry) => entry.value === next);
            if (picked === true) {
              add(next);
            } else {
              onValueChange(next);
            }
          }}
          onKeyDown={(event) => {
            if (isComposingKey(event)) {
              return;
            }
            if (event.key === "Enter") {
              // Never the form around it: a value typed by halves is no answer to "Save".
              event.preventDefault();
              add(value);
            } else if (event.key === "Backspace" && value === "" && busy === undefined) {
              const last = tags.at(-1);
              if (last !== undefined) {
                onRemove(last.key);
              }
            }
          }}
        />
      )}
      {readOnly || suggestions === undefined ? null : (
        <datalist id={listId}>
          {suggestions.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </datalist>
      )}
    </div>
  );
}
