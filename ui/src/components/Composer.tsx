import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";
import { usePhone } from "../styles/breakpoints";
import { Textarea } from "./Field";
import { IconButton, type ShortcutKeys } from "./IconButton";
import "./composer.css";

/** How far the field grows before it scrolls, in lines. */
const MAX_ROWS = 8;
const MAX_ROWS_PHONE = 5;

/**
 * A list that completes what is typed (people after "@"). `useCombobox` holds its state and keys;
 * the focus stays in the field, which points at the active entry.
 */
export interface ComposerSuggestions {
  /** What `useCombobox` returned, for the keys and the ids. */
  combobox: {
    open: boolean;
    listId: string;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
  /** The id of the active entry (`combobox.optionId(combobox.active)`). */
  activeId: string | undefined;
  /** Says above the entries what they are. */
  title: string;
  /** How many there are, or why there are none now: read out when it changes. */
  status: string | undefined;
  /** The `ComboboxList`. */
  children: ReactNode;
}

export interface ComposerProps {
  /** Names the field ("Ask your data"). */
  label: string;
  /** What stands in the field; the caller holds it and empties it once it is sent. */
  value: string;
  /** Called with the whole text on every change, and where the caret stands then. */
  onChange: (value: string, caret: number) => void;
  /** The caret moved without a change, by key or pointer. */
  onCaret?: ((caret: number) => void) | undefined;
  /** What completes the word at the caret; its keys come first while it is open. */
  suggestions?: ComposerSuggestions | undefined;
  /** Sends what stands in the field; called only with text in it and nothing in the way. */
  onSubmit: () => void;
  /** An example or invitation in the empty field ("Ask your data …"); never its only name. */
  placeholder?: string | undefined;
  /** Before the text: who writes (an `Avatar`). */
  lead?: ReactNode;
  /**
   * One quiet line until the field is used or holds a text, for an answer under what it answers;
   * then it has its row, and keeps it.
   */
  compact?: boolean;
  /** What the message goes with, at the start of the row under the field (sources, context). */
  controls?: ReactNode;
  /** A short remark before the button (requests left today), announced when it appears. */
  note?: ReactNode;
  /** An answer is running: the field stays writable, and Stop takes the place of Send. */
  busy?: boolean;
  /** Stops the answer; without it the button says that the answer is still running. */
  onStop?: (() => void) | undefined;
  /** The button's name and tooltip while it sends ("Send"). */
  submitLabel: string;
  /** Its name and tooltip while it stops a running answer ("Stop"). */
  stopLabel: string;
  /** Send's keys, in its tooltip and announced; the field answers to them anyway. */
  submitShortcut?: ShortcutKeys | undefined;
  /** Stop's keys, as `submitShortcut`. */
  stopShortcut?: ShortcutKeys | undefined;
  /** A sentence in Send's tooltip, read with the field too ("Shift+Enter starts a new line"). */
  submitDetail?: string | undefined;
  /** Why nothing can be sent now (a limit is reached). The field stays writable. */
  disabledReason?: string | undefined;
  /** The most characters the field takes; the browser stops typing there. */
  maxLength?: number | undefined;
  /** Quiet lines under the box: at its start (rights) and at its end (where the data goes). */
  footerStart?: ReactNode;
  /** At the end of the line under the field, across from `footerStart`. */
  footerEnd?: ReactNode;
  /** The field, to move the focus to it. */
  fieldRef?: Ref<HTMLTextAreaElement> | undefined;
}

/**
 * Writing a message (board Ask091, frame 11): a field that grows with its text, a row of choices
 * and one round button. Enter sends and Shift+Enter starts a new line; Enter that confirms an
 * input method's word does neither. While an answer runs the same button stops it, and so does
 * Escape in the field (an open menu or dialog takes Escape first). A button that cannot send stays
 * in the tab order and says why.
 */
export function Composer({
  label,
  value,
  onChange,
  onCaret,
  suggestions,
  onSubmit,
  placeholder,
  lead,
  compact = false,
  controls,
  note,
  busy = false,
  onStop,
  submitLabel,
  stopLabel,
  submitShortcut,
  stopShortcut,
  submitDetail,
  disabledReason,
  maxLength,
  footerStart,
  footerEnd,
  fieldRef,
}: ComposerProps) {
  const { t } = useI18n();
  const phone = usePhone();
  const detailId = useId();
  // Set when Enter was pressed and nothing was sent, so the reason is announced then.
  const [refused, setRefused] = useState(false);
  const empty = value.trim() === "";
  const [used, setUsed] = useState(false);
  const line = compact && !used && value === "";
  const blocked =
    disabledReason ??
    (busy ? t("common.composer.busy") : empty ? t("common.composer.empty") : undefined);
  const stops = busy && onStop !== undefined;
  const completes = suggestions?.combobox.open === true;
  const listRef = useRef<HTMLDivElement>(null);
  const status = suggestions?.status;
  // The list stands below the box: where that is the end of what scrolls, it comes into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another status is another height
  useEffect(() => {
    if (completes) listRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [completes, status]);

  function submit() {
    if (blocked === undefined) {
      // A refusal from before is over; it would be read out again once the field is empty.
      setRefused(false);
      onSubmit();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (isComposingKey(event)) {
      return;
    }
    if (completes) {
      suggestions.combobox.onKeyDown(event);
      if (event.defaultPrevented) {
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      setRefused(blocked !== undefined);
      submit();
    } else if (event.key === "Escape" && stops) {
      event.preventDefault();
      event.stopPropagation();
      onStop();
    }
  }

  return (
    <div className="composer">
      <div
        className={disabledReason === undefined ? "composer__box" : "composer__box is-blocked"}
        data-line={line ? "" : undefined}
      >
        {lead === undefined ? null : <span className="composer__lead">{lead}</span>}
        <Textarea
          ref={fieldRef}
          className="composer__field"
          bare
          autoGrow
          maxRows={phone ? MAX_ROWS_PHONE : MAX_ROWS}
          aria-label={label}
          aria-describedby={submitDetail === undefined ? undefined : detailId}
          aria-autocomplete={suggestions === undefined ? undefined : "list"}
          aria-controls={completes ? suggestions.combobox.listId : undefined}
          aria-activedescendant={completes ? suggestions.activeId : undefined}
          placeholder={placeholder}
          maxLength={maxLength}
          enterKeyHint="send"
          value={value}
          onChange={(event) => {
            setRefused(false);
            onChange(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onSelect={
            onCaret === undefined
              ? undefined
              : (event) => onCaret(event.currentTarget.selectionStart)
          }
          onKeyDown={onKeyDown}
          onFocus={() => setUsed(true)}
        />
        {submitDetail === undefined ? null : (
          <span id={detailId} className="visually-hidden">
            {submitDetail}
          </span>
        )}
        <div className="composer__row" hidden={line}>
          <div className="composer__controls">{controls}</div>
          <span className="composer__note" role="status">
            {note}
          </span>
          {/* One button for both, so the focus stays on it when an answer starts and ends. */}
          <IconButton
            icon={stops ? "stop" : "send"}
            label={stops ? stopLabel : submitLabel}
            shortcut={stops ? stopShortcut : submitShortcut}
            detail={stops ? undefined : submitDetail}
            disabledReason={stops ? undefined : blocked}
            variant="primary"
            shape="round"
            className={stops ? "composer__button is-stop" : "composer__button"}
            onClick={(event) => {
              // The second click of a double click on Send would stop the answer at once.
              if (event.detail > 1) {
                return;
              }
              if (stops) {
                onStop();
              } else {
                submit();
              }
            }}
          />
        </div>
      </div>
      {suggestions === undefined ? null : (
        <>
          <div ref={listRef} className="composer__suggestions" hidden={!completes}>
            <p className="composer__suggestions-title">{suggestions.title}</p>
            {completes ? suggestions.children : null}
          </div>
          <span className="visually-hidden" role="status">
            {suggestions.status}
          </span>
        </>
      )}
      <span className="visually-hidden" role="status">
        {refused ? blocked : null}
      </span>
      {footerStart === undefined && footerEnd === undefined ? null : (
        <div className="composer__foot">
          <span>{footerStart}</span>
          <span>{footerEnd}</span>
        </div>
      )}
    </div>
  );
}
