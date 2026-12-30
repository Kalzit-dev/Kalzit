import { useId, useState } from "react";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { Dialog } from "../../../components/Dialog";
import { Field, FieldError, FieldHint, Textarea } from "../../../components/Field";
import { SettingRow, SettingRows } from "../../../components/SettingRow";
import { useI18n } from "../../../i18n/i18n";
import type { Setting } from "../../admin/api";
import { settingText } from "../../admin/catalog";
import { type Changes, lockHint, settingState } from "../../settings/rows";
import "../../admin/admin.css";
import "./ai-admin.css";
import { TableScroll } from "../../../components/Table";

/** The longest addition the server takes (`ai.notice_text`). */
const MAX_NOTICE_CHARS = 2000;

/**
 * "Which data leaves the server" (board frame 7): what each function sends, built from the
 * rules rather than typed, so it cannot drift from what the server does; below it the
 * administrators' own addition (`ai.notice_text`).
 */
export function PrivacyNotice({
  maxRows,
  noticeText,
  changes,
  found,
  rowId,
}: {
  maxRows: number;
  noticeText: Setting | undefined;
  changes: Changes;
  found: boolean;
  rowId: string;
}) {
  const { t, language } = useI18n();
  const titleId = useId();
  const rows = new Intl.NumberFormat(language).format(maxRows);
  const functions = [
    { name: t("ai.admin.privacy.explain"), text: t("ai.admin.privacy.explainText") },
    { name: t("ai.admin.privacy.draft"), text: t("ai.admin.privacy.draftText") },
    { name: t("ai.admin.privacy.summarize"), text: t("ai.admin.privacy.summarizeText", { rows }) },
    { name: t("ai.admin.privacy.chat"), text: t("ai.admin.privacy.chatText", { rows }) },
    { name: t("ai.admin.privacy.never"), text: t("ai.admin.privacy.neverText") },
  ];
  return (
    <Card aria-labelledby={titleId}>
      <div className="ai-card__head">
        <div className="ai-card__title">
          <h3 id={titleId}>{t("ai.admin.privacy.title")}</h3>
          <p className="settings-hint">{t("ai.admin.privacy.lead")}</p>
        </div>
        <span className="ai-chip">{t("ai.admin.privacy.forEveryone")}</span>
      </div>
      <div className="ai-table-wrap">
        <TableScroll title={t("ai.admin.privacy.title")}>
          <table className="ai-table ai-table--plain">
            <tbody>
              {functions.map((row) => (
                <tr key={row.name}>
                  <th scope="row" className="ai-table__label">
                    {row.name}
                  </th>
                  <td>{row.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
      {noticeText === undefined ? null : (
        <div className="ai-notice-text">
          <SettingRows>
            <NoticeTextRow setting={noticeText} changes={changes} found={found} rowId={rowId} />
          </SettingRows>
        </div>
      )}
    </Card>
  );
}

/** The administrators' paragraph under the notice, edited in a dialog and applied with undo. */
function NoticeTextRow({
  setting,
  changes,
  found,
  rowId,
}: {
  setting: Setting;
  changes: Changes;
  found: boolean;
  rowId: string;
}) {
  const { t } = useI18n();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const current = typeof setting.value === "string" ? setting.value : "";
  const [draft, setDraft] = useState(current);
  const text = settingText(t, setting);
  const locked = lockHint(t, setting) !== undefined;
  const error = changes.rejected?.key === setting.key ? changes.rejected.message : undefined;
  const tooLong = Array.from(draft).length > MAX_NOTICE_CHARS;
  const hint = t("ai.admin.privacy.additionHint", {
    count: Array.from(draft).length,
    max: MAX_NOTICE_CHARS,
  });
  return (
    <>
      <SettingRow
        id={rowId}
        label={text.label ?? setting.key}
        help={text.description}
        note={current === "" ? t("ai.admin.privacy.noAddition") : current}
        // A text set in kalzit.toml or the environment keeps the button, turned off.
        state={locked ? settingState(t, setting, changes, String) : undefined}
        error={error}
        announceError={false}
        found={found}
      >
        {(control) => (
          <Button
            size="small"
            aria-describedby={[control["aria-labelledby"], control["aria-describedby"]]
              .filter(Boolean)
              .join(" ")}
            disabled={locked}
            onClick={() => {
              setDraft(current);
              setOpen(true);
            }}
          >
            {t("ai.admin.privacy.editAddition")}
          </Button>
        )}
      </SettingRow>
      <Dialog
        open={open}
        title={t("ai.admin.privacy.additionTitle")}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t("ai.admin.dialog.cancel")}</Button>
            <Button
              variant="primary"
              aria-disabled={tooLong}
              onClick={() => {
                if (tooLong) return;
                setOpen(false);
                if (draft.trim() !== current) {
                  changes.apply(setting, draft.trim());
                }
              }}
            >
              {t("ai.admin.privacy.apply")}
            </Button>
          </>
        }
      >
        <Field id={fieldId} label={text.label ?? setting.key}>
          <Textarea
            className="ai-notice-text__field"
            rows={6}
            value={draft}
            aria-invalid={tooLong ? true : undefined}
            aria-describedby={`${fieldId}-hint`}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          {tooLong ? (
            <FieldError id={`${fieldId}-hint`}>{hint}</FieldError>
          ) : (
            <FieldHint id={`${fieldId}-hint`}>{hint}</FieldHint>
          )}
        </Field>
      </Dialog>
    </>
  );
}
