import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { isApiError } from "../../api/client";
import { BackLink } from "../../components/BackLink";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { ConfirmDialog, Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldHint } from "../../components/Field";
import { Form } from "../../components/Form";
import { FormAlert } from "../../components/FormAlert";
import { Page, PageActions } from "../../components/Page";
import { TextField } from "../../components/TextField";
import { useI18n } from "../../i18n/i18n";
import { isMissing, loadFailure } from "../../lib/loadFailure";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useCurrentOrg, useOrgPermissions } from "../../org/useOrg";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { usePhone } from "../../styles/breakpoints";
import { fetchDashboards } from "./api";
import {
  createPlaylist,
  deletePlaylist,
  fetchPlaylists,
  PLAYLISTS_KEY,
  type Playlist,
  type PlaylistItem,
  savePlaylist,
} from "./featuresApi";
import "./ui/shared.css";
import { errorMessage } from "./ui/errors";
import "./dashboards.css";
import "./dashboardTools.css";
import { Select } from "../../components/Select";
import { ToolbarMenu } from "../../components/ToolbarMenu";

/** Interval choices in seconds; a wall screen rarely needs less than half a minute. */
const INTERVALS = [10, 30, 60, 120, 300, 600, 1800, 3600];

/** Playlists: dashboards shown one after another, for wall screens. */
export function PlaylistsPage() {
  const { t } = useI18n();
  useDocumentTitle("playlists.title");
  const org = useCurrentOrg();
  return (
    <Page
      title={t("playlists.title")}
      lead={t("playlists.lead")}
      width="full"
      back={
        <BackLink link={{ to: "/dashboards", search: {} }}>{t("dashboards.backToList")}</BackLink>
      }
    >
      <Breadcrumbs
        crumbs={[
          { label: t("dashboards.title"), link: { to: "/dashboards", search: {} } },
          { label: t("playlists.title") },
        ]}
      />
      {org === undefined ? null : <PlaylistList orgId={org.id} />}
    </Page>
  );
}

function intervalLabel(t: ReturnType<typeof useI18n>["t"], seconds: number): string {
  return seconds < 60
    ? t("playlists.seconds", { n: seconds })
    : t("playlists.minutes", { n: Math.round(seconds / 60) });
}

