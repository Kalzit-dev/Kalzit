import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { IconButton } from "../../components/IconButton";
import { Notice } from "../../components/Notice";
import { Skeleton } from "../../components/Skeleton";
import { TabPanel, Tabs } from "../../components/Tabs";
import { Tag } from "../../components/Tag";
import { ToolbarMenu } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { useMinuteClock } from "../alerting/silenceModel";
import { panelIcon } from "../dashboards/panelIcons";
import { errorMessage } from "../dashboards/ui/errors";
import { type CommentThread, createThread, type ReadOnly, type TimeSpan } from "./api";
import { CommentThreadView } from "./CommentThreadView";
import { CommentWriter } from "./CommentWriter";
import { applyAnswer, type CommentsScope, listQuery, threadQuery } from "./cache";
import { newPlace, useWriting } from "./drafts";
import { type CommentsHub, useCommentsState } from "./hub";
import { spanLabel } from "./spanLabel";
import { useLost } from "./useLost";
import "./comments.css";

export interface CommentsDrawerProps {
  scope: CommentsScope;
  hub: CommentsHub;
  /** The dashboard's panels as they are now, in reading order. */
  panels: readonly { id: string; title: string; type: string }[];
  /** The time the dashboard shows. */
  range: TimeSpan;
  /** The dashboard comes from files: what comments have to do with that. */
  managed: boolean;
  onRange: (span: TimeSpan) => void;
  onAnnotate?: ((thread: CommentThread, text: string) => void) | undefined;
}

const READ_ONLY = {
  permission: "comments.readOnly.permission",
  organization: "comments.readOnly.organization",
  trash: "comments.readOnly.trash",
} as const satisfies Record<ReadOnly, string>;

interface ThreadGroup {
  key: string;
  title: string;
  threads: CommentThread[];
}

/** Threads under what they are about, the group with the newest thread first. */
export function groupThreads(
  threads: readonly CommentThread[],
  titleOf: (thread: CommentThread) => string,
): ThreadGroup[] {
  const groups = new Map<string, ThreadGroup>();
  for (const thread of threads) {
    const key = thread.panelId ?? "";
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { key, title: titleOf(thread), threads: [thread] });
    } else {
      group.threads.push(thread);
    }
  }
  return [...groups.values()];
}

/**
 * The comments of a dashboard (board Together092): a column beside the panels, over their edge
 * where the window is narrower, and a sheet from below on a phone. Never modal beside the panels,
 * so a person reads the comments and works with the dashboard at once.
 */
