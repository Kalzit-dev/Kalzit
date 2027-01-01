import { useMutation } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Composer } from "../../components/Composer";
import { FormAlert } from "../../components/FormAlert";
import { useI18n } from "../../i18n/i18n";
import { shortcutText } from "../../shortcuts/registry";
import { errorMessage } from "../dashboards/ui/errors";
import { MAX_COMMENT_CHARS, type TimeSpan } from "./api";
import { isWriting, useWriting, type Writing } from "./drafts";
import type { CommentsHub } from "./hub";
import { changeDraft, draftLength, EMPTY_DRAFT, type MentionDraft, toStored } from "./mentionText";
import "./comments.css";

interface CommentWriterProps {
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
  controls?: ReactNode;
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
  hub,
  place,
  label,
  placeholder,
  submitLabel,
  initial = EMPTY_DRAFT,
  whole = false,
  controls,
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
      if (!drafts.sent(place, whole)) onSent?.();
    },
    onError: (failure) => drafts.failed(place, failure),
  });
  const submit = () => {
    const now = drafts.get(place);
    if (now.sending !== null) return;
    const sent = { draft, span: now.span };
    drafts.set(place, { draft, sending: sent, error: null });
    send.mutate(sent);
  };
  const tooLong = draftLength(draft) > MAX_COMMENT_CHARS;

  return (
    <div className="comment-writer">
      <Composer
        label={label}
        placeholder={placeholder}
        submitLabel={submitLabel}
        stopLabel={submitLabel}
        submitDetail={t("comments.write.keys", { newline: shortcutText("ask.newline") })}
        value={draft.text}
        onChange={(text) => {
          drafts.set(place, { draft: changeDraft(draft, text), error: null });
        }}
        onSubmit={submit}
        disabledReason={
          sending !== null
            ? t("comments.write.sending")
            : tooLong
              ? t("datasources.reason.comments.too_long", { max: MAX_COMMENT_CHARS })
              : undefined
        }
        controls={controls}
        fieldRef={field}
      />
      <FormAlert>{error === null ? null : errorMessage(t, error)}</FormAlert>
    </div>
  );
}
