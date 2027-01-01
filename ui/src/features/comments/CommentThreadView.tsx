import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Ref, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { Prose } from "../../components/Prose";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { formatDateTime } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { showErrorToast, showToast } from "../../lib/toasts";
import { PersonAvatar } from "../../people/PersonAvatar";
import { relativeTime } from "../../shell/startData";
import { shortRangeLabel } from "../dashboards/rangeLabel";
import { toStoredAbsolute } from "../dashboards/timeRange";
import { errorMessage } from "../dashboards/ui/errors";
import {
  answerThread,
  type Comment,
  type CommentAccess,
  type CommentThread,
  changeComment,
  deleteComment,
  setResolved,
  type ThreadAnswer,
  type TimeSpan,
} from "./api";
import { CommentWriter } from "./CommentWriter";
import { applyAnswer, type CommentsScope, refreshAll } from "./cache";
import { isWriting, useWriting } from "./drafts";
import type { CommentsHub } from "./hub";
import { type MentionWords, mentionParts, toDraft } from "./mentionText";
import "./comments.css";

/** With more answers than this, those in the middle are folded. */
const ANSWERS_SHOWN = 2;

/** A time as "2 hours ago", with the date and time itself for who points at it. */
function When({ at, now }: { at: number; now: number }) {
  const { t, language, dateLocale, timeZone } = useI18n();
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={formatDateTime(dateLocale, at, zoneOption(timeZone))}
    >
      {relativeTime(format, at, now, t("comments.justNow"))}
    </time>
  );
}

function useMentionWords(): MentionWords {
  const { t } = useI18n();
  return { person: t("comments.deletedPerson"), team: t("comments.hiddenTeam") };
}

interface ThreadProps {
  scope: CommentsScope;
  hub: CommentsHub;
  thread: CommentThread;
  access: CommentAccess;
  selected: boolean;
  now: number;
  /** Shows the thread's time on the dashboard. */
  onRange: (span: TimeSpan) => void;
  /** Takes a thread with a time over as an annotation; absent without that right. */
  onAnnotate?: ((thread: CommentThread, text: string) => void) | undefined;
  ref?: Ref<HTMLElement> | undefined;
}

