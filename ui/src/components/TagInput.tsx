import { type ReactNode, type Ref, useEffect, useEffectEvent, useId, useRef } from "react";
import { isComposingKey } from "../lib/ime";
import { controlId, useFieldControl } from "./Field";
import { Tag } from "./Tag";
import {
  draftText,
  draftValues,
  replaceInDraft,
  type TagInputDraft,
  typeInDraft,
} from "./tagInputDraft";
import { useRemovalFocus } from "./useRemovalFocus";
import "./tagInput.css";

export interface TagInputItem {
  /** Tells the tags apart. */
  key: string;
  /** What the tag shows. */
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
  /** The values so far, in their order. */
  tags: readonly TagInputItem[];
  /**
   * What stands in the input: a text, or a list of values that wait there. A place gives values it
   * does not take back as a list, so that each stays one value.
   */
  value: TagInputDraft;
  /** Something else stands there. */
  onValueChange: (value: TagInputDraft) => void;
  /**
   * Enter, a suggestion picked, a separator typed, or several lines pasted: the trimmed texts, each
   * once and never empty, all in one call. The place checks them and empties the input, or leaves
   * the ones it does not take in it.
   */
  onAdd: (texts: string[]) => void;
  /** A remove button, or Backspace in the empty input: the key of the tag. */
  onRemove: (key: string) => void;
  /**
   * Characters that end a value besides Enter and a line break, typed or pasted. Only where no
   * value can contain them (addresses).
   */
  separators?: readonly ("," | ";")[] | undefined;
  /**
   * Waits for the running save: nothing is added or removed meanwhile, and what is typed stays in
   * the input. A list pasted meanwhile is added when the save ends, unless `value` was changed
   * since (typed on, or set by the place after a failure). The reason is the remove buttons'
   * tooltip.
   */
  busy?: string | undefined;
  /** Shows the tags only; `empty` stands there when there are none. */
  readOnly?: boolean;
  /** Read only without tags: what stands there ("No fields."). */
  empty?: ReactNode;
  /** Names and paths as they are written: the monospaced font, not translated. */
  mono?: boolean;
  /** What to type ("Add a field"). */
  placeholder?: string | undefined;
  /** Values the browser offers while typing; the label says who or what a value is. */
  suggestions?: readonly { value: string; label: string }[] | undefined;
  /** The input, for the place that puts the focus there. */
  ref?: Ref<HTMLInputElement> | undefined;
}

/**
 * Several free values in one field: each is a tag with a remove button, and what is typed becomes
 * one more on Enter; a pasted list becomes one tag per line. Backspace in the empty input takes the
 * last one away. Inside a `<Field>` the label, hint and error belong to the input; values out of a
 * known list are a `MultiSelect`.
 */
export function TagInput({
  label,
  tags,
  value,
  onValueChange,
  onAdd,
  onRemove,
  separators = [],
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

  // The list pasted during a save, as it was handed to the place.
  const waiting = useRef<TagInputDraft | null>(null);
  const ends = new RegExp(`[\\r\\n${separators.join("")}]`);
  const text = draftText(value);

  /** The values in some texts, each once: one per line, and per part between the separators. */
  function valuesOf(texts: readonly string[]): string[] {
    const parts = texts.flatMap((entry) => entry.split(ends)).map((part) => part.trim());
    return [...new Set(parts.filter((part) => part !== ""))];
  }

  function add(texts: string[]) {
    if (busy === undefined && texts.length > 0) {
      onAdd(texts);
    }
  }

  const saveEnded = useEffectEvent(() => {
    const pasted = waiting.current;
    waiting.current = null;
    if (pasted !== null && pasted === value) {
      add(valuesOf(draftValues(pasted)));
    }
  });
  useEffect(() => {
    if (busy === undefined) {
      saveEnded();
    }
  }, [busy]);

  return (
    <div className={readOnly ? "tag-input tag-input--read-only" : "tag-input"} ref={boxRef}>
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
          value={text}
          placeholder={placeholder}
          list={suggestions === undefined ? undefined : listId}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            const next = event.currentTarget.value;
            // Picked from the browser's list: the whole value arrives at once, not letter by letter.
            const picked =
              next.length - text.length > 1 && suggestions?.some((entry) => entry.value === next);
            const composing = (event.nativeEvent as InputEvent).isComposing === true;
            const { draft, typed } = typeInDraft(value, next);
            if (busy !== undefined) {
              onValueChange(draft);
            } else if (picked === true) {
              add([next.trim()]);
            } else if (!composing && separators.some((separator) => typed.includes(separator))) {
              add(valuesOf(draftValues(draft)));
            } else {
              onValueChange(draft);
            }
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            const from = event.currentTarget.selectionStart ?? text.length;
            const to = event.currentTarget.selectionEnd ?? text.length;
            // After a list that waits, what is pasted is more of the list.
            const more = waiting.current !== null && waiting.current === value;
            const append = more && from === text.length;
            // An input would drop the line breaks and join the values.
            if (!append && !ends.test(pasted.trim())) {
              return;
            }
            event.preventDefault();
            const texts = valuesOf(
              append ? [...draftValues(value), pasted] : replaceInDraft(value, from, to, pasted),
            );
            if (busy === undefined) {
              add(texts);
            } else {
              waiting.current = texts;
              onValueChange(texts);
            }
          }}
          onKeyDown={(event) => {
            if (isComposingKey(event)) {
              return;
            }
            if (event.key === "Enter") {
              // Never the form around it: a value typed by halves is no answer to "Save".
              event.preventDefault();
              add(valuesOf(draftValues(value)));
            } else if (
              event.key === "Backspace" &&
              // Held down to empty the input it stops there.
              !event.repeat &&
              text === "" &&
              busy === undefined
            ) {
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
