import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Avatar } from "../../../components/Avatar";
import { Button } from "../../../components/Button";
import { CutText } from "../../../components/CutText";
import { FilterPopover } from "../../../components/FilterPopover";
import { List, Row } from "../../../components/List";
import { ListArea } from "../../../components/ListArea";
import { LabelledSelect, ListToolbar } from "../../../components/ListToolbar";
import { Radio, RadioGroup } from "../../../components/Radio";
import { type MessageKey, type Translate, useI18n } from "../../../i18n/i18n";
import { awaitsFirstAnswer } from "../../../lib/firstAnswer";
import type { DateLocale } from "../../../lib/regionalFormat";
import { PersonAvatar } from "../../../people/PersonAvatar";
import { Held } from "../../../shell/Held";
import { usePhone } from "../../../styles/breakpoints";
import { SectionActions } from "../../settings/SectionActions";
import { auditActionLabel, knownAuditActions } from "../adminTexts";
import { type AuditEvent, type AuditFilter, adminKeys, listAudit } from "../api";
import { AUDIT_AREAS } from "../catalog";
import { useEmbeddedSection } from "../sections";
import { AuditExportDialog } from "./AuditExport";
import { auditDetails } from "./auditDetails";
import { type AuditPeriod, periodRange } from "./auditPeriod";
import { DateField, isBadDay } from "./DateField";
import { formatDateTime } from "./format";
import { PagedSelect, type PickerOption } from "./PagedSelect";
import { LoadState } from "./Section";
import "../admin.css";

/** A list to filter by (people, organizations), loaded page by page. */
export interface PickerSource {
  options: readonly PickerOption[] | undefined;
  /** The first options are on their way. */
  waiting?: boolean;
  error: unknown;
  onRetry: () => void;
  hasMore: boolean;
  onMore: () => void;
  loadingMore: boolean;
}

interface FilterInput {
  actor: string;
  action: string;
  period: AuditPeriod;
  /** The days of a time range of one's own. */
  from: string;
  to: string;
  orgId: string;
  /** "", "yes" (only through server-admin reach) or "no". */
  via: string;
}

const NO_FILTER: FilterInput = {
  actor: "",
  action: "",
  period: "",
  from: "",
  to: "",
  orgId: "",
  via: "",
};

const PERIODS = [
  ["", "admin.audit.anyTime"],
  ["today", "admin.audit.today"],
  ["7", "admin.audit.last7"],
  ["30", "admin.audit.last30"],
  ["own", "admin.audit.ownPeriod"],
] as const satisfies readonly (readonly [AuditPeriod, MessageKey])[];

/** What the time range's control says: the choice, or the days of a range of one's own. */
function periodText(t: Translate, input: FilterInput): string {
  const from = isBadDay(input.from) ? "" : input.from.trim();
  const to = isBadDay(input.to) ? "" : input.to.trim();
  if (input.period === "own" && (from !== "" || to !== "")) {
    return t(
      to === "" ? "admin.audit.since" : from === "" ? "admin.audit.until" : "admin.audit.range",
      { from, to },
    );
  }
  return t(PERIODS.find(([period]) => period === input.period)?.[1] ?? "admin.audit.anyTime");
}

/** The day filter covers whole days in the user's time zone. */
function toFilter(input: FilterInput, zone: string | null): AuditFilter {
  return {
    actor: input.actor === "" ? undefined : input.actor,
    action: input.action === "" ? undefined : input.action,
    // A day still being typed, or one that does not exist (2026-02-30), filters nothing yet; its
    // field says what is wrong.
    ...periodRange(
      input.period,
      {
        from: isBadDay(input.from) ? "" : input.from,
        to: isBadDay(input.to) ? "" : input.to,
      },
      zone,
      Date.now(),
    ),
    orgId: input.orgId === "" ? undefined : input.orgId,
    viaServerAdmin: input.via === "" ? undefined : input.via === "yes",
  };
}

/**
 * The audit log of an organization, or of the server when `orgId` is null: newest first, filtered
 * by who, what (one action or a whole area, the server filters by prefix) and when, one page at a
 * time. Filters apply as they change.
 */
