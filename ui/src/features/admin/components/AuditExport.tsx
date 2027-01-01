import { useEffect, useRef, useState } from "react";
import { saveFile } from "../../../analysis/api";
import type { ExportLanguage } from "../../../api/generated/shapes";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { Form } from "../../../components/Form";
import { Hint } from "../../../components/Hint";
import { Notice } from "../../../components/Notice";
import { Radio, RadioGroup } from "../../../components/Radio";
import { useI18n } from "../../../i18n/i18n";
import { errorMessage } from "../../dashboards/ui/errors";
import { type AuditExportFormat, type AuditFilter, exportAudit } from "../api";
import "../admin.css";
import "../../dashboards/ui/shared.css";

const FORMATS: readonly AuditExportFormat[] = ["csv", "json"];
const LANGUAGES: readonly ExportLanguage[] = ["de", "en"];

/**
 * Exports the audit log with the filters the list shows, every page of it, as CSV or JSON. The
 * server checks the right to read the log and records the export there.
 */
export function AuditExportDialog({
  orgId,
  filter,
  onClose,
}: {
  orgId: string | null;
  filter: AuditFilter;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [format, setFormat] = useState<AuditExportFormat>("csv");
  const [numbers, setNumbers] = useState<ExportLanguage>(language === "de" ? "de" : "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Closing the dialog or leaving the page cancels the export.
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  function close() {
    running.current?.abort();
    onClose();
  }

  async function submit() {
    setBusy(true);
    setError(null);
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    try {
      saveFile(await exportAudit(orgId, filter, format, numbers, controller.signal));
      running.current = null;
      onClose();
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Dialog
      open
      title={t("admin.audit.export.title")}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{t("admin.common.cancel")}</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy}>
            {busy ? t("admin.audit.export.working") : t("admin.audit.export.submit")}
          </Button>
        </>
      }
    >
      <Form>
        <RadioGroup label={t("admin.audit.export.format")} value={format} onChange={setFormat}>
          {FORMATS.map((f) => (
            <Radio key={f} value={f} label={t(`admin.audit.export.format.${f}`)} />
          ))}
        </RadioGroup>
        {format === "csv" ? (
          <RadioGroup label={t("analysis.export.language")} value={numbers} onChange={setNumbers}>
            {LANGUAGES.map((l) => (
              <Radio key={l} value={l} label={t(`analysis.export.language.${l}`)} />
            ))}
          </RadioGroup>
        ) : null}
        <Hint>{t("admin.audit.export.hint")}</Hint>
        {error === null ? null : (
          <Notice tone="danger" role="alert">
            {errorMessage(t, error)}
          </Notice>
        )}
      </Form>
    </Dialog>
  );
}
