import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Field";
import { Form } from "../../components/Form";
import { FormAlert } from "../../components/FormAlert";
import { QueryPreview } from "../../components/QueryPreview";
import { Radio, RadioGroup } from "../../components/Radio";
import { Select } from "../../components/Select";
import { TextField } from "../../components/TextField";
import { useI18n } from "../../i18n/i18n";
import { SEARCH_DELAY_MS } from "../../lib/searchDelay";
import {
  createDashboard,
  DASHBOARDS_KEY,
  fetchDashboard,
  fetchDashboards,
  foldersQuery,
  saveDashboard,
} from "../dashboards/api";
import { bottomRow, emptyModel, newPanelId, type PanelModel } from "../dashboards/model";
import type { TextRange } from "../dashboards/timeRange";
import { Dialog } from "../dashboards/ui/Dialog";
import { errorMessage } from "../dashboards/ui/errors";

/** A panel from Explore spans the full width; it is the one thing the user just looked at. */
const PANEL_GRID = { x: 0, w: 24, h: 9 };

interface AddToDashboardDialogProps {
  orgId: string;
  panel: PanelModel;
  range: TextRange;
  /** Shows the panel's query in full, read-only, before it is saved (a query from Fragen). */
  showQuery?: boolean;
  onClose: () => void;
}

/** Puts the Explore query into an existing dashboard (as a new version) or a new one. */
export function AddToDashboardDialog({
  orgId,
  panel,
  range,
  showQuery = false,
  onClose,
}: AddToDashboardDialogProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const formId = useId();
  const folderId = useId();
  const [target, setTarget] = useState<"existing" | "new">("existing");
  const [dashboardId, setDashboardId] = useState("");
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search]);
  const dashboards = useInfiniteQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "pick", q],
    queryFn: ({ pageParam, signal }) => fetchDashboards(orgId, { q, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const choices = dashboards.data?.pages.flatMap((page) => page.items) ?? [];
  // Only a dashboard the field shows is chosen: one a later search left out is not.
  const chosenId = choices.some((d) => d.id === dashboardId) ? dashboardId : "";
  const folders = useQuery(foldersQuery(orgId));

  const add = useMutation({
    mutationFn: async (existingId: string): Promise<string> => {
      const newPanel = { ...structuredClone(panel), id: newPanelId() };
      if (target === "new") {
        const model = emptyModel(title.trim());
        model.timeRange = range;
        model.panels = [{ ...newPanel, grid: { ...PANEL_GRID, y: 0 } }];
        const created = await createDashboard(orgId, {
          folderId: folder === "" ? null : folder,
          model,
        });
        return created.id;
      }
      const existing = await fetchDashboard(orgId, existingId);
      const y = bottomRow(existing.model.panels);
      await saveDashboard(orgId, existingId, {
        model: {
          ...existing.model,
          panels: [...existing.model.panels, { ...newPanel, grid: { ...PANEL_GRID, y } }],
        },
        version: existing.version,
        message: t("explore.add.message"),
      });
      return existingId;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY, orgId] });
      onClose();
      await navigate({ to: "/dashboards/$dashboardId", params: { dashboardId: id }, search: {} });
    },
  });

  return (
    <Dialog
      title={t("explore.add.title")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={add.isPending}>
            {t("explore.add.submit")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          if (target === "new" && title.trim() === "") {
            setProblem(t("dashboards.new.titleRequired"));
            return;
          }
          if (target === "existing" && chosenId === "") {
            setProblem(t("explore.add.pickRequired"));
            return;
          }
          setProblem(undefined);
          add.mutate(chosenId);
        }}
      >
        <FormAlert>{add.isError ? errorMessage(t, add.error) : null}</FormAlert>
        {showQuery
          ? panel.targets.map((target) => (
              <QueryPreview
                key={target.refId}
                label={t("explore.add.query")}
                query={target.query}
              />
            ))
          : null}
        <RadioGroup label={t("explore.add.where")} value={target} onChange={setTarget}>
          <Radio value="existing" label={t("explore.add.existing")} data-autofocus />
          <Radio value="new" label={t("explore.add.new")} />
        </RadioGroup>
        {target === "existing" ? (
          <>
            <Field label={t("dashboards.search")}>
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            </Field>
            <Field label={t("explore.add.dashboard")} error={problem}>
              <Select
                value={chosenId}
                onChange={(next) => {
                  setDashboardId(next);
                  setProblem(undefined);
                }}
              >
                <option value="">{t("explore.add.pick")}</option>
                {choices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title === "" ? t("dashboards.untitled") : d.title}
                  </option>
                ))}
              </Select>
            </Field>
            {dashboards.hasNextPage ? (
              <Button
                variant="ghost"
                size="small"
                onClick={() => void dashboards.fetchNextPage()}
                disabled={dashboards.isFetchingNextPage}
              >
                {t("dashboards.loadMore")}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <TextField
              label={t("dashboards.new.titleLabel")}
              value={title}
              onValueChange={(value) => {
                setTitle(value);
                setProblem(undefined);
              }}
              error={problem}
              autoComplete="off"
            />
            <Field label={t("dashboards.column.folder")} id={folderId}>
              <Select value={folder} onChange={(next) => setFolder(next)}>
                <option value="">{t("dashboards.folders.none")}</option>
                {(folders.data ?? []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
      </Form>
    </Dialog>
  );
}
