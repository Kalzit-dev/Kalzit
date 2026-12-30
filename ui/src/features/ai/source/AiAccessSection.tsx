import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { Field, FieldError } from "../../../components/Field";
import { Icon } from "../../../components/Icon";
import { Switch } from "../../../components/Switch";
import { TagInput } from "../../../components/TagInput";
import { draftValues, type TagInputDraft } from "../../../components/tagInputDraft";
import { useI18n } from "../../../i18n/i18n";
import { showToast } from "../../../lib/toasts";
import { errorText } from "../../admin/errors";
import {
  type AiAccess,
  aiAdminKeys,
  fetchAiAccess,
  MAX_EXCLUDED_FIELD_CHARS,
  MAX_EXCLUDED_FIELDS,
  saveAiAccess,
} from "../adminApi";
import { aiErrorText } from "../reasons";
import { useAiStatus } from "../useAiStatus";
import "../../datasources/datasources.css";
import "../../settings/settings.css";
import "../admin/ai-admin.css";

type AccessInput = { readable: boolean; excludedFields: string[] };

/** Whether a field name or dotted path is one the server takes: no empty parts, no line breaks. */
function fieldProblem(name: string): boolean {
  return (
    name.length > MAX_EXCLUDED_FIELD_CHARS ||
    name.split(".").some((part) => part.trim() === "") ||
    Array.from(name).some((char) => (char.codePointAt(0) ?? 0) < 32 || char === "\u007f")
  );
}

/**
 * "AI may read" of one data source (board frame 6), part of its settings while AI is usable:
 * the switch (closed by default), what then leaves the server and the row limit, and the fields
 * whose values AI never receives. Changes apply at once with undo; who may not edit the source
 * sees them read-only with the reason.
 */
