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
import { type ComboboxOption, useCombobox } from "../../components/useCombobox";
import { useI18n } from "../../i18n/i18n";
import { shortcutText } from "../../shortcuts/registry";
import { errorMessage } from "../dashboards/ui/errors";
import { MAX_COMMENT_CHARS, type Mentionable } from "./api";
import type { CommentsScope } from "./cache";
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
  /** Which text this is, so it is kept while the drawer is closed (`CommentsHub.drafts`). */
  place: string;
  label: string;
  placeholder?: string | undefined;
  submitLabel: string;
  /** What the field starts with, when nothing was kept: the comment that is changed. */
  initial?: MentionDraft | undefined;
  controls?: ReactNode;
  /** Sends the text as it is stored; what it throws is said under the field. */
  onSend: (text: string) => Promise<unknown>;
  /** After it was sent. */
  onSent?: (() => void) | undefined;
  /** Opened by the person just now: it takes the focus, unless a kept text brought it back. */
  focusOnOpen?: boolean | undefined;
  fieldRef?: RefObject<HTMLTextAreaElement | null> | undefined;
}

/** The field for a comment, an answer or a change. What was typed stays until it is sent. */
export function CommentWriter({
  scope,
  hub,
  place,
  label,
  placeholder,
  submitLabel,
  initial = EMPTY_DRAFT,
  controls,
  onSend,
  onSent,
  focusOnOpen = false,
  fieldRef,
}: CommentWriterProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => hub.drafts.get(place) ?? initial);
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? ownRef;
  const [takesFocus] = useState(() => focusOnOpen && !hub.drafts.has(place));
  useEffect(() => {
    if (!takesFocus) return;
    // After the menu it was opened from has given the focus back to its button.
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [takesFocus, field]);
  const send = useMutation({
    mutationFn: (sent: MentionDraft) => onSend(toStored(sent)),
    onSuccess: (_, sent) => {
      // What was typed meanwhile is the next comment.
      if ((hub.drafts.get(place) ?? sent) === sent) {
        hub.drafts.delete(place);
        setDraft(EMPTY_DRAFT);
      }
      onSent?.();
    },
  });
  const write = (next: MentionDraft) => {
    hub.drafts.set(place, next);
    setDraft(next);
    if (send.isError) send.reset();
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
        onSubmit={() => {
          setTyped(null);
          setLeft(null);
          send.mutate(draft);
        }}
        disabledReason={
          send.isPending
            ? t("comments.write.sending")
            : tooLong
              ? t("datasources.reason.comments.too_long", { max: MAX_COMMENT_CHARS })
              : undefined
        }
        controls={controls}
        fieldRef={field}
      />
      <FormAlert>{send.isError ? errorMessage(t, send.error) : null}</FormAlert>
    </Combobox>
  );
}
