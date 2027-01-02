import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BackLink } from "../../components/BackLink";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { FormAlert } from "../../components/FormAlert";
import { Page } from "../../components/Page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { useI18n } from "../../i18n/i18n";
import { usePageFailure } from "../../lib/loadFailure";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { OrgUnavailable } from "../../org/OrgUnavailable";
import { useCurrentOrg, useOrgLoadFailure, useOrgPermissions } from "../../org/useOrg";
import {
  DASHBOARDS_KEY,
  FOLDERS_KEY,
  fetchDashboards,
  fetchTrashedFolders,
  foldersQuery,
  purgeDashboard,
  purgeFolder,
  restoreDashboard,
  restoreFolder,
} from "./api";
import "./dashboards.css";
import { dateTimeFormat } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import "./ui/shared.css";
import { errorMessage } from "./ui/errors";

export function TrashPage() {
  const { t } = useI18n();
  useDocumentTitle("dashboards.trash.title");
  const org = useCurrentOrg();
  const permissions = useOrgPermissions();
  const orgLoad = useOrgLoadFailure();
  let body = null;
  if (org !== undefined && permissions.has("dashboards:delete")) {
    body = <TrashList orgId={org.id} canFolders={permissions.has("folders:write")} />;
  } else if (orgLoad.failed) {
    body = <OrgUnavailable onRetry={orgLoad.retry} />;
  } else if (permissions.loaded) {
    body = (
      <EmptyState icon="lock" title={t("dashboards.forbidden.title")}>
        {t("dashboards.trash.forbidden")}
      </EmptyState>
    );
  }
  return (
    <Page
      title={t("dashboards.trash.title")}
      lead={t("dashboards.trash.lead")}
      width="full"
      back={
        <BackLink link={{ to: "/dashboards", search: {} }}>{t("dashboards.backToList")}</BackLink>
      }
    >
      <Breadcrumbs
        crumbs={[
          { label: t("dashboards.title"), link: { to: "/dashboards", search: {} } },
          { label: t("dashboards.trash.title") },
        ]}
      />
      {body}
    </Page>
  );
}

interface TrashItem {
  kind: "folder" | "dashboard";
  id: string;
  name: string;
  deletedAt: number | null;
}

