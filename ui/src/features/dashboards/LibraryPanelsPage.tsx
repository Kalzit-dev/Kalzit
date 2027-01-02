import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { isApiError } from "../../api/client";
import { BackLink } from "../../components/BackLink";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { Disclosure } from "../../components/Disclosure";
import { EmptyState } from "../../components/EmptyState";
import { FieldHint, Input } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Page, PageActions } from "../../components/Page";
import { useI18n } from "../../i18n/i18n";
import { isMissing, loadFailure } from "../../lib/loadFailure";
import { SEARCH_DELAY_MS } from "../../lib/searchDelay";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useCurrentOrg } from "../../org/useOrg";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { foldersQuery } from "./api";
import {
  deleteLibraryPanel,
  fetchLibraryPanels,
  fetchLibraryUses,
  LIBRARY_PANELS_KEY,
  type LibraryPanel,
} from "./featuresApi";
import "./ui/shared.css";
import { errorMessage } from "./ui/errors";
import "./dashboards.css";
import "./dashboardTools.css";

/**
 * Library panels of the organization that the viewer may see. They are added to dashboards and
 * changed from a dashboard's edit mode; here they are found, their uses listed and unused ones
 * deleted.
 */
export function LibraryPanelsPage() {
  const { t } = useI18n();
  useDocumentTitle("libraryPanels.title");
  const org = useCurrentOrg();
  return (
    <Page
      title={t("libraryPanels.title")}
      lead={t("libraryPanels.lead")}
      width="full"
      back={
        <BackLink link={{ to: "/dashboards", search: {} }}>{t("dashboards.backToList")}</BackLink>
      }
    >
      <Breadcrumbs
        crumbs={[
          { label: t("dashboards.title"), link: { to: "/dashboards", search: {} } },
          { label: t("libraryPanels.title") },
        ]}
      />
      {org === undefined ? null : <LibraryList orgId={org.id} />}
    </Page>
  );
}

function LibraryList({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const searchId = useId();
  // The search asks the server once typing pauses, not for every letter.
  const [searched, setSearched] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearched(q), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  const [deleting, setDeleting] = useState<LibraryPanel | null>(null);
  const folders = useQuery(foldersQuery(orgId));
  const list = useQuery({
    queryKey: [LIBRARY_PANELS_KEY, orgId, "list", searched],
    queryFn: ({ signal }) => fetchLibraryPanels(orgId, searched, signal),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteLibraryPanel(orgId, id),
    onSuccess: async () => {
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: [LIBRARY_PANELS_KEY, orgId] });
    },
  });
  // The question about one panel never opens with the error of the one before it.
  const ask = (panel: LibraryPanel | null) => {
    remove.reset();
    setDeleting(panel);
  };
  const items = list.data ?? [];
  const failure = loadFailure(list);
  const folderName = (id: string | null) =>
    id === null
      ? t("dashboards.folders.none")
      : (folders.data?.find((f) => f.id === id)?.name ?? id);
  return (
    <>
      {/* The page's one control, in the title row: labelled for screen readers. */}
      <PageActions>
        <div className="browser__search">
          <label className="visually-hidden" htmlFor={searchId}>
            {t("libraryPanels.search")}
          </label>
          <Input
            id={searchId}
            type="search"
            placeholder={t("libraryPanels.search")}
            value={q}
            onChange={(event) => setQ(event.currentTarget.value)}
            autoComplete="off"
          />
        </div>
      </PageActions>
      {failure === null ? null : isMissing(failure.error) ? (
        <FormAlert>{errorMessage(t, failure.error)}</FormAlert>
      ) : (
        <LoadFailedNotice text={t("libraryPanels.loadFailed")} failure={failure} />
      )}
      {list.data !== undefined && items.length === 0 ? (
        <EmptyState
          icon="dashboards"
          title={t("libraryPanels.empty")}
          actions={
            searched === "" ? (
              <Link to="/dashboards" activeOptions={{ exact: true }} className={buttonClass()}>
                {t("libraryPanels.openDashboards")}
              </Link>
            ) : undefined
          }
        >
          {t("libraryPanels.emptyText")}
        </EmptyState>
      ) : null}
      <ul className="tool-cards tool-cards--tiles">
        {items.map((panel) => (
          <li key={panel.id} className="tool-card">
            <div className="tool-card__main">
              <h2 className="tool-card__title">{panel.name}</h2>
              <FieldHint>
                {t("libraryPanels.where", { folder: folderName(panel.folderId) })}
                {" · "}
                {t("libraryPanels.uses", { count: panel.uses })}
              </FieldHint>
              <Uses orgId={orgId} panel={panel} />
            </div>
            {panel.access.delete ? (
              <div className="tool-card__actions">
                <Button
                  variant="ghost"
                  size="small"
                  disabled={panel.uses > 0}
                  title={panel.uses > 0 ? t("libraryPanels.inUse") : undefined}
                  onClick={() => ask(panel)}
                  aria-label={t("libraryPanels.deleteNamed", { name: panel.name })}
                >
                  {t("libraryPanels.delete")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {deleting === null ? null : (
        <ConfirmDialog
          title={t("libraryPanels.deleteTitle")}
          confirmLabel={t("libraryPanels.delete")}
          onCancel={() => ask(null)}
          onConfirm={() => remove.mutate(deleting.id)}
          busy={remove.isPending}
          error={
            remove.isError
              ? isApiError(remove.error, "conflict")
                ? t("libraryPanels.inUse")
                : errorMessage(t, remove.error)
              : undefined
          }
        >
          {t("libraryPanels.deleteText", { name: deleting.name })}
        </ConfirmDialog>
      )}
    </>
  );
}

/** The dashboards showing a library panel, read when opened. */
function Uses({ orgId, panel }: { orgId: string; panel: LibraryPanel }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const uses = useQuery({
    queryKey: [LIBRARY_PANELS_KEY, orgId, "uses", panel.id],
    queryFn: ({ signal }) => fetchLibraryUses(orgId, panel.id, signal),
    enabled: open,
  });
  const failure = loadFailure(uses);
  if (panel.uses === 0) {
    return null;
  }
  return (
    <Disclosure className="tool-uses" summary={t("libraryPanels.showUses")} onToggle={setOpen}>
      {failure === null ? null : (
        <LoadFailedNotice text={t("libraryPanels.usesFailed")} failure={failure} />
      )}
      <ul className="tool-list">
        {(uses.data?.items ?? []).map((d) => (
          <li key={d.id}>
            <Link to="/dashboards/$dashboardId" params={{ dashboardId: d.id }}>
              {d.title}
            </Link>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}
