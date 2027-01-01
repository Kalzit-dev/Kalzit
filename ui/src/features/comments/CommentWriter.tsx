import { useMutation } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Composer } from "../../components/Composer";
import { FormAlert } from "../../components/FormAlert";
import { useI18n } from "../../i18n/i18n";
import { shortcutText } from "../../shortcuts/registry";
import { errorMessage } from "../dashboards/ui/errors";
import { MAX_COMMENT_CHARS } from "./api";
import type { CommentsHub } from "./hub";
import { changeDraft, draftLength, EMPTY_DRAFT, type MentionDraft, toStored } from "./mentionText";
import "./comments.css";

interface CommentWriterProps {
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
          const next = changeDraft(draft, text);
          hub.drafts.set(place, next);
          setDraft(next);
          if (send.isError) send.reset();
        }}
        onSubmit={() => send.mutate(draft)}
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
    </div>
  );
}
