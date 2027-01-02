import { useMutation } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Combobox, ComboboxList } from "../../components/Combobox";
import { Composer } from "../../components/Composer";
import { FormAlert } from "../../components/FormAlert";
import { IconButton } from "../../components/IconButton";
import { type ComboboxOption, useCombobox } from "../../components/useCombobox";
import { useI18n } from "../../i18n/i18n";
import { useEscapeLayer } from "../../lib/layers";
import { shortcutText } from "../../shortcuts/registry";
import { errorMessage } from "../dashboards/ui/errors";
import { MAX_COMMENT_CHARS, type Mentionable, type TimeSpan } from "./api";
import type { CommentsScope } from "./cache";
import { isWriting, useWriting, type Writing } from "./drafts";
import type { CommentsHub } from "./hub";
import { MentionEntry } from "./MentionList";
import {
  changeDraft,
  draftLength,
  EMPTY_DRAFT,
  insertMention,
  type MentionDraft,
  type MentionQuery,
  mentionQuery,
  toStored,
} from "./mentionText";
import { useMentionSearch } from "./useMentionSearch";
import "./comments.css";

type MentionOption = Mentionable & ComboboxOption;

interface CommentWriterProps {
  scope: CommentsScope;
  hub: CommentsHub;
  /** Which text this is, so it is kept while the drawer is closed (`drafts.ts`). */
  place: string;
  label: string;
  placeholder?: string | undefined;
  submitLabel: string;
  /** What the field starts with, when nothing was kept: the comment that is changed. */
  initial?: MentionDraft | undefined;
  /** The text replaces one that is there, and is sent as a whole again after a change. */
  whole?: boolean | undefined;
  /** After the button for a mention. */
  controls?: ReactNode;
  /** Who writes, before the text (`Composer`). */
  lead?: ReactNode;
  /** One line until it is used (`Composer`). */
  compact?: boolean | undefined;
  /** Sends the text as it is stored, with its time; what it throws is said under the field. */
  onSend: (text: string, span: TimeSpan | null) => Promise<unknown>;
  /** After it was sent, and nothing was typed since. */
  onSent?: (() => void) | undefined;
  /** Opened by the person just now: it takes the focus, unless a kept text brought it back. */
  focusOnOpen?: boolean | undefined;
  fieldRef?: RefObject<HTMLTextAreaElement | null> | undefined;
}

const all = (writing: Writing) => writing;

