import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { ListSearch } from "../../../components/ListToolbar";
import { Popover } from "../../../components/Popover";
import { RowButton } from "../../../components/RowButton";
import { Tag } from "../../../components/Tag";
import { useI18n } from "../../../i18n/i18n";
import { loadFailure } from "../../../lib/loadFailure";
import { SEARCH_DELAY_MS } from "../../../lib/searchDelay";
import { LoadFailedNotice } from "../../../shell/LoadFailedNotice";
import { DASHBOARDS_KEY, fetchDashboards } from "../../dashboards/api";
import "./ask.css";

/** A dashboard a question is asked about. */
export interface ChatContext {
  id: string;
  title: string;
}

/** Dashboards the picker lists at once; the search finds the others. */
const SHOWN = 8;

/**
 * "Context" in the composer (board Ask091, frame 8): the dashboard the next questions are about.
 * A button that finds one by its title, then a tag that takes it off. The server checks the right
 * to it again when the question is sent.
 */
export function ContextButton({
  orgId,
  value,
  onChange,
}: {
  orgId: string;
  value: ChatContext | null;
  onChange: (context: ChatContext | null) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  if (value !== null) {
    return (
      <Tag
        icon="dashboards"
        onRemove={() => onChange(null)}
        removeLabel={t("ai.chat.removeContext")}
      >
        {value.title}
      </Tag>
    );
  }
  return (
    <>
      <Button
        ref={buttonRef}
        variant="ghost"
        icon="dashboards"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
      >
        {t("ai.chat.contextButton")}
      </Button>
      <Popover
        open={open}
        onClose={(returnFocus) => {
          setOpen(false);
          if (returnFocus) {
            buttonRef.current?.focus();
          }
        }}
        anchorRef={buttonRef}
        title={t("ai.chat.contextTitle")}
        initialFocus={searchRef}
        sheet
      >
        <DashboardSearch
          orgId={orgId}
          searchRef={searchRef}
          onPick={(picked) => {
            setOpen(false);
            onChange(picked);
          }}
        />
      </Popover>
    </>
  );
}

function DashboardSearch({
  orgId,
  searchRef,
  onPick,
}: {
  orgId: string;
  searchRef: RefObject<HTMLInputElement | null>;
  onPick: (context: ChatContext) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search]);
  const found = useQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "ask-context", q],
    queryFn: ({ signal }) => fetchDashboards(orgId, q === "" ? {} : { q }, signal),
    placeholderData: keepPreviousData,
  });
  const failure = loadFailure(found);
  const items = (found.data?.items ?? []).slice(0, SHOWN);
  return (
    <div className="ask-pick">
      <p className="ask-quiet">{t("ai.chat.contextHint")}</p>
      <ListSearch
        ref={searchRef}
        label={t("ai.chat.contextSearch")}
        value={search}
        onChange={setSearch}
        autoComplete="off"
      />
      {failure === null ? null : (
        <LoadFailedNotice text={t("ai.chat.contextFailed")} failure={failure} />
      )}
      {items.length === 0 ? null : (
        <ul className="ask-plain ask-plain--rows" aria-label={t("ai.chat.contextList")}>
          {items.map((dashboard) => {
            const title = dashboard.title || t("dashboards.untitled");
            return (
              <li key={dashboard.id}>
                <RowButton icon="dashboards" onClick={() => onPick({ id: dashboard.id, title })}>
                  {title}
                </RowButton>
              </li>
            );
          })}
        </ul>
      )}
      <p className="ask-quiet" role="status">
        {found.isSuccess && items.length === 0 ? t("ai.chat.contextNone") : null}
      </p>
    </div>
  );
}
