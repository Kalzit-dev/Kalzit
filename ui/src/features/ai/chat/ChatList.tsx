import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ContextMenu, useRowContextMenu } from "../../../components/ContextMenu";
import { ConfirmDialog } from "../../../components/Dialog";
import { ListSearch } from "../../../components/ListToolbar";
import { Skeleton } from "../../../components/Skeleton";
import { useI18n } from "../../../i18n/i18n";
import { loadFailure } from "../../../lib/loadFailure";
import { SEARCH_DELAY_MS } from "../../../lib/searchDelay";
import { LoadFailedNotice } from "../../../shell/LoadFailedNotice";
import { errorMessage } from "../../dashboards/ui/errors";
import { CHATS_KEY, type ChatSummary, chatsQuery, deleteChat } from "./api";
import { type Day, useWhen } from "./when";
import "./ask.css";

const DAYS = {
  today: "ai.chat.day.today",
  yesterday: "ai.chat.day.yesterday",
  older: "ai.chat.day.older",
} as const;

/**
 * The person's chats (board Ask091, frame 9): a search over their titles and the chats by day. In
 * the drawer, and beside the chat where there is room. Deleting is in a row's context menu and on
 * the page with all chats.
 */
export function ChatList({
  orgId,
  current,
  onOpen,
}: {
  orgId: string;
  /** The chat that shows. */
  current: string | undefined;
  /** A chat was chosen: the drawer closes. */
  onOpen?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const when = useWhen();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [deleting, setDeleting] = useState<ChatSummary | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search]);
  const list = useQuery(chatsQuery(orgId, q));
  const failure = loadFailure(list);
  const items = list.data?.items ?? [];
  const nameOf = (chat: ChatSummary) => chat.title || t("ai.chat.newChat");
  const remove = useMutation({
    mutationFn: (chat: ChatSummary) => deleteChat(orgId, chat.id),
    onSuccess: async (_, chat) => {
      setDeleting(null);
      if (chat.id === current) {
        await navigate({ to: "/ask", search: {} });
      }
      await queryClient.invalidateQueries({ queryKey: [CHATS_KEY, orgId, "list"] });
    },
  });
  const menu = useRowContextMenu((key) => {
    const chat = items.find((one) => one.id === key);
    return chat === undefined
      ? null
      : {
          title: nameOf(chat),
          entries: [
            {
              key: "delete",
              label: t("ai.chat.confirmDelete.confirm"),
              icon: "trash",
              danger: true,
              onSelect: () => setDeleting(chat),
            },
          ],
        };
  });
  const groups = (["today", "yesterday", "older"] as const)
    .map((day: Day) => ({ day, chats: items.filter((chat) => when.day(chat.updatedAt) === day) }))
    .filter((group) => group.chats.length > 0);
  return (
    <div className="ask-chats">
      <ListSearch label={t("ai.chat.search")} value={search} onChange={setSearch} />
      {failure !== null ? (
        <LoadFailedNotice text={t("ai.chat.historyFailed")} failure={failure} />
      ) : list.data === undefined ? (
        <Skeleton lines={4} />
      ) : items.length === 0 ? (
        <p className="ask-quiet">
          {t(q.trim() === "" ? "ai.chat.historyEmpty" : "ai.chat.noMatch")}
        </p>
      ) : (
        <div {...menu.trigger}>
          {groups.map(({ day, chats }) => (
            <section key={day} className="ask-chats__day" aria-label={t(DAYS[day])}>
              <h3 className="ask-label">{t(DAYS[day])}</h3>
              <ul className="ask-plain">
                {chats.map((chat) => (
                  <li key={chat.id} {...menu.row(chat.id)} className="ask-item">
                    <div className="ask-item__text">
                      <Link
                        to="/ask"
                        search={{ chat: chat.id }}
                        aria-current={chat.id === current ? "page" : undefined}
                        onClick={onOpen}
                      >
                        {nameOf(chat)}
                      </Link>
                      <p className="ask-quiet">
                        {[
                          day === "older" ? when.long(chat.updatedAt) : when.time(chat.updatedAt),
                          ...chat.datasources.map((source) => source.name),
                        ].join(" · ")}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <ContextMenu {...menu.props} />
        </div>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={t("ai.chat.confirmDelete.title")}
        confirmLabel={t("ai.chat.confirmDelete.confirm")}
        busy={remove.isPending}
        error={remove.isError ? errorMessage(t, remove.error) : null}
        onConfirm={() => deleting !== null && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      >
        {t("ai.chat.confirmDelete.text", { title: deleting === null ? "" : nameOf(deleting) })}
      </ConfirmDialog>
    </div>
  );
}

/** Under the chats: who sees them, for how long, and the page with all of them. */
export function ChatListFoot({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const list = useQuery(chatsQuery(orgId));
  const days = list.data?.retentionDays;
  return (
    <div className="ask-chats__foot">
      {days === undefined ? null : (
        <p className="ask-quiet">{t("ai.chat.historyLead", { days })}</p>
      )}
      <Link to="/ask/history">{t("ai.chat.historyManage")}</Link>
    </div>
  );
}
