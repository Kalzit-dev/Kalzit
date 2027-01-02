import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { Field } from "../../../components/Field";
import { Form } from "../../../components/Form";
import { FormAlert } from "../../../components/FormAlert";
import { PagedSelect } from "../../../components/PagedSelect";
import { Radio, RadioGroup } from "../../../components/Radio";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { TextField } from "../../../components/TextField";
import { useI18n } from "../../../i18n/i18n";
import { showToast } from "../../../lib/toasts";
import {
  DASHBOARDS_KEY,
  fetchDashboard,
  fetchDashboards,
  saveDashboard,
} from "../../dashboards/api";
import { createLibraryPanel, LIBRARY_PANELS_KEY } from "../../dashboards/featuresApi";
import { bottomRow, newPanelId, type PanelModel } from "../../dashboards/model";
import { errorMessage } from "../../dashboards/ui/errors";

/** A panel from an answer spans the full width; it is the one thing the person just looked at. */
const PANEL_GRID = { x: 0, w: 24, h: 9 };
/** The longest title taken over from a question. */
const TITLE_LENGTH = 80;

const PANEL_WORDS = {
  table: "ai.chat.view.table",
  timeseries: "ai.chat.view.timeseries",
  network: "ai.chat.view.graph",
  documents: "ai.chat.view.documents",
  trace: "ai.chat.view.trace",
} as const;

/** "Who bought most?" makes a title without its question mark; a long one ends at a word. */
export function titleFrom(question: string): string {
  const plain = question
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[?!.]+$/, "");
  if (plain.length <= TITLE_LENGTH) {
    return plain;
  }
  const cut = plain.slice(0, TITLE_LENGTH);
  const space = cut.lastIndexOf(" ");
  return `${space > 20 ? cut.slice(0, space) : cut}…`;
}

/**
 * "Save as panel" (board Ask091, frame 5): the answer's query becomes a panel of a dashboard or of
 * the panel library, without leaving the chat. The dashboard gets a new version as from Explore.
 */
export function SavePanelDialog({
  orgId,
  datasourceId,
  query,
  title: suggested,
  types,
  context,
  onClose,
}: {
  orgId: string;
  datasourceId: string;
  query: unknown;
  title: string;
  /** The panel types that draw the result, the best one first. */
  types: readonly string[];
  /** The dashboard the chat is about, chosen from the start. */
  context: { id: string; title: string } | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(() => titleFrom(suggested));
  const [where, setWhere] = useState<"dashboard" | "library">("dashboard");
  const [dashboardId, setDashboardId] = useState(context?.id ?? "");
  const [type, setType] = useState(types[0] ?? "table");
  const [problems, setProblems] = useState<{ title?: string; dashboard?: string }>({});
  const dashboards = useInfiniteQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "pick", ""],
    queryFn: ({ pageParam, signal }) => fetchDashboards(orgId, { cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const choices = dashboards.data?.pages
    .flatMap((page) => page.items)
    .map((one) => ({ id: one.id, label: one.title || t("dashboards.untitled") }));

  const save = useMutation({
    mutationFn: async (_open: boolean) => {
      const panel: PanelModel = {
        id: newPanelId(),
        type,
        title: title.trim(),
        grid: { ...PANEL_GRID, y: 0 },
        targets: [{ refId: "A", datasourceId, query: structuredClone(query) }],
        transformations: [],
        options: {},
        fieldConfig: {},
      };
      if (where === "library") {
        await createLibraryPanel(orgId, { name: panel.title, folderId: null, panel });
        return;
      }
      const stored = await fetchDashboard(orgId, dashboardId);
      const grid = { ...PANEL_GRID, y: bottomRow(stored.model.panels) };
      await saveDashboard(orgId, dashboardId, {
        model: { ...stored.model, panels: [...stored.model.panels, { ...panel, grid }] },
        version: stored.version,
        message: t("ai.chat.save.message"),
      });
    },
    onSuccess: (_, open) => {
      void queryClient.invalidateQueries({
        queryKey: [where === "library" ? LIBRARY_PANELS_KEY : DASHBOARDS_KEY, orgId],
      });
      onClose();
      const show = () =>
        where === "library"
          ? void navigate({ to: "/dashboards/library" })
          : void navigate({
              to: "/dashboards/$dashboardId",
              params: { dashboardId },
              search: {},
            });
      if (open) {
        show();
        return;
      }
      showToast({
        message: t("ai.chat.save.done"),
        action: { label: t("ai.chat.save.show"), run: show },
      });
    },
  });

  function submit(open: boolean) {
    const found = {
      ...(title.trim() === "" ? { title: t("ai.chat.save.titleRequired") } : {}),
      ...(where === "dashboard" && dashboardId === ""
        ? { dashboard: t("explore.add.pickRequired") }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length === 0 && !save.isPending) {
      save.mutate(open);
    }
  }

  return (
    <Dialog
      title={t("ai.chat.save.heading")}
      onClose={onClose}
      locked={save.isPending}
      footer={
        <>
          <Button disabled={save.isPending} onClick={() => submit(true)}>
            {t("ai.chat.save.andOpen")}
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => submit(false)}>
            {t("ai.chat.save.submit")}
          </Button>
        </>
      }
    >
      <Form onSubmit={() => submit(false)}>
        <FormAlert>{save.isError ? errorMessage(t, save.error) : null}</FormAlert>
        <TextField
          label={t("ai.chat.save.title")}
          value={title}
          error={problems.title}
          autoComplete="off"
          onValueChange={setTitle}
        />
        <RadioGroup label={t("ai.chat.save.where")} value={where} onChange={setWhere}>
          <Radio value="dashboard" label={t("ai.chat.save.dashboard")} />
          <Radio value="library" label={t("ai.chat.save.library")} />
        </RadioGroup>
        {where === "dashboard" ? (
          <Field label={t("explore.add.dashboard")} error={problems.dashboard}>
            <PagedSelect
              value={dashboardId}
              valueLabel={context?.id === dashboardId ? context.title : undefined}
              onChange={setDashboardId}
              options={choices}
              error={dashboards.isError ? t("ai.chat.contextFailed") : undefined}
              onRetry={() => void dashboards.refetch()}
              hasMore={dashboards.hasNextPage}
              onMore={() => void dashboards.fetchNextPage()}
              loadingMore={dashboards.isFetchingNextPage}
            />
          </Field>
        ) : null}
        {types.length < 2 ? null : (
          <SegmentedControl
            label={t("ai.chat.save.view")}
            value={type}
            options={types.map((value) => ({
              value,
              label: t(PANEL_WORDS[value as keyof typeof PANEL_WORDS] ?? "ai.chat.view.table"),
            }))}
            onChange={setType}
          />
        )}
      </Form>
    </Dialog>
  );
}