function PlaylistList({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const phone = usePhone();
  const permissions = useOrgPermissions();
  const queryClient = useQueryClient();
  const canWrite = permissions.has("dashboards:write");
  const [editing, setEditing] = useState<Playlist | "new" | null>(null);
  const [deleting, setDeleting] = useState<Playlist | null>(null);
  const list = useQuery({
    queryKey: [PLAYLISTS_KEY, orgId],
    queryFn: ({ signal }) => fetchPlaylists(orgId, signal),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deletePlaylist(orgId, id),
    onSuccess: async () => {
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: [PLAYLISTS_KEY, orgId] });
    },
  });
  // The question about one playlist never opens with the error of the one before it.
  const ask = (playlist: Playlist | null) => {
    remove.reset();
    setDeleting(playlist);
  };
  const items = list.data ?? [];
  const failure = loadFailure(list);
  return (
    <>
      {canWrite ? (
        <PageActions>
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t("playlists.new")}
          </Button>
        </PageActions>
      ) : null}
      {failure === null ? null : isMissing(failure.error) ? (
        <FormAlert>{errorMessage(t, failure.error)}</FormAlert>
      ) : (
        <LoadFailedNotice text={t("playlists.listFailed")} failure={failure} />
      )}
      {list.data === undefined && failure === null ? (
        <p className="loading">{t("common.loading")}</p>
      ) : null}
      {list.data !== undefined && items.length === 0 ? (
        <EmptyState
          icon="dashboards"
          title={t("playlists.empty")}
          actions={
            canWrite ? (
              <Button icon="plus" onClick={() => setEditing("new")}>
                {t("playlists.createFirst")}
              </Button>
            ) : undefined
          }
        >
          {canWrite ? t("playlists.emptyText") : t("playlists.emptyTextViewer")}
        </EmptyState>
      ) : null}
      {items.length === 0 ? null : (
        <ul className="tool-cards">
          {items.map((playlist) => (
            <li key={playlist.id} className="tool-card">
              <div className="tool-card__main">
                <h2 className="tool-card__title">{playlist.name}</h2>
                <FieldHint>
                  {t(playlist.items.length === 1 ? "playlists.summaryOne" : "playlists.summary", {
                    count: playlist.items.length,
                    interval: intervalLabel(t, playlist.intervalSeconds),
                  })}
                </FieldHint>
              </div>
              <div className="tool-card__actions">
                <Link
                  to="/dashboards/playlists/$playlistId/play"
                  params={{ playlistId: playlist.id }}
                  className={buttonClass({ size: "small" })}
                  aria-label={t("playlists.playNamed", { name: playlist.name })}
                >
                  {t("playlists.play")}
                </Link>
                {canWrite && !phone ? (
                  <Button
                    variant="ghost"
                    size="small"
                    aria-label={t("playlists.editNamed", { name: playlist.name })}
                    onClick={() => setEditing(playlist)}
                  >
                    {t("playlists.edit")}
                  </Button>
                ) : null}
                {canWrite ? (
                  <ToolbarMenu
                    label={t("dashboards.panel.actionsFor", { title: playlist.name })}
                    icon="more"
                    entries={[
                      ...(phone
                        ? [
                            {
                              key: "edit",
                              label: t("playlists.edit"),
                              onSelect: () => setEditing(playlist),
                            },
                            { kind: "separator" as const, key: "end" },
                          ]
                        : []),
                      {
                        key: "delete",
                        label: t("playlists.delete"),
                        danger: true,
                        onSelect: () => ask(playlist),
                      },
                    ]}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing === null ? null : (
        <PlaylistDialog
          orgId={orgId}
          playlist={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting === null ? null : (
        <ConfirmDialog
          title={t("playlists.deleteTitle")}
          confirmLabel={t("playlists.delete")}
          onCancel={() => ask(null)}
          onConfirm={() => remove.mutate(deleting.id)}
          busy={remove.isPending}
          error={remove.isError ? errorMessage(t, remove.error) : undefined}
        >
          {t("playlists.deleteText", { name: deleting.name })}
        </ConfirmDialog>
      )}
    </>
  );
}

function PlaylistDialog({
  orgId,
  playlist,
  onClose,
}: {
  orgId: string;
  playlist: Playlist | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const queryClient = useQueryClient();
  const [name, setName] = useState(playlist?.name ?? "");
  const [interval, setIntervalSeconds] = useState(playlist?.intervalSeconds ?? 60);
  const [items, setItems] = useState<PlaylistItem[]>(playlist?.items ?? []);
  // The titles that came with the playlist, and those of the dashboards added here.
  const [titles, setTitles] = useState(playlist?.titles ?? {});
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [nameError, setNameError] = useState<string | undefined>();
  // The dashboards to add; the list of all of them only for an entry that came without its title.
  const all = useQuery({
    queryKey: ["dashboards", orgId, "playlist-picker", q],
    queryFn: ({ signal }) => fetchDashboards(orgId, { q }, signal),
  });
  const known = useQuery({
    queryKey: ["dashboards", orgId, "playlist-titles"],
    queryFn: ({ signal }) => fetchDashboards(orgId, {}, signal),
    enabled: items.some((i) => i.type === "dashboard" && titles[i.dashboardId] === undefined),
  });
  const searchFailure = loadFailure(all);
  const titlesFailure = loadFailure(known);
  const failure =
    searchFailure === null && titlesFailure === null
      ? null
      : {
          // Null, so "loading", only once nothing that failed is left but what is asked again.
          error: searchFailure?.error ?? titlesFailure?.error ?? null,
          retry: () => {
            searchFailure?.retry();
            titlesFailure?.retry();
          },
        };
  // Without the titles an entry says so by its place; its id would tell nobody anything.
  const titleOf = (id: string, index: number) =>
    titles[id] ??
    [...(known.data?.items ?? []), ...(all.data?.items ?? [])].find((d) => d.id === id)?.title ??
    (titlesFailure !== null
      ? t("playlists.titleFailed", { n: index + 1 })
      : known.data === undefined
        ? t("common.loading")
        : id);
  const save = useMutation({
    mutationFn: (entries: PlaylistItem[]) => {
      const input = { name: name.trim(), intervalSeconds: interval, items: entries };
      return playlist === null
        ? createPlaylist(orgId, input).then(() => undefined)
        : savePlaylist(orgId, playlist.id, { ...input, version: playlist.version });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [PLAYLISTS_KEY, orgId] });
      onClose();
    },
  });
  /** The entries with the tag typed and not added yet; the field is then empty again. */
  const withTypedTag = (): PlaylistItem[] => {
    const typed = tag.trim();
    if (typed === "") return items;
    const next: PlaylistItem[] = [...items, { type: "tag", tag: typed }];
    setItems(next);
    setTag("");
    return next;
  };
  const move = (index: number, by: number) =>
    setItems((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      if (item !== undefined)
        next.splice(Math.max(0, Math.min(list.length - 1, index + by)), 0, item);
      return next;
    });
  const itemLabel = (item: PlaylistItem, index: number) =>
    item.type === "dashboard"
      ? titleOf(item.dashboardId, index)
      : t("playlists.tagItem", { tag: item.tag });

  return (
    <Dialog
      title={playlist === null ? t("playlists.new") : t("playlists.editTitle")}
      onClose={onClose}
      size="large"
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={save.isPending}>
            {t("playlists.save")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          if (name.trim() === "") {
            setNameError(t("playlists.nameRequired"));
            return;
          }
          setNameError(undefined);
          save.mutate(withTypedTag());
        }}
      >
        <FormAlert>
          {save.isError
            ? isApiError(save.error, "version_conflict")
              ? t("playlists.changed")
              : errorMessage(t, save.error)
            : undefined}
        </FormAlert>
        <TextField
          label={t("playlists.name")}
          value={name}
          onValueChange={setName}
          error={nameError}
          autoComplete="off"
          data-autofocus
        />
        <Field label={t("playlists.interval")}>
          <Select value={interval} onChange={(next) => setIntervalSeconds(Number(next))}>
            {INTERVALS.map((s) => (
              <option key={s} value={s}>
                {intervalLabel(t, s)}
              </option>
            ))}
          </Select>
        </Field>
        <section className="settings__group" aria-label={t("playlists.items")}>
          <p className="section-title">{t("playlists.items")}</p>
          {items.length === 0 ? <FieldHint>{t("playlists.noItems")}</FieldHint> : null}
          <ol className="tool-list">
            {items.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: entries keep their order and may repeat
              <li key={index} className="tool-list__item">
                <span className="truncate" title={itemLabel(item, index)}>
                  {itemLabel(item, index)}
                </span>
                <span className="tool-list__actions">
                  <Button
                    variant="ghost"
                    size="small"
                    icon="arrowUp"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    aria-label={t("playlists.up", { name: itemLabel(item, index) })}
                  />
                  <Button
                    variant="ghost"
                    size="small"
                    icon="arrowDown"
                    disabled={index === items.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label={t("playlists.down", { name: itemLabel(item, index) })}
                  />
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => setItems((list) => list.filter((_, i) => i !== index))}
                    aria-label={t("playlists.remove", { name: itemLabel(item, index) })}
                  >
                    {t("dashboards.editor.remove")}
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          <TextField
            label={t("playlists.addDashboard")}
            type="search"
            value={q}
            onValueChange={setQ}
            // Enter searches, which happens while typing; it does not save the playlist.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            autoComplete="off"
          />
          {failure === null ? null : (
            <LoadFailedNotice text={t("playlists.dashboardsFailed")} failure={failure} />
          )}
          <ul className="tool-list">
            {(all.data?.items ?? []).slice(0, 8).map((d) => (
              <li key={d.id} className="tool-list__item">
                <span className="truncate" title={d.title}>
                  {d.title}
                </span>
                <Button
                  size="small"
                  onClick={() => {
                    setTitles((known) => ({ ...known, [d.id]: d.title }));
                    setItems((list) => [...list, { type: "dashboard", dashboardId: d.id }]);
                  }}
                  aria-label={t("playlists.addNamed", { name: d.title })}
                >
                  {t("playlists.add")}
                </Button>
              </li>
            ))}
          </ul>
          <div className="tool-inline">
            <TextField
              label={t("playlists.addTag")}
              value={tag}
              onValueChange={setTag}
              // Enter adds the tag; it does not save the playlist without it.
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  withTypedTag();
                }
              }}
              autoComplete="off"
            />
            <Button
              disabled={tag.trim() === ""}
              onClick={withTypedTag}
            >
              {t("playlists.addTagButton")}
            </Button>
          </div>
        </section>
      </Form>
    </Dialog>
  );
}