export function AuditLog({
  orgId,
  actors,
  orgs,
  action = "",
}: {
  orgId: string | null;
  /** People to filter by; without them the person filter is not offered. */
  actors: PickerSource | undefined;
  /** Server audit log: organizations to narrow it to. */
  orgs?: PickerSource | undefined;
  /** The action or area filter to start with (`plugins.` from the plugins page). */
  action?: string;
}) {
  const { t, dateLocale, timeZone } = useI18n();
  const phone = usePhone();
  // A tab of the organization detail, whose header is not this log's.
  const embedded = useEmbeddedSection();
  const [input, setInput] = useState<FilterInput>({ ...NO_FILTER, action });
  const [exporting, setExporting] = useState(false);
  // Cursors of the pages before the current one; the last entry is the current page's cursor.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const filter = toFilter(input, timeZone);
  const backwards =
    filter.from !== undefined && filter.to !== undefined && filter.from >= filter.to;
  const cursor = cursors.at(-1);
  const page = useQuery({
    queryKey: [...adminKeys.audit(orgId, filter), cursor ?? ""],
    queryFn: () => listAudit(orgId, filter, cursor),
    placeholderData: keepPreviousData,
    enabled: !backwards,
  });
  const events = page.data?.items ?? [];
  // The server's entries name their organization: they come with the names, not first with ids.
  const namesWaiting = orgId === null && orgs?.waiting === true;
  const actions = knownAuditActions();

  function apply(next: FilterInput) {
    setInput(next);
    setCursors([undefined]);
  }
  const change = (field: Exclude<keyof FilterInput, "period">, value: string) =>
    apply({ ...input, [field]: value });

  // Those behind "Filter" next to the three asked for most: the organization, who acted how.
  const rest = [input.orgId, input.via].filter((value) => value !== "").length;
  // All that are set, by their control's name: a phone's one button says it or their number.
  const set = [
    input.actor === "" ? undefined : t("admin.audit.actor"),
    input.action === "" ? undefined : t("admin.audit.action"),
    // A time range of one's own filters nothing until a day is set.
    filter.from === undefined && filter.to === undefined ? undefined : periodText(t, input),
    input.orgId === "" ? undefined : t("admin.serverAudit.orgFilter"),
    input.via === "" ? undefined : t("admin.audit.via"),
  ].filter((name) => name !== undefined);

  const exportButton = (
    <Button disabled={backwards} onClick={() => setExporting(true)}>
      {t("admin.audit.export.button")}
    </Button>
  );

  return (
    <div className="admin-audit">
      {embedded ? null : <SectionActions>{exportButton}</SectionActions>}
      <ListToolbar
        label={t("admin.audit.filters")}
        actions={embedded ? exportButton : undefined}
        filters={{
          count: set.length,
          chosen: set[0],
          onReset: () => apply(NO_FILTER),
          controls: (
            <>
              {actors === undefined ? null : (
                <PagedSelect
                  label={t("admin.audit.actor")}
                  value={input.actor}
                  onChange={(value) => change("actor", value)}
                  anyLabel={t("admin.audit.anyone")}
                  {...actors}
                />
              )}
              <LabelledSelect
                label={t("admin.audit.action")}
                long
                value={input.action}
                onChange={(next) => change("action", next)}
              >
                <option value="">{t("admin.audit.anyAction")}</option>
                <optgroup label={t("admin.audit.areas")}>
                  {Object.entries(AUDIT_AREAS).map(([prefix, label]) => (
                    <option key={prefix} value={prefix}>
                      {t(label)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t("admin.audit.actions")}>
                  {actions.map((action) => (
                    <option key={action} value={action}>
                      {auditActionLabel(t, action)}
                    </option>
                  ))}
                </optgroup>
              </LabelledSelect>
              <FilterPopover label={t("admin.audit.period")} value={periodText(t, input)}>
                <RadioGroup
                  label={t("admin.audit.period")}
                  hideLabel
                  value={input.period}
                  onChange={(period) => apply({ ...input, period })}
                >
                  {PERIODS.map(([period, label]) => (
                    <Radio key={period} value={period} label={t(label)} />
                  ))}
                </RadioGroup>
                {input.period === "own" ? (
                  <>
                    <DateField
                      label={t("admin.audit.from")}
                      pickLabel={t("serverAdmin.audit.pickFrom")}
                      value={input.from}
                      onChange={(value) => change("from", value)}
                    />
                    <DateField
                      label={t("admin.audit.to")}
                      pickLabel={t("serverAdmin.audit.pickTo")}
                      value={input.to}
                      onChange={(value) => change("to", value)}
                      error={backwards ? t("admin.audit.toBeforeFrom") : undefined}
                    />
                  </>
                ) : null}
              </FilterPopover>
              <FilterPopover
                label={
                  rest === 0 ? t("common.filter.title") : t("common.filter.count", { count: rest })
                }
              >
                {orgs === undefined ? null : (
                  <PagedSelect
                    label={t("admin.serverAudit.orgFilter")}
                    value={input.orgId}
                    onChange={(value) => change("orgId", value)}
                    anyLabel={t("admin.serverAudit.anyOrg")}
                    {...orgs}
                  />
                )}
                {/* What server admins did here without being members (RG-4). */}
                <LabelledSelect
                  label={t("admin.audit.via")}
                  long
                  value={input.via}
                  onChange={(next) => change("via", next)}
                >
                  <option value="">{t("admin.audit.viaAll")}</option>
                  <option value="yes">{t("admin.audit.viaServerAdmin")}</option>
                  <option value="no">{t("admin.audit.viaMembers")}</option>
                </LabelledSelect>
              </FilterPopover>
            </>
          ),
        }}
      />

      {backwards ? null : page.data === undefined || namesWaiting ? (
        <LoadState error={page.error} onRetry={() => void page.refetch()} />
      ) : events.length === 0 ? (
        <p className="admin-empty">{t("admin.audit.empty")}</p>
      ) : (
        <ListArea>
          <List columns label={t("admin.audit.events")}>
            {events.map((event) => (
              <AuditRow
                key={event.id}
                event={event}
                orgName={
                  orgId === null
                    ? (id) => orgs?.options?.find((option) => option.id === id)?.label ?? id
                    : undefined
                }
                dateLocale={dateLocale}
                phone={phone}
              />
            ))}
          </List>
        </ListArea>
      )}

      {/* Below the entries, so it comes with them. */}
      <Held until={!awaitsFirstAnswer(page) && !namesWaiting}>
        <div className="admin-pager">
          <Button disabled={cursors.length <= 1} onClick={() => setCursors(cursors.slice(0, -1))}>
            {t("admin.audit.newer")}
          </Button>
          <Button
            disabled={backwards || page.data?.nextCursor === null || page.data === undefined}
            onClick={() => {
              // The page before stays while the next one loads; its cursor is not the next again.
              const next = page.isPlaceholderData ? undefined : page.data?.nextCursor;
              if (next !== null && next !== undefined) {
                setCursors([...cursors, next]);
              }
            }}
          >
            {t("admin.audit.older")}
          </Button>
        </div>
      </Held>
      {exporting ? (
        <AuditExportDialog orgId={orgId} filter={filter} onClose={() => setExporting(false)} />
      ) : null}
    </div>
  );
}

/**
 * One entry in two lines: what happened and when, then who, on what and the recorded values. The
 * row opens the rest a person rarely needs: the action's own name and the ids.
 */
function AuditRow({
  event,
  orgName,
  dateLocale,
  phone,
}: {
  event: AuditEvent;
  /** Server audit log: the name of an event's organization. */
  orgName: ((id: string) => string) | undefined;
  /** The rows render again when it changes. */
  dateLocale: DateLocale;
  /** The time stands in the second line there, so the first has room for the action. */
  phone: boolean;
}) {
  const { t, timeZone } = useI18n();
  // An actor id without a name is an account deleted since (RG-7): the entry stays, the name goes.
  const name =
    event.actorName ??
    (event.actorUserId == null ? t("admin.audit.system") : t("admin.audit.deletedAccount"));
  const token = event.actorTokenPrefix;
  const actor =
    token === undefined || token === null
      ? name
      : t("admin.audit.actorWithToken", { name, token: `${token}…` });
  const details = auditDetails(t, event, dateLocale, timeZone);
  const at = formatDateTime(event.createdAt, dateLocale, timeZone);
  const time = <time dateTime={new Date(event.createdAt).toISOString()}>{at}</time>;
  const who =
    event.actorAddress === null
      ? actor
      : t("admin.audit.actorFrom", { name: actor, address: event.actorAddress });
  const facts = [
    ...(phone ? [{ text: at, node: time }] : []),
    event.actorUserId == null
      ? who
      : {
          text: who,
          node: (
            <>
              {event.actorName == null ? (
                <Avatar name={name} size="small" gone />
              ) : (
                <PersonAvatar id={event.actorUserId} name={name} size="small" />
              )}{" "}
              {who}
            </>
          ),
        },
    details.about,
    details.facts,
    ...(orgName === undefined
      ? []
      : [event.orgId === null ? null : t("admin.serverAudit.org", { name: orgName(event.orgId) })]),
  ];
  const raw = [`${t("admin.audit.action")}: ${event.action}`, ...details.raw];
  return (
    <Row
      title={auditActionLabel(t, event.action)}
      facts={facts}
      detail={phone ? undefined : time}
      // One cut line each, whole in the title.
      more={raw.map((line) => (
        <CutText key={line} className="admin-table__mono truncate" text={line} />
      ))}
    />
  );
}