/** Trashed folders (each with what was trashed with it) and dashboards: restore or purge. */
function TrashList({ orgId, canFolders }: { orgId: string; canFolders: boolean }) {
  const { t, dateLocale, timeZone } = useI18n();
  const queryClient = useQueryClient();
  const [purging, setPurging] = useState<TrashItem | null>(null);
  const dashboardsKey = [DASHBOARDS_KEY, orgId, "trash"];
  const dashboards = useInfiniteQuery({
    queryKey: dashboardsKey,
    queryFn: ({ pageParam, signal }) =>
      fetchDashboards(orgId, { trashed: true, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const foldersKey = [FOLDERS_KEY, orgId, "trash"];
  const folders = useQuery({
    queryKey: foldersKey,
    queryFn: ({ signal }) => fetchTrashedFolders(orgId, signal),
    enabled: canFolders,
  });
  const dashboardsFailure = usePageFailure(dashboards, dashboardsKey);
  const foldersFailure = usePageFailure(folders, foldersKey);
  // Folders not in the trash: a dashboard whose folder is among them was not trashed with a
  // folder, whatever the time.
  const liveFolders = useQuery({ ...foldersQuery(orgId), enabled: canFolders });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
    await queryClient.invalidateQueries({ queryKey: [FOLDERS_KEY, orgId] });
  };
  const restore = useMutation({
    mutationFn: (item: TrashItem) =>
      item.kind === "folder" ? restoreFolder(orgId, item.id) : restoreDashboard(orgId, item.id),
    onSuccess: refresh,
  });
  const purge = useMutation({
    mutationFn: (item: TrashItem) =>
      item.kind === "folder" ? purgeFolder(orgId, item.id) : purgeDashboard(orgId, item.id),
    onSuccess: async () => {
      setPurging(null);
      await refresh();
    },
  });
  const format = dateTimeFormat(dateLocale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...zoneOption(timeZone),
  });

  if (dashboards.isPending || (canFolders && (folders.isPending || liveFolders.isPending))) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  const failure = dashboardsFailure ?? (canFolders ? foldersFailure : null);
  if (failure !== null) {
    return <FormAlert>{errorMessage(t, failure.error)}</FormAlert>;
  }
  if (dashboards.data === undefined) {
    return <p className="loading">{t("common.loading")}</p>;
  }
  // A folder is trashed with everything below it at one moment and restored the same way. A
  // dashboard goes with a listed folder when both were trashed at that moment and its folder is
  // that folder or lies below it, which shows as a folder that is no longer live. Every other
  // trashed dashboard is listed on its own, whether or not its folder is in the caller's list.
  const trashedAt = new Map((folders.data ?? []).map((f) => [f.deletedAt, f.id]));
  const live = new Set((liveFolders.data ?? []).map((f) => f.id));
  const wentWithFolder = (d: { folderId: string | null; deletedAt: number | null }) => {
    const folder = trashedAt.get(d.deletedAt);
    return (
      folder !== undefined &&
      d.folderId !== null &&
      (d.folderId === folder || !live.has(d.folderId))
    );
  };
  const items: TrashItem[] = [
    ...(folders.data ?? []).map((f) => ({
      kind: "folder" as const,
      id: f.id,
      name: f.name,
      deletedAt: f.deletedAt,
    })),
    ...dashboards.data.pages
      .flatMap((page) => page.items)
      .filter((d) => !wentWithFolder(d))
      .map((d) => ({
        kind: "dashboard" as const,
        id: d.id,
        name: d.title === "" ? t("dashboards.untitled") : d.title,
        deletedAt: d.deletedAt,
      })),
  ];
  if (items.length === 0) {
    return (
      <EmptyState icon="trash" title={t("dashboards.trash.empty")}>
        {t("dashboards.trash.emptyText")}
      </EmptyState>
    );
  }
  const failed = restore.error ?? purge.error;
  return (
    <div className="versions">
      <FormAlert>{failed === null ? null : errorMessage(t, failed)}</FormAlert>
      <TableScroll title={t("dashboards.trash.title")}>
        <Table stack shared>
          <TableHead>
            <TableRow>
              <TableHeader share="name">{t("dashboards.trash.name")}</TableHeader>
              <TableHeader>{t("dashboards.trash.kind")}</TableHeader>
              <TableHeader>{t("dashboards.trash.deletedAt")}</TableHeader>
              <TableHeader actions>
                <span className="visually-hidden">{t("dashboards.history.actions")}</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((item) => (
              <TableRow key={`${item.kind}:${item.id}`}>
                <TableCell>{item.name}</TableCell>
                <TableCell label={t("dashboards.trash.kind")}>
                  {item.kind === "folder"
                    ? t("dashboards.trash.kindFolder")
                    : t("dashboards.trash.kindDashboard")}
                </TableCell>
                <TableCell label={t("dashboards.trash.deletedAt")}>
                  {item.deletedAt === null ? "" : format.format(item.deletedAt)}
                </TableCell>
                <TableCell actions>
                  <Button
                    size="small"
                    onClick={() => restore.mutate(item)}
                    disabled={restore.isPending}
                    aria-label={t("dashboards.trash.restoreNamed", { title: item.name })}
                  >
                    {t("dashboards.trash.restore")}
                  </Button>{" "}
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => setPurging(item)}
                    aria-label={t("dashboards.trash.purgeNamed", { title: item.name })}
                  >
                    {t("dashboards.trash.purge")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
      {dashboards.isFetchNextPageError ? (
        <FormAlert>{errorMessage(t, dashboards.error)}</FormAlert>
      ) : null}
      {dashboards.hasNextPage ? (
        <Button
          onClick={() => void dashboards.fetchNextPage()}
          disabled={dashboards.isFetchingNextPage}
        >
          {t("dashboards.loadMore")}
        </Button>
      ) : null}
      {purging === null ? null : (
        <ConfirmDialog
          title={t("dashboards.trash.purgeTitle")}
          confirmLabel={t("dashboards.trash.purgeConfirm")}
          onCancel={() => {
            purge.reset();
            setPurging(null);
          }}
          onConfirm={() => purge.mutate(purging)}
          busy={purge.isPending}
          error={purge.isError ? errorMessage(t, purge.error) : undefined}
        >
          {purging.kind === "folder"
            ? t("dashboards.trash.purgeFolderText", { title: purging.name })
            : t("dashboards.trash.purgeText", { title: purging.name })}
        </ConfirmDialog>
      )}
    </div>
  );
}