/** The field for a comment, an answer or a change. What was typed stays until it is sent. */
export function CommentWriter({
  scope,
  hub,
  place,
  label,
  placeholder,
  submitLabel,
  initial = EMPTY_DRAFT,
  whole = false,
  controls,
  lead,
  compact = false,
  onSend,
  onSent,
  focusOnOpen = false,
  fieldRef,
}: CommentWriterProps) {
  const { t } = useI18n();
  const { drafts } = hub;
  const { draft: typedText, sending, error } = useWriting(drafts, place, all);
  const draft = typedText ?? initial;
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? ownRef;
  const [takesFocus] = useState(() => focusOnOpen && !isWriting(drafts.get(place)));
  useEffect(() => {
    if (!takesFocus) return;
    // After the menu it was opened from has given the focus back to its button.
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [takesFocus, field]);
  const send = useMutation({
    mutationFn: (sent: NonNullable<Writing["sending"]>) => onSend(toStored(sent.draft), sent.span),
    // Both run also when the drawer was closed meanwhile.
    onSuccess: () => {
      // The text in front of what was typed since is gone, and with it where the "@" stood.
      setTyped(null);
      if (!drafts.sent(place, whole)) onSent?.();
    },
    onError: (failure) => drafts.failed(place, failure),
  });
  const write = (next: MentionDraft) => {
    // An emptied field is no draft, except for a comment that is changed: that starts with its text.
    drafts.set(place, { draft: next.text === "" && !whole ? null : next, error: null });
  };

  // Behind a name that was put in, before the next key arrives.
  const caretTo = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the field has the new text
  useLayoutEffect(() => {
    if (caretTo.current === null) return;
    field.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  }, [draft]);

  // What stands after an "@" at the caret. Escape leaves that word alone until another begins.
  const [typed, setTyped] = useState<MentionQuery | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const look = (next: MentionDraft, caret: number) => {
    const query = mentionQuery(next, caret);
    setTyped(query);
    if (query?.start !== left) setLeft(null);
  };
  const wanted = typed === null || typed.start === left ? null : typed;
  const { found, waiting, paused, failed } = useMentionSearch(scope, wanted?.query ?? null);
  const options: MentionOption[] = found.map((one) => ({ ...one, key: `${one.kind}:${one.id}` }));
  const combobox = useCombobox<MentionOption>({
    groups: [{ key: "all", options }],
    search: wanted?.query ?? "",
    open: wanted !== null && options.length > 0,
    waiting,
    onEscape: () => setLeft(wanted?.start ?? null),
    onChoose: (option) => {
      if (wanted === null) return;
      const next = insertMention(draft, wanted, option);
      write(next.draft);
      setTyped(null);
      caretTo.current = next.caret;
    },
  });
  // Before a drawer that is a sheet, which Escape would close with all that is typed in view.
  useEscapeLayer(combobox.open, () => setLeft(wanted?.start ?? null), { blocking: false });
  // An "@" at the caret, as if typed: apart from the word before it, or it would begin no name.
  const mention = () => {
    const caret = field.current?.selectionEnd ?? draft.text.length;
    const before = draft.text.slice(0, caret);
    const sign = before.endsWith("@") ? "" : before === "" || /\s$/.test(before) ? "@" : " @";
    const at = caret + sign.length;
    const next =
      sign === "" ? draft : changeDraft(draft, before + sign + draft.text.slice(caret), at);
    if (next !== draft) {
      write(next);
      caretTo.current = at;
    }
    look(next, at);
    setLeft(null);
    field.current?.focus();
  };
  const searchStatus =
    wanted === null
      ? undefined
      : paused
        ? t("comments.mention.paused")
        : failed
          ? t("comments.mention.failed")
          : waiting
            ? undefined
            : options.length === 1
              ? t("comments.mention.foundOne")
              : t("comments.mention.found", { count: options.length });
  const submit = () => {
    const now = drafts.get(place);
    if (now.sending !== null) return;
    const sent = { draft, span: now.span };
    drafts.set(place, { draft, sending: sent, error: null });
    send.mutate(sent);
    setTyped(null);
    setLeft(null);
  };
  const tooLong = draftLength(draft) > MAX_COMMENT_CHARS;

  return (
    <Combobox className="comment-writer" onLeave={() => setTyped(null)}>
      <Composer
        label={label}
        placeholder={placeholder}
        submitLabel={submitLabel}
        stopLabel={submitLabel}
        submitDetail={t("comments.write.keys", { newline: shortcutText("ask.newline") })}
        value={draft.text}
        onChange={(text, caret) => {
          const next = changeDraft(draft, text, caret);
          write(next);
          look(next, caret);
        }}
        onCaret={(caret) => {
          if (typed !== null && caret !== typed.end) look(draft, caret);
        }}
        suggestions={{
          combobox,
          activeId: combobox.active === undefined ? undefined : combobox.optionId(combobox.active),
          title: t("comments.mention.title"),
          // The note beside the button says it, and is read out there.
          status: paused || failed ? undefined : searchStatus,
          children: (
            <ComboboxList
              combobox={combobox}
              label={t("comments.mention.title")}
              renderOption={(option) => <MentionEntry one={option} />}
            />
          ),
        }}
        note={paused || failed ? searchStatus : undefined}
        onSubmit={submit}
        disabledReason={
          sending !== null
            ? t("comments.write.sending")
            : tooLong
              ? t("datasources.reason.comments.too_long", { max: MAX_COMMENT_CHARS })
              : undefined
        }
        lead={lead}
        compact={compact}
        controls={
          <>
            <IconButton
              icon={<span aria-hidden="true">@</span>}
              label={t("comments.write.mention")}
              size="small"
              onClick={mention}
            />
            {controls}
          </>
        }
        fieldRef={field}
      />
      <FormAlert>{error === null ? null : errorMessage(t, error)}</FormAlert>
    </Combobox>
  );
}