/** One thread: what it is about in time, its comments, and what can be done with it. */
export function CommentThreadView({
  scope,
  hub,
  thread,
  access,
  selected,
  now,
  onRange,
  onAnnotate,
  ref,
}: ThreadProps) {
  const { t, language, dateLocale, timeZone } = useI18n();
  const client = useQueryClient();
  const words = useMentionWords();
  const answerPlace = `answer:${thread.id}`;
  const [opened, setOpened] = useState(false);
  const answering = useWriting(hub.drafts, answerPlace, isWriting) || opened;
  const [unfolded, setUnfolded] = useState(false);
  const answerRef = useRef<HTMLButtonElement>(null);
  const { orgId, dashboardId } = scope;
  const [first, ...answers] = thread.comments;
  const resolved = thread.resolvedAt !== null;
  const firstName = first?.author?.name ?? t("comments.deletedPerson");
  const take = (answer: ThreadAnswer) => applyAnswer(client, scope, thread.id, answer);

  const resolve = useMutation({
    mutationFn: (done: boolean) => setResolved(orgId, dashboardId, thread.id, done),
    onSuccess: (answer, done) => {
      take(answer);
      if (hub.get().selected === thread.id) {
        hub.set({ selected: null, place: null });
      }
      showToast({
        message: t(done ? "comments.resolved" : "comments.reopened"),
        ...(done ? { undo: () => resolve.mutate(false) } : {}),
      });
    },
    onError: (error) => {
      showErrorToast(errorMessage(t, error));
      // Someone else may have been faster.
      void refreshAll(client, scope);
    },
  });

  const select = () => {
    const state = hub.get();
    if (state.selected !== thread.id) {
      const { panelId, timeRange } = thread;
      const place = panelId === null ? null : { panelId, span: timeRange };
      hub.set({ selected: thread.id, place });
    }
  };

  async function copyLink() {
    const url = new URL(`/dashboards/${encodeURIComponent(dashboardId)}`, window.location.origin);
    url.searchParams.set("comment", thread.id);
    try {
      await navigator.clipboard.writeText(url.href);
      showToast({ message: t("comments.linkCopied") });
    } catch {
      showErrorToast(t("comments.linkNotCopied"));
    }
  }

  const entries: ToolbarMenuEntry[] = [
    { key: "link", label: t("comments.copyLink"), icon: "copy", onSelect: () => void copyLink() },
  ];
  if (onAnnotate !== undefined && thread.timeRange !== null && first?.deletedAt === null) {
    const text = mentionParts(first.text, first.mentions, words)
      .map((part) => (typeof part === "string" ? part : `@${part.name}`))
      .join("");
    entries.push({
      key: "annotate",
      label: t("comments.toAnnotation"),
      onSelect: () => onAnnotate(thread, text),
    });
  }

  const folded = !unfolded && answers.length > ANSWERS_SHOWN ? answers.length - 1 : 0;
  const shown = folded === 0 ? answers : answers.slice(-1);
  const span = thread.timeRange;
  const line = (comment: Comment) => (
    <CommentView
      key={comment.id}
      scope={scope}
      hub={hub}
      comment={comment}
      access={access}
      locked={resolved}
      now={now}
      words={words}
      onAnswer={take}
    />
  );

  return (
    <article
      ref={ref}
      className={selected ? "comment-thread is-selected" : "comment-thread"}
      aria-label={t("comments.threadBy", { name: firstName })}
      aria-current={selected ? "true" : undefined}
      tabIndex={-1}
      onFocus={select}
    >
      {span === null ? null : (
        <div className="comment-thread__range">
          <Button
            variant="ghost"
            size="small"
            icon="clock"
            title={t("comments.showRange")}
            onClick={() => onRange(span)}
          >
            {shortRangeLabel(
              t,
              language,
              { from: toStoredAbsolute(span.from), to: toStoredAbsolute(span.to) },
              dateLocale,
              timeZone,
            )}
          </Button>
        </div>
      )}
      {first === undefined ? null : line(first)}
      {folded === 0 ? null : (
        <div className="comment-thread__more">
          <Button variant="ghost" size="small" onClick={() => setUnfolded(true)}>
            {t(folded === 1 ? "comments.moreAnswerOne" : "comments.moreAnswers", { count: folded })}
          </Button>
        </div>
      )}
      {shown.map(line)}
      {resolved && thread.resolvedAt !== null ? (
        <p className="comment-thread__resolved">
          {t("comments.resolvedBy", {
            name: thread.resolvedBy?.name ?? t("comments.deletedPerson"),
          })}{" "}
          <When at={thread.resolvedAt} now={now} />
        </p>
      ) : null}
      {access.mayWrite && answering && !resolved ? (
        <CommentWriter
          scope={scope}
          hub={hub}
          place={answerPlace}
          label={t("comments.answerTo", { name: firstName })}
          placeholder={t("comments.answerPlaceholder")}
          submitLabel={t("comments.answer")}
          focusOnOpen
          onSend={async (text) => take(await answerThread(orgId, dashboardId, thread.id, text))}
          onSent={() => {
            setOpened(false);
            requestAnimationFrame(() => answerRef.current?.focus());
          }}
          controls={
            <Button
              variant="ghost"
              size="small"
              onClick={() => {
                hub.drafts.forget(answerPlace);
                setOpened(false);
                requestAnimationFrame(() => answerRef.current?.focus());
              }}
            >
              {t("common.dialog.cancel")}
            </Button>
          }
        />
      ) : (
        <div className="comment-thread__actions">
          {!access.mayWrite || resolved ? null : (
            <Button ref={answerRef} variant="ghost" size="small" onClick={() => setOpened(true)}>
              {t("comments.answer")}
            </Button>
          )}
          {access.mayWrite ? (
            <Button
              variant="ghost"
              size="small"
              loading={resolve.isPending}
              onClick={() => resolve.mutate(!resolved)}
            >
              {t(resolved ? "comments.reopen" : "comments.resolve")}
            </Button>
          ) : null}
          {access.mayWrite || entries.length > 1 ? (
            <div className="comment-thread__menu">
              <ToolbarMenu
                label={t("comments.threadMenu", { name: firstName })}
                icon="more"
                size="small"
                entries={entries}
              />
            </div>
          ) : (
            // All that is left to a reader: no menu for a single entry.
            <Button variant="ghost" size="small" onClick={() => void copyLink()}>
              {t("comments.copyLink")}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

interface CommentViewProps {
  scope: CommentsScope;
  hub: CommentsHub;
  comment: Comment;
  access: CommentAccess;
  /** The thread is done: nothing in it changes until it is open again. */
  locked: boolean;
  now: number;
  words: MentionWords;
  onAnswer: (answer: ThreadAnswer) => void;
}

function CommentView({
  scope,
  hub,
  comment,
  access,
  locked,
  now,
  words,
  onAnswer,
}: CommentViewProps) {
  const { t } = useI18n();
  const { orgId, dashboardId } = scope;
  const place = `edit:${comment.id}`;
  const [opened, setOpened] = useState(false);
  const editing = useWriting(hub.drafts, place, isWriting) || opened;
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteComment(orgId, dashboardId, comment.id),
    onSuccess: (answer) => {
      setDeleting(false);
      onAnswer(answer);
      showToast({ message: t("comments.deleted") });
    },
  });
  const name = comment.author?.name ?? t("comments.deletedPerson");

  if (comment.deletedAt !== null) {
    return (
      <p className="comment comment--deleted">
        {t("comments.deletedBy", {
          name: comment.deletedBy?.name ?? t("comments.deletedPerson"),
        })}
      </p>
    );
  }

  const entries: ToolbarMenuEntry[] = [];
  if (comment.own && access.mayWrite && !locked) {
    entries.push({
      key: "edit",
      label: t("comments.edit"),
      icon: "edit",
      onSelect: () => setOpened(true),
    });
  }
  if (comment.own || access.mayModerate) {
    entries.push({
      key: "delete",
      label: t("comments.delete"),
      icon: "trash",
      danger: true,
      onSelect: () => setDeleting(true),
    });
  }
  const stopEditing = () => {
    hub.drafts.forget(place);
    setOpened(false);
  };

  return (
    <div className="comment">
      <div className="comment__head">
        {comment.author === null ? (
          <Avatar gone name={name} />
        ) : (
          <PersonAvatar id={comment.author.id} name={name} />
        )}
        <strong className="comment__author truncate" title={name}>
          {name}
        </strong>
        <span className="comment__when">
          <When at={comment.createdAt} now={now} />
          {comment.editedAt === null ? null : ` · ${t("comments.edited")}`}
        </span>
        {entries.length === 0 ? null : (
          <div className="comment__menu">
            <ToolbarMenu
              label={t("comments.commentMenu", { name })}
              icon="more"
              size="small"
              entries={entries}
            />
          </div>
        )}
      </div>
      <div className="comment__body">
        {editing ? (
          <CommentWriter
            scope={scope}
            hub={hub}
            place={place}
            label={t("comments.editLabel")}
            submitLabel={t("comments.save")}
            initial={toDraft(comment.text, comment.mentions, words)}
            whole
            focusOnOpen
            onSend={async (text) =>
              onAnswer(await changeComment(orgId, dashboardId, comment.id, text))
            }
            onSent={stopEditing}
            controls={
              <Button variant="ghost" size="small" onClick={stopEditing}>
                {t("common.dialog.cancel")}
              </Button>
            }
          />
        ) : (
          <Prose
            text={comment.text}
            mention={(kind, id) => {
              const known = comment.mentions.find((m) => m.kind === kind && m.id === id);
              return known?.name ?? (kind === "team" ? words.team : words.person);
            }}
          />
        )}
      </div>
      {deleting ? (
        <ConfirmDialog
          title={t("comments.deleteTitle")}
          confirmLabel={t("comments.delete")}
          busy={remove.isPending}
          error={remove.isError ? errorMessage(t, remove.error) : undefined}
          onConfirm={() => remove.mutate()}
          onCancel={() => setDeleting(false)}
        >
          {t("comments.deleteText")}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