export default function CommentsDrawer({
  scope,
  hub,
  panels,
  range,
  managed,
  onRange,
  onAnnotate,
}: CommentsDrawerProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const now = useMinuteClock();
  const tabsId = useId();
  const clockRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLElement>(null);
  const { access, counts, filter, selected, target, focus } = useCommentsState(hub);
  const list = useInfiniteQuery(listQuery(scope, filter));
  useLost(scope, hub, list.error);
  const threads = list.data?.pages.flatMap((page) => page.items) ?? [];
  // A link names a thread, or an answer in it. The thread may be resolved or on a later page: it stands first then.
  const chosen = (thread: CommentThread) =>
    thread.id === selected || thread.comments.some(({ id }) => id === selected);
  const missing = selected !== null && list.data !== undefined && !threads.some(chosen);
  const linked = useQuery({ ...threadQuery(scope, selected ?? ""), enabled: missing });
  const first = missing ? (linked.data?.thread ?? null) : null;
  const gone = missing && (linked.isError || (linked.data !== undefined && first === null));
  const found = selected === null ? null : (threads.find(chosen) ?? first);

  const titles = new Map(panels.map((panel) => [panel.id, panel.title]));
  const types = new Map(panels.map((panel) => [panel.id, panel.type]));
  const named = (title: string) => (title === "" ? t("dashboards.panel.untitled") : title);
  const titleOf = (thread: CommentThread): string => {
    if (thread.panelId === null) return t("comments.wholeDashboard");
    const title = titles.get(thread.panelId);
    return title === undefined
      ? t("comments.panelGone", { title: named(thread.panelTitle ?? "") })
      : named(title);
  };
  const groups = groupThreads(first === null ? threads : [first, ...threads], titleOf);

  const { at, request } = focus;
  useEffect(() => {
    if (request === 0) return;
    (at === "compose" && writerRef.current !== null ? writerRef : bodyRef).current?.focus();
  }, [at, request]);
  // The thread of a link is selected and comes into view once, when it has arrived.
  const shownRequest = useRef(0);
  useEffect(() => {
    if (at === "thread" && found !== null && shownRequest.current !== request) {
      shownRequest.current = request;
      hub.select(found);
      threadRef.current?.focus({ preventScroll: true });
      threadRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [at, found, hub, request]);

  const targetTitle = target === null ? undefined : titles.get(target);
  const about = targetTitle === undefined ? null : target;
  const place = newPlace(about);
  const span = useWriting(hub.drafts, place, (writing) => writing.span);
  const filterTitle = filter.panelId === null ? undefined : titles.get(filter.panelId);
  const filterBy = (panelId: string | null) =>
    hub.set({
      filter: { ...filter, panelId },
      selected: null,
      place: panelId === null ? null : { panelId, span: null },
      target: panelId,
    });
  const writes =
    about === null
      ? t("comments.write.dashboard")
      : t("comments.write.panel", { title: named(targetTitle ?? "") });

  return (
    <Drawer
      docked
      open
      edge="bottom"
      className="comments-drawer"
      title={
        filterTitle === undefined
          ? t("comments.title")
          : t("comments.titlePanel", { title: named(filterTitle) })
      }
      onClose={hub.close}
      headerEnd={
        <ToolbarMenu
          icon="filter"
          label={t("comments.filter.panel", {
            title:
              filter.panelId === null ? t("comments.filter.allPanels") : named(filterTitle ?? ""),
          })}
          active={filter.panelId !== null}
          entries={[null, ...panels].map((panel) => ({
            kind: "radio" as const,
            key: panel?.id ?? "",
            label: panel === null ? t("comments.filter.allPanels") : named(panel.title),
            checked: filter.panelId === (panel?.id ?? null),
            onSelect: () => filterBy(panel?.id ?? null),
          }))}
        />
      }
      headerBelow={
        <Tabs
          size="small"
          label={t("comments.filter.state")}
          idBase={tabsId}
          value={filter.state}
          onChange={(state) =>
            hub.set({ filter: { ...filter, state }, selected: null, place: null })
          }
          tabs={[
            { key: "open", label: t("comments.filter.open"), count: counts?.open ?? 0 },
            { key: "resolved", label: t("comments.filter.resolved"), count: counts?.resolved ?? 0 },
          ]}
        />
      }
      footer={
        access === null ? null : access.mayWrite ? (
          <CommentWriter
            scope={scope}
            hub={hub}
            key={place}
            place={place}
            label={writes}
            placeholder={writes}
            submitLabel={t("comments.write.send")}
            fieldRef={writerRef}
            onSend={async (text, timeRange) => {
              const answer = await createThread(scope.orgId, scope.dashboardId, {
                text,
                panelId: about,
                timeRange,
              });
              if (answer.thread !== null) {
                applyAnswer(client, scope, answer.thread.id, answer);
                if (hub.get().filter.state === "resolved") {
                  hub.set({ filter: { ...hub.get().filter, state: "open" } });
                }
              }
            }}
            controls={
              <>
                <IconButton
                  ref={clockRef}
                  icon="clock"
                  size="small"
                  label={t("comments.write.span")}
                  detail={t("comments.write.spanHint")}
                  pressed={span !== null}
                  onClick={() => hub.drafts.set(place, { span: span === null ? range : null })}
                />
                {span === null ? null : (
                  <Tag
                    icon="clock"
                    removeLabel={t("comments.write.spanRemove")}
                    onRemove={() => {
                      hub.drafts.set(place, { span: null });
                      clockRef.current?.focus();
                    }}
                  >
                    {spanLabel(i18n, span, now)}
                  </Tag>
                )}
                {about === null ? null : (
                  <Button variant="ghost" size="small" onClick={() => hub.compose(null)}>
                    {t("comments.write.toDashboard")}
                  </Button>
                )}
              </>
            }
          />
        ) : (
          <p className="comments-drawer__read-only">
            {t(READ_ONLY[access.readOnly ?? "permission"])}
          </p>
        )
      }
    >
      <TabPanel idBase={tabsId} value={filter.state}>
        <div ref={bodyRef} className="comments-drawer__body" tabIndex={-1}>
          {managed ? <Notice>{t("comments.managed")}</Notice> : null}
          {gone ? <Notice role="status">{t("comments.threadGone")}</Notice> : null}
          {list.isPending ? (
            <Skeleton lines={4} />
          ) : list.isError && list.data === undefined ? (
            <Notice
              tone="danger"
              role="alert"
              actions={
                <Button size="small" onClick={() => void list.refetch()}>
                  {t("comments.retry")}
                </Button>
              }
            >
              {errorMessage(t, list.error)}
            </Notice>
          ) : groups.length === 0 ? (
            <EmptyState
              icon="channel"
              title={t(
                filter.state === "open" ? "comments.empty.title" : "comments.empty.titleResolved",
              )}
            >
              {t(
                filter.state === "resolved"
                  ? "comments.empty.textResolved"
                  : access?.mayWrite === true
                    ? "comments.empty.text"
                    : "comments.empty.textReader",
              )}
            </EmptyState>
          ) : (
            groups.map((group) => (
              <section
                key={group.key}
                className="comments-drawer__group"
                // Not the panel's own name, which its region has already.
                aria-label={t("comments.groupLabel", { title: group.title })}
              >
                {group.threads.map((thread) => (
                  <CommentThreadView
                    key={thread.id}
                    ref={chosen(thread) ? threadRef : undefined}
                    scope={scope}
                    hub={hub}
                    thread={thread}
                    access={access ?? { mayWrite: false, readOnly: null, mayModerate: false }}
                    about={group.title}
                    icon={
                      thread.panelId === null
                        ? "dashboards"
                        : titles.has(thread.panelId)
                          ? panelIcon(types.get(thread.panelId) ?? "")
                          : "channel"
                    }
                    selected={chosen(thread)}
                    now={now}
                    onRange={onRange}
                    onAnnotate={onAnnotate}
                  />
                ))}
              </section>
            ))
          )}
          {list.hasNextPage ? (
            <Button
              size="small"
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t("comments.older")}
            </Button>
          ) : null}
          <span className="visually-hidden" role="status">
            {counts === null ? null : t("comments.announce", { count: counts.open })}
          </span>
        </div>
      </TabPanel>
    </Drawer>
  );
}
