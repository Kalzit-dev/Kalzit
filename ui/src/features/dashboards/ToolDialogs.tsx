import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { isApiError } from "../../api/client";
import { Button } from "../../components/Button";
import { ConfirmDialog, Dialog } from "../../components/Dialog";
import { Field, FieldHint, Textarea } from "../../components/Field";
import { Form } from "../../components/Form";
import { FormAlert } from "../../components/FormAlert";
import { Notice } from "../../components/Notice";
import { Radio, RadioGroup } from "../../components/Radio";
import { Select } from "../../components/Select";
import { TextField } from "../../components/TextField";
import { useI18n } from "../../i18n/i18n";
import { loadFailure } from "../../lib/loadFailure";
import { useOrgPermissions } from "../../org/useOrg";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import {
  type Dashboard,
  type Folder,
  fetchDashboard,
  fetchDashboards,
  foldersQuery,
  saveDashboard,
} from "./api";
import {
  fetchLibraryPanels,
  fetchLibraryUses,
  LIBRARY_PANELS_KEY,
  type LibraryPanel,
  validateModel,
} from "./featuresApi";
import { sectionBottom } from "./layout";
import {
  type DashboardModel,
  newPanelId,
  type PanelModel,
  type RowModel,
  type VariableModel,
} from "./model";
import { errorMessage } from "./ui/errors";
import "./ui/shared.css";
import "./dashboardTools.css";