export function AiAccessSection({
  orgId,
  datasourceId,
  kind,
  canWrite,
}: {
  orgId: string;
  datasourceId: string;
  kind: string;
  canWrite: boolean;
}) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const ids = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const { status } = useAiStatus();
  const queryKey = aiAdminKeys.access(orgId, datasourceId);
  const access = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchAiAccess(orgId, datasourceId, signal),
  });
  const [draft, setDraft] = useState<TagInputDraft>("");
  // Why what stands in the input was not added, and why the last save failed.
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [saveError, setSaveError] = useState<string | undefined>(undefined);
  const save = useMutation({
    mutationFn: (
      input: AccessInput & { previous?: AiAccess; undoable: boolean; added?: readonly string[] },
    ) =>
      saveAiAccess(orgId, datasourceId, {
        readable: input.readable,
        excludedFields: input.excludedFields,
      }),
    onMutate: () => setSaveError(undefined),
    onSuccess: (saved, input) => {
      queryClient.setQueryData(queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: aiAdminKeys.readable(orgId) });
      const previous = input.previous;
      showToast({
        message: t("ai.source.saved"),
        undo:
          input.undoable && previous !== undefined
            ? () =>
                save.mutate({
                  readable: previous.readable,
                  excludedFields: previous.excludedFields,
                  undoable: false,
                })
            : undefined,
      });
    },
    onError: (error, { added = [] }) => {
      setSaveError(aiErrorText(t, error) ?? errorText(t, error));
      // The names that were not saved go back into the input. A new list each time: names pasted
      // during the save wait there too, until the person adds them again.
      setDraft((now) => [...new Set([...added, ...draftValues(now)])]);
      inputRef.current?.focus();
    },
  });

  const titleId = `${ids}-title`;
  if (access.data === undefined) {
    return (
      <section id="ai" className="ds-card" aria-labelledby={titleId}>
        <div className="ds-card__head">
          <div className="ds-card__title">
            <h2 id={titleId}>{t("ai.source.title")}</h2>
          </div>
        </div>
        <div className="ds-card__body">
          {/* The region stays while its words change from loading to the failure. */}
          <div role="status">
            {access.isError ? (
              <FieldError announce={false}>{errorText(t, access.error)}</FieldError>
            ) : (
              <p className="loading">{t("common.loading")}</p>
            )}
          </div>
        </div>
      </section>
    );
  }
  const current = access.data;
  const maxRows = status?.maxRowsToModel;
  const busy = save.isPending;

  function apply(next: AccessInput, added: readonly string[] = []) {
    save.mutate({ ...next, previous: current, undoable: true, added });
  }

  /** What is not a name stays in the input with the reason; the rest of a pasted list is added. */
  function add(names: string[]) {
    const refused = names.filter(fieldProblem);
    const known = new Set(current.excludedFields.map((field) => field.toLowerCase()));
    const added: string[] = [];
    for (const name of names) {
      if (!refused.includes(name) && !known.has(name.toLowerCase())) {
        known.add(name.toLowerCase());
        added.push(name);
      }
    }
    if (current.excludedFields.length + added.length > MAX_EXCLUDED_FIELDS) {
      setDraft(names);
      setFieldError(t("ai.source.tooMany", { max: MAX_EXCLUDED_FIELDS }));
      return;
    }
    setDraft(refused);
    setFieldError(
      refused.length === 0
        ? undefined
        : t("ai.source.fieldInvalid", { max: MAX_EXCLUDED_FIELD_CHARS }),
    );
    if (added.length > 0) {
      apply(
        { readable: current.readable, excludedFields: [...current.excludedFields, ...added] },
        added,
      );
    }
  }

  return (
    <section id="ai" className="ds-card" aria-labelledby={titleId} tabIndex={-1}>
      <div className="ds-card__head">
        <div className="ds-card__title">
          <h2 id={titleId}>{t("ai.source.title")}</h2>
          <p className="ds-card__sub">{t("ai.source.lead")}</p>
        </div>
      </div>
      <div className="ds-card__body">
        {canWrite ? null : (
          <p className="ds-locked">
            <Icon name="lock" />
            <span>{t("ai.source.readOnly")}</span>
          </p>
        )}
        <div className="ai-source__switch">
          <div className="ai-source__text">
            <h3 className="ai-source__heading" id={`${ids}-readable`}>
              {t("ai.source.readable")}
            </h3>
            <p className="settings-hint" id={`${ids}-readable-text`}>
              {t("ai.source.readableText")}
            </p>
          </div>
          <Switch
            checked={current.readable}
            disabled={!canWrite}
            aria-disabled={busy || undefined}
            aria-labelledby={`${ids}-readable`}
            aria-describedby={`${ids}-readable-text`}
            onChange={(event) => {
              if (!busy) {
                apply({
                  readable: event.currentTarget.checked,
                  excludedFields: current.excludedFields,
                });
              }
            }}
          />
        </div>
        <p className="ai-note">
          <span>
            <strong>{t("ai.source.leaves")}</strong> {t("ai.source.leavesText")}
            {maxRows === undefined
              ? null
              : ` ${t("ai.source.rowLimit", { rows: new Intl.NumberFormat(language).format(maxRows) })}`}
          </span>
        </p>
        {current.outwardFacing === true ? (
          <p className="ai-note">
            <Icon name="alert" />
            <span>
              <strong>{t("ai.source.outwardTitle")}</strong> {t("ai.source.outwardText")}
            </span>
          </p>
        ) : null}
        <Field
          label={t("ai.source.excluded")}
          hint={
            <>
              {t("ai.source.excludedHint", { max: MAX_EXCLUDED_FIELDS })}
              {/* A Jira schema lists projects and boards; an issue's key begins with its project's. */}
              {kind === "jira" ? ` ${t("ai.source.jiraHint")}` : null}
            </>
          }
          error={saveError ?? fieldError}
          // Also the server's answer, which comes while the focus may be on a tag.
          announceError
          readOnlyValue={!canWrite}
        >
          <TagInput
            ref={inputRef}
            label={t("ai.source.excluded")}
            tags={current.excludedFields.map((name) => ({
              key: name,
              text: name,
              removeLabel: t("ai.source.removeFieldNamed", { name }),
            }))}
            mono
            value={draft}
            onValueChange={(value) => {
              setDraft(value);
              setFieldError(undefined);
              setSaveError(undefined);
            }}
            onAdd={add}
            onRemove={(name) =>
              apply({
                readable: current.readable,
                excludedFields: current.excludedFields.filter((field) => field !== name),
              })
            }
            busy={busy ? t("ai.admin.dialog.saving") : undefined}
            readOnly={!canWrite}
            empty={t("ai.source.noFields")}
            placeholder={t("ai.source.addField")}
          />
        </Field>
      </div>
    </section>
  );
}
