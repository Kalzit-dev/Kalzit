import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { isApiError } from "../../api/client";
import type { ImportReport, PreviousImport } from "../../api/generated/shapes";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { Button, buttonClass } from "../../components/Button";
import { Field, Input, Textarea } from "../../components/Field";
import { FileDrop } from "../../components/FileDrop";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { Radio, RadioGroup } from "../../components/Radio";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import { STACK_ROLES } from "../../components/stackTable";
import { TextField } from "../../components/TextField";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { writePreference } from "../../lib/storage";
import { useCurrentOrg, useOrgPermissions } from "../../org/useOrg";
import { DASHBOARDS_KEY, foldersQuery } from "../dashboards/api";
import { FolderPicker } from "../dashboards/ToolDialogs";
import { errorMessage } from "../dashboards/ui/errors";
import { datasourcesQuery, sourceAccess } from "../datasources/api";
import { errorReason } from "../datasources/reasons";
import { importGrafana } from "./api";
import {
  type GrafanaFile,
  type GrafanaProblem,
  type GrafanaSource,
  kindOf,
  MAX_IMPORT_BYTES,
  readGrafana,
  type Suggestion,
  suggestSource,
  withConstants,
  withTitle,
} from "./grafana";
import { panelCounts, ReportView } from "./ImportReport";
import { noticeKey } from "./importNotice";
import "../admin/admin.css";
import "./provisioning.css";
import { TableScroll } from "../../components/Table";

/** Spelled out like the other roles of the stacking table (components/stackTable.ts). */
const ROW_HEADER = { role: "rowheader" } as const;

const STEPS = ["file", "sources", "report", "done"] as const;
type Step = (typeof STEPS)[number];

const STEP_LABEL: Record<Step, MessageKey> = {
  file: "provisioning.import.stepFile",
  sources: "provisioning.import.stepSources",
  report: "provisioning.import.stepReport",
  done: "provisioning.import.stepDone",
};

const PROBLEM_TEXT: Record<GrafanaProblem | "tooLarge" | "unreadable", MessageKey> = {
  json: "provisioning.import.notJson",
  notDashboard: "provisioning.import.notDashboard",
  tooLarge: "provisioning.import.tooLarge",
  unreadable: "provisioning.import.unreadable",
};

const SUGGESTION_TEXT: Record<Suggestion, MessageKey> = {
  orgDefault: "provisioning.import.orgDefault",
  sameName: "provisioning.import.sameName",
  sameKind: "provisioning.import.sameKind",
  none: "provisioning.import.noSource",
};

/** Why the server could not read the file (its `problem` codes, docs/api/provisioning.md). */
const SERVER_PROBLEM: Record<string, MessageKey> = {
  not_object: "provisioning.import.problem.not_object",
  resource_kind: "provisioning.import.problem.resource_kind",
  schema_too_old: "provisioning.import.problem.schema_too_old",
  no_panels: "provisioning.import.problem.no_panels",
  model_check: "provisioning.import.problem.model_check",
};

/** The oldest schema the import reads without approximating much more. */
const OLD_SCHEMA = 16;