/** Folders a dashboard or library panel may go into: those the caller may write in. */
export function FolderPicker({
  folders,
  value,
  onChange,
  label,
  topLevel,
}: {
  folders: readonly Folder[];
  value: string | null;
  onChange: (id: string | null) => void;
  label: string;
  /** May write at the top level, outside every folder. */
  topLevel: boolean;
}) {
  const { t } = useI18n();
  // The chosen folder stays listed even where the caller may not add to it, so the field shows
  // where the dashboard is; the server decides any move.
  const writable = folders.filter((f) => (f.access?.write ?? true) || f.id === value);
  return (
    <Field label={label}>
      <Select value={value ?? ""} onChange={(next) => onChange(next === "" ? null : next)}>
        {topLevel || value === null ? (
          <option value="">{t("dashboards.folders.none")}</option>
        ) : null}
        {writable.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** A row's title and repeat. */
export function RowDialog({
  row,
  variables,
  onApply,
  onClose,
}: {
  row: RowModel;
  variables: readonly VariableModel[];
  onApply: (row: RowModel) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [title, setTitle] = useState(row.title);
  const [repeat, setRepeat] = useState(row.repeat?.variable ?? "");
  const multi = variables.filter((v) => v.multi === true);
  return (
    <Dialog
      title={t("dashboardTools.rows.dialogTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button type="submit" form={formId} variant="primary">
            {t("dashboards.editor.apply")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          const next: RowModel = { ...row, title: title.trim() };
          if (repeat === "") {
            delete next.repeat;
          } else {
            next.repeat = { variable: repeat };
          }
          onApply(next);
        }}
      >
        <TextField
          label={t("dashboardTools.rows.titleField")}
          value={title}
          onValueChange={setTitle}
          autoComplete="off"
          data-autofocus
        />
        <Field
          label={t("dashboardTools.repeat.rowVariable")}
          hint={t("dashboardTools.repeat.rowHint")}
        >
          <Select value={repeat} onChange={(next) => setRepeat(next)}>
            <option value="">{t("dashboardTools.repeat.none")}</option>
            {multi.map((v) => (
              <option key={v.name} value={v.name}>
                {v.label ?? v.name}
              </option>
            ))}
          </Select>
        </Field>
      </Form>
    </Dialog>
  );
}

/** "Save as": the dashboard as it is shown (unsaved changes included) as a new dashboard. */
export function SaveAsDialog({
  orgId,
  model,
  folderId,
  onSave,
  onClose,
}: {
  orgId: string;
  model: DashboardModel;
  folderId: string | null;
  onSave: (input: { title: string; folderId: string | null }) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const permissions = useOrgPermissions();
  const folders = useQuery(foldersQuery(orgId));
  const [title, setTitle] = useState(
    t("dashboardTools.saveAs.defaultTitle", { title: model.title }),
  );
  const [folder, setFolder] = useState(folderId);
  const save = useMutation({ mutationFn: () => onSave({ title: title.trim(), folderId: folder }) });
  return (
    <Dialog
      title={t("dashboardTools.saveAs.title")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={save.isPending || title.trim() === ""}
          >
            {t("dashboardTools.saveAs.submit")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          if (title.trim() !== "") save.mutate();
        }}
      >
        <FormAlert>{save.isError ? errorMessage(t, save.error) : undefined}</FormAlert>
        <TextField
          label={t("dashboards.new.titleLabel")}
          value={title}
          onValueChange={setTitle}
          autoComplete="off"
          data-autofocus
        />
        <FolderPicker
          folders={folders.data ?? []}
          value={folder}
          onChange={setFolder}
          label={t("dashboards.column.folder")}
          topLevel={permissions.has("dashboards:write")}
        />
      </Form>
    </Dialog>
  );
}

/**
 * Copies one panel to another dashboard the caller may edit: it is added at the bottom, outside
 * every row, and saved there as a new version right away.
 */
export function CopyPanelDialog({
  orgId,
  currentId,
  panel,
  onDone,
  onClose,
}: {
  orgId: string;
  currentId: string;
  panel: PanelModel;
  onDone: (target: Dashboard) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [q, setQ] = useState("");
  const [picked, setTarget] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["dashboards", orgId, "copy-targets", q],
    queryFn: ({ signal }) => fetchDashboards(orgId, { q }, signal),
  });
  const failure = loadFailure(list);
  const choices = (list.data?.items ?? []).filter(
    (d) => d.id !== currentId && d.access?.write !== false,
  );
  // Only a dashboard in sight is the target: a search that no longer shows it takes it away.
  const target = choices.some((d) => d.id === picked) ? picked : null;
  const copy = useMutation({
    mutationFn: async (id: string) => {
      const dashboard = await fetchDashboard(orgId, id);
      const rows = dashboard.model.rows ?? [];
      const { rowId: _row, repeat, ...rest } = panel;
      const known = dashboard.model.variables.some(
        (v) => v.name === repeat?.variable && v.multi === true,
      );
      const copied: PanelModel = {
        ...structuredClone(rest),
        ...(repeat !== undefined && known ? { repeat } : {}),
        id: newPanelId(),
        grid: { ...panel.grid, x: 0, y: sectionBottom(dashboard.model.panels, null, rows) },
      };
      const model = { ...dashboard.model, panels: [...dashboard.model.panels, copied] };
      await saveDashboard(orgId, id, {
        model,
        version: dashboard.version,
        message: t("dashboardTools.copy.message", { title: panel.title }),
      });
      return dashboard;
    },
    onSuccess: onDone,
  });
  return (
    <Dialog
      title={t("dashboardTools.copy.title")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={target === null || copy.isPending}
          >
            {t("dashboardTools.copy.submit")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          if (target !== null) copy.mutate(target);
        }}
      >
        <FormAlert>
          {copy.isError
            ? isApiError(copy.error, "version_conflict")
              ? t("dashboardTools.copy.changed")
              : errorMessage(t, copy.error)
            : undefined}
        </FormAlert>
        <TextField
          label={t("dashboards.search")}
          type="search"
          value={q}
          onValueChange={setQ}
          autoComplete="off"
          data-autofocus
        />
        <div className="tool-choices">
          <RadioGroup label={t("dashboardTools.copy.target")} value={target} onChange={setTarget}>
            {failure === null ? null : (
              <LoadFailedNotice text={t("dashboardTools.links.loadFailed")} failure={failure} />
            )}
            {list.data !== undefined && choices.length === 0 ? (
              <FieldHint>{t("dashboardTools.copy.none")}</FieldHint>
            ) : null}
            {choices.map((d) => (
              <Radio key={d.id} value={d.id} label={d.title} />
            ))}
          </RadioGroup>
        </div>
      </Form>
    </Dialog>
  );
}

/** The dashboard model as JSON, checked by the server before it replaces the draft. */
export function JsonModelDialog({
  orgId,
  model,
  readOnly,
  onApply,
  onClose,
}: {
  orgId: string;
  model: DashboardModel;
  readOnly: boolean;
  onApply: (model: DashboardModel) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [original] = useState(() => JSON.stringify(model, null, 2));
  const [text, setText] = useState(original);
  const [problem, setProblem] = useState<string | null>(null);
  // Escape, the close button and Cancel ask before typed changes are lost.
  const [confirming, setConfirming] = useState(false);
  const close = () => (!readOnly && text !== original ? setConfirming(true) : onClose());
  const check = useMutation({
    mutationFn: async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (error) {
        throw new SyntaxError(error instanceof Error ? error.message : "JSON");
      }
      return validateModel(orgId, parsed);
    },
    onSuccess: (checked) => onApply(checked),
    onError: (error) =>
      setProblem(
        error instanceof SyntaxError
          ? t("dashboardTools.json.syntax", { detail: error.message })
          : isApiError(error, "validation")
            ? t("dashboards.save.modelInvalid", { detail: error.message })
            : errorMessage(t, error),
      ),
  });
  // Read only, the close button in the title line is the way out: no second Close below.
  const footer = readOnly ? undefined : (
    <>
      <Button onClick={close}>{t("dashboards.dialog.cancel")}</Button>
      <Button
        variant="primary"
        disabled={check.isPending}
        onClick={() => {
          setProblem(null);
          check.mutate();
        }}
      >
        {t("dashboardTools.json.apply")}
      </Button>
    </>
  );
  return (
    <Dialog
      title={t("dashboardTools.json.title")}
      onClose={close}
      size="large"
      escapeKeepsInput={false}
      footer={footer}
    >
      <Field
        label={t("dashboardTools.json.label")}
        hint={readOnly ? t("dashboardTools.json.readOnlyHint") : t("dashboardTools.json.hint")}
      >
        <Textarea
          mono
          className="json-editor"
          value={text}
          readOnly={readOnly}
          spellCheck={false}
          onChange={(event) => setText(event.currentTarget.value)}
          data-autofocus
        />
      </Field>
      {problem === null ? null : (
        <Notice tone="danger" role="alert">
          {problem}
        </Notice>
      )}
      {confirming ? (
        <ConfirmDialog
          title={t("dashboardTools.json.discardTitle")}
          confirmLabel={t("dashboards.discard.confirm")}
          onCancel={() => setConfirming(false)}
          onConfirm={onClose}
        >
          {t("dashboardTools.json.discardText")}
        </ConfirmDialog>
      ) : null}
    </Dialog>
  );
}

/** Asks for the name and folder of a new library panel made from a panel. */
export function MakeLibraryDialog({
  orgId,
  panel,
  onCreate,
  onClose,
}: {
  orgId: string;
  panel: PanelModel;
  onCreate: (input: { name: string; folderId: string | null }) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const permissions = useOrgPermissions();
  const folders = useQuery(foldersQuery(orgId));
  const [name, setName] = useState(panel.title);
  const [folder, setFolder] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => onCreate({ name: name.trim(), folderId: folder }),
  });
  return (
    <Dialog
      title={t("libraryPanels.makeTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={create.isPending || name.trim() === ""}
          >
            {t("libraryPanels.makeSubmit")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          if (name.trim() !== "") create.mutate();
        }}
      >
        <FieldHint>{t("libraryPanels.makeHint")}</FieldHint>
        <FormAlert>{create.isError ? errorMessage(t, create.error) : undefined}</FormAlert>
        <TextField
          label={t("libraryPanels.name")}
          value={name}
          onValueChange={setName}
          autoComplete="off"
          data-autofocus
        />
        <FolderPicker
          folders={folders.data ?? []}
          value={folder}
          onChange={setFolder}
          label={t("dashboards.column.folder")}
          topLevel={permissions.has("dashboards:write")}
        />
      </Form>
    </Dialog>
  );
}

/** Picks a library panel to add to the dashboard. */
export function LibraryPickerDialog({
  orgId,
  onPick,
  onClose,
}: {
  orgId: string;
  onPick: (panel: LibraryPanel) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const list = useQuery({
    queryKey: [LIBRARY_PANELS_KEY, orgId, "list", q],
    queryFn: ({ signal }) => fetchLibraryPanels(orgId, q, signal),
  });
  const items = list.data ?? [];
  const failure = loadFailure(list);
  return (
    <Dialog
      title={t("libraryPanels.pickTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("dashboards.dialog.cancel")}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={picked === null}>
            {t("libraryPanels.pickSubmit")}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        onSubmit={() => {
          const panel = items.find((p) => p.id === picked);
          if (panel !== undefined) onPick(panel);
        }}
      >
        <TextField
          label={t("libraryPanels.search")}
          type="search"
          value={q}
          onValueChange={setQ}
          autoComplete="off"
          data-autofocus
        />
        <div className="tool-choices">
          <RadioGroup label={t("libraryPanels.title")} value={picked} onChange={setPicked}>
            {failure === null ? null : (
              <LoadFailedNotice text={t("libraryPanels.loadFailed")} failure={failure} />
            )}
            {list.data !== undefined && items.length === 0 ? (
              <FieldHint>{t("libraryPanels.empty")}</FieldHint>
            ) : null}
            {items.map((p) => (
              <Radio
                key={p.id}
                value={p.id}
                label={p.name}
                detail={t("libraryPanels.uses", { count: p.uses })}
              />
            ))}
          </RadioGroup>
        </div>
      </Form>
    </Dialog>
  );
}

/**
 * Before a library panel's new content is saved: every dashboard showing it changes, so the
 * editor names how many do.
 */
export function LibrarySaveDialog({
  orgId,
  libraryId,
  name,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  orgId: string;
  libraryId: string;
  name: string;
  busy: boolean;
  error: string | undefined;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const uses = useQuery({
    queryKey: [LIBRARY_PANELS_KEY, orgId, "uses", libraryId],
    queryFn: ({ signal }) => fetchLibraryUses(orgId, libraryId, signal),
  });
  const count = uses.data === undefined ? null : uses.data.items.length;
  return (
    <Dialog
      title={t("libraryPanels.saveTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            {t("dashboards.dialog.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={onConfirm}
            // Not before it is known how many dashboards change.
            disabled={busy || count === null}
          >
            {t("libraryPanels.saveConfirm")}
          </Button>
        </>
      }
    >
      {uses.isError && count === null ? (
        <Notice
          tone="danger"
          role="alert"
          actions={
            <Button size="small" onClick={() => void uses.refetch()}>
              {t("common.retry")}
            </Button>
          }
        >
          {errorMessage(t, uses.error)}
        </Notice>
      ) : (
        <p role="status">
          {count === null ? t("common.loading") : t("libraryPanels.saveWarning", { name, count })}
        </p>
      )}
      {uses.data === undefined || uses.data.items.length === 0 ? null : (
        <ul className="tool-list">
          {uses.data.items.map((d) => (
            <li key={d.id}>{d.title}</li>
          ))}
        </ul>
      )}
      <FormAlert>{error}</FormAlert>
    </Dialog>
  );
}
