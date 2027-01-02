import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { type ReactNode, type Ref, useRef, useState, useSyncExternalStore } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import type { IconName } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { Prose } from "../../components/Prose";
import { Tag } from "../../components/Tag";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { formatDateTime } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { showErrorToast, showToast } from "../../lib/toasts";
import { PersonAvatar } from "../../people/PersonAvatar";
import { relativeTime } from "../../shell/startData";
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
import { spanLabel } from "./spanLabel";
import "./comments.css";

const appRoute = getRouteApi("/_app");

/** So many of those who answered are shown under a thread that is not chosen. */
const FACES = 2;

/**
 * How long ago, with the date and time itself for who points at it: "2 hr. ago", or beside a name
 * (`brief`) only "2 hr".
 */
function When({ at, now, brief = false }: { at: number; now: number; brief?: boolean }) {
  const { t, language, dateLocale, timeZone } = useI18n();
  const ago = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  const format: Pick<Intl.RelativeTimeFormat, "format"> = {
    format: (value, unit) =>
      !brief || unit === "day"
        ? ago.format(value, unit)
        : new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(
            Math.abs(value),
          ),
  };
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

/** Before a thread leaves the list: the focus on its button goes to the thread after it, or before. */
function passFocus(button: HTMLElement | null): void {
  if (button === null || document.activeElement !== button) return;
  const body = button.closest<HTMLElement>(".comments-drawer__body");
  const heads = [
    ...(body?.querySelectorAll<HTMLElement>(".comment-thread__about h3 button") ?? []),
  ];
  const at = heads.findIndex((head) => head.closest("article")?.contains(button));
  (heads[at + 1] ?? heads[at - 1] ?? body)?.focus();
}

interface ThreadProps {
  scope: CommentsScope;
  hub: CommentsHub;
  thread: CommentThread;
  /** What it is about, in words and as a sign: the panel, or the whole dashboard. */
  about: string;
  icon: IconName;
  access: CommentAccess;
  selected: boolean;
  now: number;
  /** Shows the thread's time on the dashboard. */
  onRange: (span: TimeSpan) => void;
  /** Takes a thread with a time over as an annotation; absent without that right. */
  onAnnotate?: ((thread: CommentThread, text: string) => void) | undefined;
  ref?: Ref<HTMLElement> | undefined;
}

/**
 * One thread: what it is about, its first comment, and, once it is chosen, its answers and the
 * field for the next one.
 */
export function CommentThreadView({
  scope,
  hub,
  thread,
  about,
  icon,
  access,
  selected,
  now,
  onRange,
  onAnnotate,
  ref,
}: ThreadProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { me } = appRoute.useRouteContext();
  const client = useQueryClient();
  const words = useMentionWords();
  const answerPlace = `answer:${thread.id}`;
  const answering = useWriting(hub.drafts, answerPlace, isWriting);
  // A change that was begun in an answer stays in sight.
  const changing = () => thread.comments.some(({ id }) => isWriting(hub.drafts.get(`edit:${id}`)));
  const open = useSyncExternalStore(hub.drafts.subscribe, changing, changing) || selected;
  const { orgId, dashboardId } = scope;
  const [first, ...answers] = thread.comments;
  const resolved = thread.resolvedAt !== null;
  const firstName = first?.author?.name ?? t("comments.deletedPerson");
  const take = (answer: ThreadAnswer) => applyAnswer(client, scope, thread.id, answer);

  const doneRef = useRef<HTMLButtonElement>(null);
  const resolve = useMutation({
    mutationFn: (done: boolean) => setResolved(orgId, dashboardId, thread.id, done),
    onSuccess: (answer, done) => {
      passFocus(doneRef.current);
      take(answer);
      if (selected) hub.select(null);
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

  const select = () => hub.select(thread);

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

  const span = thread.timeRange;
  const last = answers.at(-1);
  const faces = new Map(
    answers
      .toReversed()
      .flatMap(({ author }) => (author === null ? [] : [[author.id, author] as const])),
  );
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
      threadEntries={comment === first ? entries : []}
      onAnswer={take}
    />
  );

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: with the keyboard the button in its head chooses it
    <article
      ref={ref}
      className={selected ? "comment-thread is-selected" : "comment-thread"}
      aria-label={t("comments.threadBy", { name: firstName })}
      aria-current={selected ? "true" : undefined}
      tabIndex={-1}
      onClick={({ target, currentTarget }) => {
        // Not what its buttons do, nor a menu or dialog of it, which stands elsewhere.
        const inside = target instanceof Element && currentTarget.contains(target);
        if (inside && !selected && target.closest("a, button") === null) select();
      }}
      onInput={() => {
        // So its field stays under the hand, also once it is empty again.
        if (!selected) select();
      }}
    >
      <div className="comment-thread__head">
        <div className="comment-thread__about">
          <h3>
            <Button
              variant="ghost"
              size="small"
              icon={icon}
              aria-expanded={open}
              onClick={() => hub.select(selected ? null : thread)}
            >
              <span className="truncate" title={about}>
                {about}
              </span>
            </Button>
          </h3>
          {span === null ? null : (
            <Tag icon="clock" title={t("comments.showRange")} onPress={() => onRange(span)}>
              {spanLabel(i18n, span, now)}
            </Tag>
          )}
        </div>
        {access.mayWrite ? (
          <div className="comment-thread__done">
            <IconButton
              ref={doneRef}
              icon={resolved ? "undo" : "check"}
              label={t(resolved ? "comments.reopen" : "comments.resolve")}
              shape="round"
              onClick={() => {
                if (!resolve.isPending) resolve.mutate(!resolved);
              }}
            />
          </div>
        ) : null}
      </div>
      <div className="comment-thread__talk">
        {first === undefined ? null : line(first)}
        {open ? answers.map(line) : null}
      </div>
      {open || last === undefined ? null : (
        <div className="comment-thread__more">
          {[...faces.values()].slice(0, FACES).map(({ id, name }) => (
            <PersonAvatar key={id} id={id} name={name} size="small" />
          ))}
          <Button
            variant="ghost"
            size="small"
            detail={
              <>
                {t("comments.lastAnswer")} <When at={last.createdAt} now={now} />
              </>
            }
            onClick={({ currentTarget }) => {
              // The button goes with the line; the thread it opens takes the focus.
              currentTarget.closest("article")?.focus({ preventScroll: true });
              select();
            }}
          >
            {t(answers.length === 1 ? "comments.answersOne" : "comments.answers", {
              count: answers.length,
            })}
          </Button>
        </div>
      )}
      {resolved && thread.resolvedAt !== null ? (
        <p className="comment-thread__resolved">
          {t("comments.resolvedBy", {
            name: thread.resolvedBy?.name ?? t("comments.deletedPerson"),
          })}{" "}
          <When at={thread.resolvedAt} now={now} />
        </p>
      ) : null}
      {access.mayWrite && !resolved && (open || answering) ? (
        <CommentWriter
          scope={scope}
          hub={hub}
          place={answerPlace}
          label={t("comments.answerTo", { name: firstName })}
          placeholder={t("comments.answerPlaceholder")}
          submitLabel={t("comments.answer")}
          lead={<PersonAvatar id={me.id} name={me.name} />}
          compact
          onSend={async (text) => take(await answerThread(orgId, dashboardId, thread.id, text))}
        />
      ) : null}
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
  /** What its menu offers for the whole thread: on the first comment. */
  threadEntries: readonly ToolbarMenuEntry[];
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
  threadEntries,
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
  const menu = (own: readonly ToolbarMenuEntry[]): ReactNode =>
    own.length === 0 ? null : (
      <div className="comment__menu">
        <ToolbarMenu
          label={t("comments.commentMenu", { name })}
          icon="more"
          size="small"
          entries={own}
        />
      </div>
    );

  if (comment.deletedAt !== null) {
    return (
      <div className="comment comment--deleted">
        <div className="comment__head">
          <p>
            {t("comments.deletedBy", {
              name: comment.deletedBy?.name ?? t("comments.deletedPerson"),
            })}
          </p>
          {menu(threadEntries)}
        </div>
      </div>
    );
  }

  const stopEditing = () => {
    hub.drafts.forget(place);
    setOpened(false);
  };

  return (
    <div className="comment">
      {comment.author === null ? (
        <Avatar gone name={name} size="large" />
      ) : (
        <PersonAvatar id={comment.author.id} name={name} size="large" />
      )}
      <div className="comment__head">
        <strong className="comment__author truncate" title={name}>
          {name}
        </strong>
        <span className="comment__when">
          <When at={comment.createdAt} now={now} brief />
          {comment.editedAt === null ? null : ` · ${t("comments.edited")}`}
        </span>
        {menu([...entries, ...threadEntries])}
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