function sizeText(bytes: number, language: string): string {
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  return bytes >= 1024 * 1024
    ? `${format.format(bytes / (1024 * 1024))} MB`
    : `${format.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/**
 * "Grafana-Dashboard importieren" (board Provisioning.dc.html, frames 9 to 12): the file, a
 * Kalzit data source for each one the file names, then the report of what is converted,
 * approximated and skipped. Nothing is created before the last step; the server only reads the
 * description, runs nothing and installs nothing.
 */
export function GrafanaImportPage() {
  const { t, language } = useI18n();
  const ids = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const org = useCurrentOrg();
  const orgId = org?.id ?? "";
  const permissions = useOrgPermissions();
  const search = useSearch({ strict: false }) as { folder?: string };
  const folders = useQuery({ ...foldersQuery(orgId), enabled: orgId !== "" });
  const sources = useQuery({ ...datasourcesQuery(orgId), enabled: orgId !== "" });
  const available = (sources.data ?? []).map((s) => ({
    id: s.id,
    kind: s.kind,
    name: s.name,
    ...(s.isDefault === true ? { isDefault: true } : {}),
    query: sourceAccess(s.access, permissions).query,
  }));

  const [step, setStep] = useState<Step>("file");
  const [mode, setMode] = useState<"upload" | "paste">("upload");
  const [pasted, setPasted] = useState("");
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [read, setRead] = useState<GrafanaFile | null>(null);
  const [problem, setProblem] = useState<keyof typeof PROBLEM_TEXT | null>(null);
  // The server's reason for an unreadable file, with its params.
  const [detail, setDetail] = useState<Record<string, string> | null>(null);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState<string | null>(search.folder ?? null);
  // What the person chose; everything else follows the proposal, also once the list of data
  // sources arrives after the file was read.
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const mapping: Record<string, string> = {
    ...Object.fromEntries(
      (read?.sources ?? []).map((source) => [source.key, suggestSource(source, available).id]),
    ),
    ...chosen,
  };
  // The constants an export for another instance asks for, as Grafana asks on its import (GI-26).
  const [constants, setConstants] = useState<Record<string, string>>({});
  const [report, setReport] = useState<ImportReport | null>(null);
  const [previous, setPrevious] = useState<PreviousImport | null>(null);
  const [replace, setReplace] = useState(true);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const title = t("provisioning.import.title");
  const documentTitle = t("app.documentTitle", { page: title });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);
  // Each step starts at its heading, so keyboard and screen reader users land where it begins.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the step changes.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  function take(text: string, from: { name: string; size: number } | null) {
    const result = readGrafana(text);
    setDetail(null);
    if (typeof result === "string") {
      setProblem(result);
      setRead(null);
      setFile(null);
      return;
    }
    setProblem(null);
    setRead(result);
    setFile(from);
    setName(result.title);
    setConstants(Object.fromEntries(result.constants.map((c) => [c.name, c.value])));
    // The folder Grafana's API answer names, when one of that name takes the dashboard (GI-36).
    if (search.folder === undefined) {
      const fold = (value: string) => value.trim().toLowerCase();
      const same = (folders.data ?? []).find(
        (f) =>
          result.folderTitle !== "" &&
          fold(f.name) === fold(result.folderTitle) &&
          f.access?.write !== false,
      );
      if (same !== undefined) setFolder(same.id);
    }
    setChosen({});
    setReport(null);
    setPrevious(null);
  }

  async function takeFile(picked: File) {
    if (picked.size > MAX_IMPORT_BYTES) {
      setProblem("tooLarge");
      setRead(null);
      return;
    }
    take(await picked.text(), { name: picked.name, size: picked.size });
  }

  // Importing the same Grafana dashboard again replaces the earlier import unless people pick a copy.
  const replacing = previous?.canReplace === true && replace ? previous : null;
  const request = (dryRun: boolean) => ({
    dashboard: withConstants(
      withTitle(read?.document, name.trim() === "" ? (read?.title ?? "") : name.trim()),
      constants,
    ),
    datasources: Object.fromEntries(Object.entries(mapping).filter(([, id]) => id !== "")),
    // A replacement stays in its folder; it saves over the version people saw.
    ...(folder === null || (!dryRun && replacing !== null) ? {} : { folderId: folder }),
    ...(!dryRun && replacing !== null
      ? { replace: replacing.dashboardId, replaceVersion: replacing.version }
      : {}),
    // The panel left where a skipped one was, in the language of the person importing.
    placeholder: t("provisioning.import.placeholder"),
    dryRun,
  });

  // Counts the steps back: a report asked for before one is of values that may have changed.
  const turn = useRef(0);
  const preview = useMutation({
    mutationFn: (_turn: number) => importGrafana(orgId, request(true)),
    onSuccess: (answer, asked) => {
      if (asked !== turn.current) return;
      setReport(answer.report);
      setPrevious(answer.previous);
      setReplace(answer.previous?.canReplace === true);
      setStep("report");
    },
    onError: (error, asked) => {
      const reason = errorReason(error);
      if (asked === turn.current && reason?.reason === "dashboards.import_unreadable") {
        setProblem("unreadable");
        setDetail(reason.params ?? null);
        setStep("file");
      }
    },
  });

  const create = useMutation({
    mutationFn: () => importGrafana(orgId, request(false)),
    onSuccess: async (answer) => {
      await queryClient.invalidateQueries({ queryKey: [DASHBOARDS_KEY] });
      if (answer.dashboardId === null) return;
      const panels = panelCounts(answer.report);
      writePreference(noticeKey(answer.dashboardId), JSON.stringify({ at: Date.now(), ...panels }));
      void navigate({
        to: "/dashboards/$dashboardId",
        params: { dashboardId: answer.dashboardId },
        search: {},
      });
    },
  });

  /**
   * A step back. The report is asked for again the next time: the name, a constant, the folder or
   * the mapping may be another then. Which dashboard it replaces stays known: the folder step
   * says that its folder is kept.
   */
  function back(to: Step) {
    turn.current += 1;
    setReport(null);
    preview.reset();
    create.reset();
    setStep(to);
  }

  const canWriteTop = permissions.has("dashboards:write");
  const folderName =
    folder === null
      ? t("dashboards.folders.none")
      : (folders.data?.find((f) => f.id === folder)?.name ?? "");
  const mapped = read?.sources.filter((source) => (mapping[source.key] ?? "") !== "").length ?? 0;
  const left = (read?.sources.length ?? 0) - mapped;
  const stepIndex = STEPS.indexOf(step);
  const problemText = (shown: keyof typeof PROBLEM_TEXT) => {
    const code = detail?.problem;
    const key = code === undefined ? undefined : SERVER_PROBLEM[code];
    return shown === "unreadable" && key !== undefined && detail !== null
      ? t(key, detail)
      : t(PROBLEM_TEXT[shown]);
  };
  // Only sources the person may query, grouped by kind; the kind of the file's source first.
  const choices = (source: GrafanaSource) => {
    const own = kindOf(source.type);
    const usable = available.filter((candidate) => candidate.query);
    const kinds = [...new Set(usable.map((candidate) => candidate.kind))].sort((a, b) =>
      a === own ? -1 : b === own ? 1 : a.localeCompare(b),
    );
    return kinds.map((kind) => ({
      kind,
      sources: usable.filter((candidate) => candidate.kind === kind),
    }));
  };
  // A dashboard with live public links needs `dashboards:public` to be replaced: that refusal
  // names the links, which the general "forbidden" text would hide. A refused replacement is
  // about the dashboard, not the folder.
  const failure = (error: unknown, replaced: { title: string } | null = null) =>
    errorReason(error)?.reason === "sharing.public_links_active"
      ? errorMessage(t, error)
      : isApiError(error, "version_conflict")
        ? t("provisioning.import.replaceConflict")
        : isApiError(error, "forbidden")
          ? replaced !== null
            ? t("provisioning.import.replaceForbidden", { title: replaced.title })
            : t("provisioning.import.forbidden", { folder: folderName })
          : errorMessage(t, error);

  return (
    <div className="page prov-page">
      <Breadcrumbs
        crumbs={[
          { label: t("dashboards.title"), link: { to: "/dashboards", search: {} } },
          { label: title },
        ]}
      />
      <ol className="prov-steps" aria-label={t("provisioning.import.steps")}>
        {STEPS.map((id, index) => (
          <li
            key={id}
            className="prov-steps__step"
            aria-current={id === step ? "step" : undefined}
            data-done={index < stepIndex ? "" : undefined}
          >
            <span className="prov-steps__mark" aria-hidden="true">
              {index < stepIndex ? <Icon name="check" /> : index + 1}
            </span>
            <span className="prov-steps__name">{t(STEP_LABEL[id])}</span>
            {index < stepIndex ? (
              <span className="visually-hidden">{t("provisioning.import.stepDoneMark")}</span>
            ) : null}
          </li>
        ))}
      </ol>

      {step === "file" ? (
        <section className="prov-card" aria-labelledby={`${ids}-file`}>
          <h1 id={`${ids}-file`} ref={headingRef} tabIndex={-1} className="prov-card__title">
            {title}
          </h1>
          <p className="prov-card__lead">{t("provisioning.import.lead")}</p>
          <div>
            <SegmentedControl
              label={t("provisioning.import.mode")}
              value={mode}
              options={[
                { value: "upload", label: t("provisioning.import.upload") },
                { value: "paste", label: t("provisioning.import.paste") },
              ]}
              onChange={setMode}
            />
          </div>
          {mode === "upload" ? (
            <FileDrop
              size="large"
              accept="application/json,.json"
              label={t("provisioning.import.drop")}
              hint={t(
                file === null ? "provisioning.import.dropHint" : "provisioning.import.otherFile",
              )}
              error={problem === null ? undefined : problemText(problem)}
              file={
                file === null
                  ? undefined
                  : {
                      name: file.name,
                      detail: t("provisioning.import.fileRead", {
                        size: sizeText(file.size, language),
                      }),
                    }
              }
              onFile={(picked) => void takeFile(picked)}
            />
          ) : (
            <Field
              label={t("provisioning.import.json")}
              id={`${ids}-json`}
              error={problem === null ? undefined : problemText(problem)}
              announceError
            >
              <Textarea
                mono
                className="prov-json"
                spellCheck={false}
                value={pasted}
                onChange={(event) => {
                  setPasted(event.currentTarget.value);
                  // What was read is no longer what stands here.
                  setRead(null);
                  setFile(null);
                  setProblem(null);
                }}
              />
              <div>
                <Button disabled={pasted.trim() === ""} onClick={() => take(pasted, null)}>
                  {t("provisioning.import.readJson")}
                </Button>
              </div>
            </Field>
          )}
          {read === null ? null : (
            <>
              <div className="prov-found">
                <h2 className="prov-found__title">{t("provisioning.import.found")}</h2>
                <ul className="prov-found__list">
                  <li>{t("provisioning.import.foundTitle", { title: read.title })}</li>
                  {read.schemaVersion === null ? null : (
                    <li>{t("provisioning.import.foundSchema", { version: read.schemaVersion })}</li>
                  )}
                  <li>
                    {t("provisioning.import.foundPanels", { panels: read.panels, rows: read.rows })}
                  </li>
                  <li>{t("provisioning.import.foundVariables", { count: read.variables })}</li>
                  <li>{t("provisioning.import.foundSources", { count: read.sources.length })}</li>
                  <li>{t("provisioning.import.foundAnnotations", { count: read.annotations })}</li>
                </ul>
              </div>
              {read.libraryPanels > 0 ? (
                <p className="prov-hint">
                  {t("provisioning.import.libraryPanels", { count: read.libraryPanels })}
                </p>
              ) : null}
              {read.schemaVersion !== null && read.schemaVersion < OLD_SCHEMA ? (
                <p className="prov-hint">
                  {t("provisioning.import.oldSchema", { version: read.schemaVersion })}
                </p>
              ) : null}
              <div className="prov-fields">
                <Field label={t("provisioning.import.name")} id={`${ids}-name`}>
                  <Input
                    value={name}
                    maxLength={200}
                    onChange={(event) => setName(event.currentTarget.value)}
                  />
                </Field>
                {replacing === null ? (
                  <FolderPicker
                    folders={folders.data ?? []}
                    value={folder}
                    onChange={setFolder}
                    label={t("provisioning.import.folder")}
                    topLevel={canWriteTop}
                  />
                ) : (
                  <p className="prov-hint">
                    {t("provisioning.import.folderKept", { title: replacing.title })}
                  </p>
                )}
              </div>
              {read.constants.length > 0 ? (
                <div className="prov-fields">
                  <p className="prov-hint">{t("provisioning.import.constantsHint")}</p>
                  {read.constants.map((constant) => (
                    <TextField
                      key={constant.name}
                      label={t("provisioning.import.constant", { name: constant.label })}
                      value={constants[constant.name] ?? ""}
                      maxLength={1000}
                      onValueChange={(value) =>
                        setConstants((current) => ({ ...current, [constant.name]: value }))
                      }
                    />
                  ))}
                </div>
              ) : null}
              <p className="prov-card__note">{t("provisioning.import.rights")}</p>
            </>
          )}
          <div className="prov-card__actions">
            <Link to="/dashboards" search={{}} className={buttonClass()}>
              {t("dashboards.dialog.cancel")}
            </Link>
            <Button
              variant="primary"
              disabled={read === null}
              onClick={() =>
                setStep(read !== null && read.sources.length > 0 ? "sources" : "report")
              }
            >
              {t("provisioning.import.next")}
            </Button>
          </div>
        </section>
      ) : null}

      {step === "sources" && read !== null ? (
        <section className="prov-card" aria-labelledby={`${ids}-sources`}>
          <h1 id={`${ids}-sources`} ref={headingRef} tabIndex={-1} className="prov-card__title">
            {t("provisioning.import.sourcesTitle")}
          </h1>
          <p className="prov-card__lead">{t("provisioning.import.sourcesLead")}</p>
          <div className="admin-table-card">
            <TableScroll title={t("provisioning.import.sourcesTitle")}>
              {/* The rows stack on a phone; the roles are spelled out so they stay a table. */}
              <table className="admin-table prov-map" {...STACK_ROLES.table}>
                <thead {...STACK_ROLES.rowgroup}>
                  <tr {...STACK_ROLES.row}>
                    <th scope="col" {...STACK_ROLES.columnheader}>
                      {t("provisioning.import.inFile")}
                    </th>
                    <th scope="col" className="prov-map__num" {...STACK_ROLES.columnheader}>
                      {t("provisioning.import.uses")}
                    </th>
                    <th scope="col" {...STACK_ROLES.columnheader}>
                      {t("provisioning.import.inKalzit")}
                    </th>
                    <th scope="col" {...STACK_ROLES.columnheader}>
                      {t("provisioning.import.state")}
                    </th>
                  </tr>
                </thead>
                <tbody {...STACK_ROLES.rowgroup}>
                  {read.sources.map((source: GrafanaSource) => {
                    const chosen = mapping[source.key] ?? "";
                    const suggested = suggestSource(source, available);
                    const label =
                      source.key === "default"
                        ? t("provisioning.import.defaultSource")
                        : source.label;
                    return (
                      <tr key={source.key} {...STACK_ROLES.row}>
                        <th scope="row" className="prov-map__source" {...ROW_HEADER}>
                          <span className="prov-map__name">{label}</span>
                          <span className="prov-map__sub">
                            {[source.type, source.key === "default" ? "" : source.key]
                              .filter((part) => part !== "" && part !== label)
                              .join(" · ")}
                          </span>
                        </th>
                        <td
                          className="prov-map__num"
                          data-label={t("provisioning.import.uses")}
                          {...STACK_ROLES.cell}
                        >
                          {source.uses}
                        </td>
                        <td data-label={t("provisioning.import.inKalzit")} {...STACK_ROLES.cell}>
                          <Select
                            value={chosen}
                            aria-label={t("provisioning.import.sourceFor", { name: label })}
                            onChange={(id) =>
                              setChosen((current) => ({ ...current, [source.key]: id }))
                            }
                          >
                            <option value="">{t("provisioning.import.leaveOut")}</option>
                            {choices(source).map((group) => (
                              <optgroup key={group.kind} label={group.kind}>
                                {group.sources.map((candidate) => (
                                  <option key={candidate.id} value={candidate.id}>
                                    {candidate.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </Select>
                        </td>
                        <td
                          className="prov-map__state"
                          data-label={t("provisioning.import.state")}
                          {...STACK_ROLES.cell}
                        >
                          {chosen === ""
                            ? t(
                                suggested.why === "none"
                                  ? "provisioning.import.noSource"
                                  : "provisioning.import.leftOut",
                              )
                            : source.variable
                              ? t("provisioning.import.becomesFixed")
                              : chosen === suggested.id
                                ? t(SUGGESTION_TEXT[suggested.why])
                                : t("provisioning.import.chosen")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>
          {left > 0 ? <p className="prov-hint">{t("provisioning.import.leftOutHint")}</p> : null}
          {read.sources.some((source) => source.variable) ? (
            <p className="prov-hint">{t("provisioning.import.variableHint")}</p>
          ) : null}
          {preview.isError ? (
            <Notice tone="danger" icon={null} role="alert">
              {failure(preview.error)}
            </Notice>
          ) : null}
          <div className="prov-card__actions">
            <Button onClick={() => back("file")}>{t("provisioning.import.back")}</Button>
            <span className="prov-card__summary">
              {t("provisioning.import.mapped", { mapped, total: read.sources.length, left })}
            </span>
            <Button
              variant="primary"
              disabled={preview.isPending}
              onClick={() => preview.mutate(turn.current)}
            >
              {t("provisioning.import.showReport")}
            </Button>
          </div>
        </section>
      ) : null}

      {step === "report" && read !== null ? (
        <section className="prov-card" aria-labelledby={`${ids}-report`}>
          <h1 id={`${ids}-report`} ref={headingRef} tabIndex={-1} className="prov-card__title">
            {t("provisioning.import.reportOf", { title: name.trim() === "" ? read.title : name })}
          </h1>
          <p className="prov-card__lead">{t("provisioning.import.reportLeadBefore")}</p>
          {report === null ? (
            preview.isError ? (
              <>
                <Notice tone="danger" icon={null} role="alert">
                  {failure(preview.error)}
                </Notice>
                <div>
                  <Button onClick={() => preview.mutate(turn.current)}>{t("common.retry")}</Button>
                </div>
              </>
            ) : (
              <ReportLoader run={() => preview.mutate(turn.current)} pending={preview.isPending} />
            )
          ) : (
            <ReportView report={report} />
          )}
          {previous === null ? null : (
            <section className="prov-again" aria-labelledby={`${ids}-again`}>
              <h2 className="prov-again__title" id={`${ids}-again`}>
                {t("provisioning.import.againTitle", { title: previous.title })}
              </h2>
              <p className="prov-again__lead">
                {t("provisioning.import.againLead", { version: previous.version })}{" "}
                <Link
                  to="/dashboards/$dashboardId"
                  params={{ dashboardId: previous.dashboardId }}
                  search={{}}
                >
                  {t("provisioning.import.againOpen")}
                </Link>
              </p>
              {previous.canReplace ? (
                <RadioGroup
                  label={t("provisioning.import.againTitle", { title: previous.title })}
                  hideLabel
                  value={replace ? "replace" : "copy"}
                  onChange={(next) => setReplace(next === "replace")}
                >
                  <Radio value="replace" label={t("provisioning.import.againReplace")} />
                  <Radio value="copy" label={t("provisioning.import.againCopy")} />
                </RadioGroup>
              ) : (
                <p className="prov-hint">{t("provisioning.import.againCopyOnly")}</p>
              )}
            </section>
          )}
          {create.isError ? (
            <Notice tone="danger" icon={null} role="alert">
              {failure(create.error, replacing)}
            </Notice>
          ) : null}
          <div className="prov-card__actions">
            <Button onClick={() => back(read.sources.length > 0 ? "sources" : "file")}>
              {t("provisioning.import.back")}
            </Button>
            {report === null ? null : (
              <span className="prov-card__summary">
                {replacing !== null
                  ? t("provisioning.import.replaces", {
                      count: panelCounts(report).converted + panelCounts(report).approximated,
                      title: replacing.title,
                    })
                  : t(
                      folder === null
                        ? "provisioning.import.createsTop"
                        : "provisioning.import.creates",
                      {
                        count: panelCounts(report).converted + panelCounts(report).approximated,
                        folder: folderName,
                      },
                    )}
              </span>
            )}
            <Button
              variant="primary"
              disabled={report === null || create.isPending}
              onClick={() => create.mutate()}
            >
              {t(replacing !== null ? "provisioning.import.runReplace" : "provisioning.import.run")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** A file without data sources skips the mapping: its report is asked for when the step opens. */
function ReportLoader({ run, pending }: { run: () => void; pending: boolean }) {
  const { t } = useI18n();
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      run();
    }
  }, [run]);
  return (
    <p className="loading" role="status">
      {pending ? t("common.loading") : ""}
    </p>
  );
}
