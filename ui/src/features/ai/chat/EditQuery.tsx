import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../components/Button";
import { FormAlert } from "../../../components/FormAlert";
import { useI18n } from "../../../i18n/i18n";
import { errorMessage } from "../../dashboards/ui/errors";
import { QueryEditor } from "../../datasources/editors/QueryEditor";
import { aiErrorText } from "../reasons";
import "./ask.css";

/** It opens where the query was, often half behind the composer: it comes into view once. */
function showWhole(editor: HTMLElement | null) {
  editor?.scrollIntoView?.({ block: "center", behavior: "instant" });
}

/**
 * The query of an answer, changed by the person and run by the server (board Ask091, frame 6):
 * read-only, with the person's rights, without asking the model. The source's own editor.
 */
export function EditQuery({
  orgId,
  datasource,
  query: first,
  onRun,
  onDone,
}: {
  orgId: string;
  datasource: { id: string; kind: string };
  query: unknown;
  /** Runs it and keeps its result; a refusal throws. */
  onRun: (query: unknown) => Promise<void>;
  /** It ran, or the person gave up the change. */
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState(first);
  const [pending, setPending] = useState(false);
  const run = useMutation({ mutationFn: () => onRun(query), onSuccess: onDone });
  const start = () => {
    if (!run.isPending && !pending) {
      run.mutate();
    }
  };
  return (
    <section ref={showWhole} className="ask-edit" aria-label={t("ai.chat.editQuery")}>
      <QueryEditor
        orgId={orgId}
        datasource={datasource}
        query={query}
        onChange={setQuery}
        onRun={start}
        onPendingText={setPending}
      />
      <FormAlert>
        {run.isError ? (aiErrorText(t, run.error) ?? errorMessage(t, run.error)) : null}
      </FormAlert>
      <div className="ask-row">
        <Button variant="primary" size="small" loading={run.isPending} onClick={start}>
          {t("ai.chat.edit.run")}
        </Button>
        <Button variant="ghost" size="small" onClick={onDone}>
          {t("ai.chat.edit.discard")}
        </Button>
        <span className="ask-quiet">{t("ai.chat.edit.hint")}</span>
      </div>
    </section>
  );
}
