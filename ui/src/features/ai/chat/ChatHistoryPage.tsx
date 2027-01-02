import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Breadcrumbs } from "../../../components/Breadcrumbs";
import { Button, buttonClass } from "../../../components/Button";
import { Checkbox } from "../../../components/Checkbox";
import { ContextMenu, useRowContextMenu } from "../../../components/ContextMenu";
import { ConfirmDialog } from "../../../components/Dialog";
import { EmptyState } from "../../../components/EmptyState";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { ListArea, ListStep } from "../../../components/ListArea";
import { ListSearch, ListToolbar } from "../../../components/ListToolbar";
import { Page, PageActions } from "../../../components/Page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../components/Table";
import { useI18n } from "../../../i18n/i18n";
import { loadFailure } from "../../../lib/loadFailure";
import { SEARCH_DELAY_MS } from "../../../lib/searchDelay";
import { useDocumentTitle } from "../../../lib/useDocumentTitle";
import { useCurrentOrg } from "../../../org/useOrg";
import { LoadFailedNotice } from "../../../shell/LoadFailedNotice";
import { errorMessage } from "../../dashboards/ui/errors";
import { CHATS_KEY, type ChatSummary, chatsQuery, deleteAllChats, deleteChat } from "./api";
import { daysLeft } from "./turn";
import { useWhen } from "./when";
import "./ask.css";

/** What a confirmation deletes: one chat, the chosen ones, or all. */
type Pending = { kind: "one"; chat: ChatSummary } | { kind: "selected" } | { kind: "all" };

/**
 * "Fragen > Verlauf" (board AI.dc.html, frame 11): the person's own chats, newest use first,
 * each with when it is deleted; search, open, delete one, the chosen or all.
 */
