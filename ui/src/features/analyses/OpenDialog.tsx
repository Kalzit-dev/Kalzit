import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { buttonClass } from "../../components/Button";
import { ComboboxField, ComboboxList } from "../../components/Combobox";
import { Dialog } from "../../components/Dialog";
import { FieldHint } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { useCombobox } from "../../components/useCombobox";
import { useI18n } from "../../i18n/i18n";
import { SEARCH_DELAY_MS } from "../../lib/searchDelay";
import { relativeTime } from "../../shell/startData";
import { errorMessage } from "../dashboards/ui/errors";
import { ANALYSES_KEY, type Analysis, fetchAnalyses } from "./api";
import "../dashboards/ui/shared.css";
import "./analyses.css";

const OPEN_LIMIT = 20;

/**
 * Explore's "Open" (Ctrl+O): the saved analyses as a quick picker, newest change first. Typing
 * filters, Up and Down move, Enter opens (not while the list still belongs to the search before).
 * Analyses whose data source the user may not query are listed but cannot be opened here, as in the
 * list.
 */
export function OpenDialog({
  orgId,
  onOpen,
  onClose,
}: {
  orgId: string;
  onOpen: (analysis: Analysis) => void;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const list = useQuery({
    queryKey: [ANALYSES_KEY, orgId, "open", q],
    queryFn: ({ signal }) =>
      fetchAnalyses(orgId, { q, sort: "updated", limit: OPEN_LIMIT }, signal),
    placeholderData: keepPreviousData,
  });
  const items = list.data?.items ?? [];
  // The list still shows the search before: the pause in typing, then the answer on its way.
  const waiting = text.trim() !== q || list.isPlaceholderData;
  const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  const now = Date.now();

  const combobox = useCombobox({
    groups: [
      {
        key: "analyses",
        options: items.map((item) => ({ key: item.id, item, disabled: !item.mayQuery })),
      },
    ],
    onChoose: ({ item }) => onOpen(item),
    search: text,
    waiting,
  });

  return (
    <Dialog
      title={t("analyses.open.title")}
      onClose={onClose}
      // A picker discards nothing: the X in the title line closes it, no Cancel at the bottom.
      footer={
        <Link
          to="/explore/saved"
          search={{}}
          className={buttonClass({ variant: "ghost" })}
          onClick={onClose}
        >
          {t("analyses.open.all")}
        </Link>
      }
    >
      <div className="analysis-open">
        <ComboboxField
          combobox={combobox}
          label={t("analyses.list.search")}
          value={text}
          onValueChange={setText}
          status={
            waiting || !list.isSuccess
              ? ""
              : t(items.length === 1 ? "analyses.picker.countOne" : "analyses.picker.countMany", {
                  count: items.length,
                })
          }
          data-autofocus
        />
        {list.isError ? <FormAlert>{errorMessage(t, list.error)}</FormAlert> : null}
        <ComboboxList
          combobox={combobox}
          label={t("analyses.open.options")}
          scroll
          renderOption={({ item }) => (
            <span className="analysis-row__title">
              <span className="truncate" title={item.title}>
                {item.title}
              </span>
              <span className="analysis-row__detail">
                {item.mayQuery
                  ? relativeTime(relative, item.updatedAt, now, t("analyses.justNow"))
                  : t("analyses.picker.noQueryRight")}
              </span>
            </span>
          )}
        />
        {list.isPending || items.length > 0 ? null : (
          <FieldHint>
            {q === "" ? t("analyses.open.empty") : t("analyses.empty.search", { q })}
          </FieldHint>
        )}
      </div>
    </Dialog>
  );
}