export function ChatHistoryPage() {
  const { t } = useI18n();
  useDocumentTitle("ai.chat.history");
  const org = useCurrentOrg();
  const orgId = org?.id ?? "";
  const queryClient = useQueryClient();
  const when = useWhen();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search]);
  const list = useQuery({ ...chatsQuery(orgId, q), enabled: org !== undefined });
  const failure = loadFailure(list);
  const remove = useMutation({
    mutationFn: async (what: Pending) => {
      if (what.kind === "all") {
        await deleteAllChats(orgId);
      } else if (what.kind === "one") {
        await deleteChat(orgId, what.chat.id);
      } else {
        for (const id of chosen) {
          await deleteChat(orgId, id);
        }
      }
    },
    onSuccess: async () => {
      setPending(null);
      setChosen(new Set());
      await queryClient.invalidateQueries({ queryKey: [CHATS_KEY, orgId] });
    },
  });
  const items = list.data?.items ?? [];
  const days = list.data?.retentionDays;
  const lead =
    days === undefined
      ? undefined
      : days === 0
        ? t("ai.chat.historyLeadNone")
        : t("ai.chat.historyLead", { days });
  const nameOf = (chat: ChatSummary) => chat.title || t("ai.chat.newChat");
  const leftOf = (chat: ChatSummary) => {
    const left = daysLeft(chat.expiresAt, Date.now());
    return left === 0
      ? t("ai.chat.lessThanDay")
      : left === 1
        ? t("ai.chat.dayLeft")
        : t("ai.chat.daysLeft", { count: left });
  };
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
              onSelect: () => setPending({ kind: "one", chat }),
            },
          ],
        };
  });

  function toggle(id: string) {
    const next = new Set(chosen);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setChosen(next);
  }

  const confirmTitle =
    pending === null
      ? ""
      : pending.kind === "one"
        ? t("ai.chat.confirmDelete.title")
        : pending.kind === "all"
          ? t("ai.chat.confirmDeleteAll.title")
          : t("ai.chat.confirmDeleteMany.title", { count: chosen.size });
  const confirmText =
    pending?.kind === "one"
      ? t("ai.chat.confirmDelete.text", { title: pending.chat.title || t("ai.chat.newChat") })
      : t("ai.chat.confirmDeleteMany.text");

  return (
    <Page title={t("ai.chat.history")} width="full" {...(lead === undefined ? {} : { lead })}>
      <Breadcrumbs
        crumbs={[
          { label: t("ai.chat.title"), link: { to: "/ask", search: {} } },
          { label: t("ai.chat.history") },
        ]}
      />
      <PageActions>
        {chosen.size > 0 ? (
          <Button onClick={() => setPending({ kind: "selected" })}>
            <Icon name="trash" />
            {t("ai.chat.deleteSelected", { count: chosen.size })}
          </Button>
        ) : null}
        {items.length > 0 ? (
          <Button variant="ghost" onClick={() => setPending({ kind: "all" })}>
            <Icon name="trash" />
            {t("ai.chat.deleteAll")}
          </Button>
        ) : null}
        <Link to="/ask" search={{}} className={buttonClass({ variant: "secondary" })}>
          <Icon name="plus" />
          {t("ai.chat.newChat")}
        </Link>
      </PageActions>
      <ListToolbar
        label={t("ai.chat.search")}
        result={
          list.data === undefined
            ? null
            : t(items.length === 1 ? "ai.chat.countOne" : "ai.chat.countMany", {
                count: items.length,
              })
        }
      >
        <ListSearch label={t("ai.chat.search")} value={search} onChange={setSearch} />
      </ListToolbar>
      {failure === null ? null : (
        <LoadFailedNotice text={t("ai.chat.historyFailed")} failure={failure} />
      )}
      {list.isSuccess && items.length === 0 ? (
        q.trim() === "" ? (
          // Its own text: the page's subtitle above already says who sees chats and how long.
          <EmptyState
            icon="history"
            title={t(days === 0 ? "ai.chat.historyOff" : "ai.chat.historyEmpty")}
          >
            {t(days === 0 ? "ai.chat.historyOffText" : "ai.chat.historyEmptyText")}
          </EmptyState>
        ) : (
          <p>{t("ai.chat.noMatch")}</p>
        )
      ) : null}
      {items.length === 0 ? null : (
        <ListArea {...menu.trigger}>
          <Table shared stack={false} className="ask-history">
            <TableHead>
              <TableRow>
                <TableHeader share="fit">
                  <Checkbox
                    checked={items.every((chat) => chosen.has(chat.id))}
                    onChange={(event) =>
                      setChosen(
                        new Set(event.currentTarget.checked ? items.map((chat) => chat.id) : []),
                      )
                    }
                    aria-label={t("ai.chat.selectAll")}
                  />
                </TableHeader>
                <TableHeader share="name">{t("ai.chat.column.chat")}</TableHeader>
                <TableHeader step={2}>{t("ai.chat.column.sources")}</TableHeader>
                <TableHeader step={2}>{t("ai.chat.column.updated")}</TableHeader>
                <TableHeader step={3}>{t("ai.chat.column.deletedIn")}</TableHeader>
                <TableHeader actions>
                  <span className="visually-hidden">{t("ai.chat.column.actions")}</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((chat) => {
                const title = nameOf(chat);
                return (
                  <TableRow key={chat.id} {...menu.row(chat.id)}>
                    <TableCell>
                      <Checkbox
                        checked={chosen.has(chat.id)}
                        onChange={() => toggle(chat.id)}
                        aria-label={t("ai.chat.selectChat", { title })}
                      />
                    </TableCell>
                    <TableCell>
                      <Link to="/ask" search={{ chat: chat.id }}>
                        {title}
                      </Link>
                      <ListStep until={2}>
                        <p className="ask-quiet">
                          {[
                            when.long(chat.updatedAt),
                            ...chat.datasources.map((source) => source.name),
                            leftOf(chat),
                          ].join(" · ")}
                        </p>
                      </ListStep>
                      <ListStep from={2} until={3}>
                        <p className="ask-quiet">{leftOf(chat)}</p>
                      </ListStep>
                    </TableCell>
                    <TableCell step={2} muted>
                      {chat.datasources.map((source) => source.name).join(", ")}
                    </TableCell>
                    <TableCell step={2} muted>
                      {when.long(chat.updatedAt)}
                    </TableCell>
                    <TableCell step={3} muted>
                      {leftOf(chat)}
                    </TableCell>
                    <TableCell actions>
                      <IconButton
                        icon="trash"
                        size="small"
                        label={t("ai.chat.deleteChat", { title })}
                        onClick={() => setPending({ kind: "one", chat })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <ContextMenu {...menu.props} />
        </ListArea>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={confirmTitle}
        confirmLabel={t("ai.chat.confirmDelete.confirm")}
        busy={remove.isPending}
        error={remove.isError ? errorMessage(t, remove.error) : null}
        onConfirm={() => pending !== null && remove.mutate(pending)}
        onCancel={() => setPending(null)}
      >
        {confirmText}
      </ConfirmDialog>
    </Page>
  );
}
