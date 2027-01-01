import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Breadcrumbs, type Crumb } from "../../components/Breadcrumbs";
import { EmptyState } from "../../components/EmptyState";
import { Page } from "../../components/Page";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Skeleton } from "../../components/Skeleton";
import { TabLinks } from "../../components/Tabs";
import { Tag } from "../../components/Tag";
import { useScrollStop } from "../../components/useScrollStop";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { type LoadFailure, loadFailure } from "../../lib/loadFailure";
import { zoneOption } from "../../lib/timeSettings";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { OrgUnavailable } from "../../org/OrgUnavailable";
import {
  type OrgPermissions,
  useCurrentOrg,
  useOrgLoadFailure,
  useOrgPermissions,
} from "../../org/useOrg";
import {
  type AlertingStatus,
  type AlertState,
  contactPointsQuery,
  silencesQuery,
  statusQuery,
} from "./api";
import { policiesQuery, routingAvailable } from "./policies";
import { alertingErrorText } from "./reasons";
import { labelPairs } from "./ruleModel";
import "./alerting.css";
import { type DateLocale, dateTimeFormat, fixedDateFormat } from "../../lib/regionalFormat";
import { usePhone } from "../../styles/breakpoints";

export interface AlertingContext {
  orgId: string;
  permissions: OrgPermissions;
  status: AlertingStatus | undefined;
  /** Why there is no status, for a page that cannot do without it; null while it loads. */
  statusFailure: LoadFailure | null;
  canWrite: boolean;
  canContacts: boolean;
}

/** The organization, the person's alerting rights and the status every page reads. */
export function useAlerting(): AlertingContext {
  const org = useCurrentOrg();
  const orgId = org?.id ?? "";
  const permissions = useOrgPermissions();
  const status = useQuery({
    ...statusQuery(orgId),
    enabled: org !== undefined && permissions.has("alerts:read"),
  });
  return {
    orgId,
    permissions,
    status: status.data,
    statusFailure: loadFailure(status),
    canWrite: permissions.has("alerts:write"),
    canContacts: permissions.has("alerts:contacts"),
  };
}

/** In place of a page: what could not be loaded, why, and "Try again". */
export function AlertingLoadFailed({
  title,
  error,
  onRetry,
}: {
  title: string;
  /** Null while it is asked again. */
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  return (
    <EmptyState icon="alert" title={title} action={{ label: t("common.retry"), onClick: onRetry }}>
      {error === null ? t("common.loading") : alertingErrorText(t, error)}
    </EmptyState>
  );
}

/**
 * In place of a page for someone without `alerts:read`: its reads are never sent. While the
 * organization did not answer nobody knows the rights: then it says that, with "Try again".
 */
export function AlertingForbidden() {
  const { t } = useI18n();
  const orgLoad = useOrgLoadFailure();
  if (orgLoad.failed) {
    return <OrgUnavailable onRetry={orgLoad.retry} />;
  }
  return (
    <EmptyState icon="lock" title={t("alerting.forbidden.title")}>
      {t("alerting.forbidden.text")}
    </EmptyState>
  );
}

const STATE_KEYS: Record<AlertState | "paused" | "silenced", MessageKey> = {
  firing: "alerting.state.firing",
  pending: "alerting.state.pending",
  error: "alerting.state.error",
  no_data: "alerting.state.no_data",
  ok: "alerting.state.ok",
  paused: "alerting.state.paused",
  silenced: "alerting.state.silenced",
};

export function stateKey(state: AlertState | "paused" | "silenced"): MessageKey {
  return STATE_KEYS[state];
}

/**
 * A state as text with a dot; the color is only a hint next to the word (firing in the danger
 * tint, pending and error in the warning tint, the others neutral).
 */
export function StateLabel({
  state,
  quiet = false,
}: {
  state: AlertState | "paused" | "silenced";
  /** Only the dot and the word, without the tinted pill. */
  quiet?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span className={quiet ? "alert-state alert-state--quiet" : "alert-state"} data-state={state}>
      <span className="alert-state__dot" aria-hidden="true" />
      {t(STATE_KEYS[state])}
    </span>
  );
}

/** Labels as small mono chips, `key=value`. */
export function LabelChips({ labels }: { labels: Readonly<Record<string, string>> }) {
  const pairs = labelPairs(labels);
  if (pairs.length === 0) {
    return null;
  }
  return (
    <span className="alert-labels">
      {pairs.map((pair) => (
        <Tag key={pair} mono translate="no">
          {pair}
        </Tag>
      ))}
    </span>
  );
}

/** Times as the board writes them: today as "13:41", other days with the date. */
export function useAlertTime(): (ms: number) => string {
  const { dateLocale, timeZone } = useI18n();
  const zone = zoneOption(timeZone);
  const time = dateTimeFormat(dateLocale, { timeStyle: "short", ...zone });
  const dateTime = dateTimeFormat(dateLocale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...zone,
  });
  const day = fixedDateFormat("en-CA", { dateStyle: "short", ...zone });
  return (ms: number) =>
    day.format(ms) === day.format(Date.now()) ? time.format(ms) : dateTime.format(ms);
}

/**
 * When something ends, as short as a narrow column needs it: the time on the same day ("18:00",
 * "6:00 PM"), the day alone on another ("25.11.", "11/25"), with the year in another year. Never
 * the date and the time together, so within a year the text keeps the width of a time whatever
 * the clock says; the full moment (useAlertTime) belongs next to it for screen readers and as a
 * title.
 */
export function shortEndText(
  ms: number,
  now: number,
  dateLocale: DateLocale,
  zone: { timeZone?: string } = {},
): string {
  const day = fixedDateFormat("en-CA", { dateStyle: "short", ...zone });
  if (day.format(ms) === day.format(now)) {
    return dateTimeFormat(dateLocale, { timeStyle: "short", ...zone }).format(ms);
  }
  // In another year the year too ("25.11.2027"), so the day is never read as this year's.
  const year = fixedDateFormat("en-CA", { year: "numeric", ...zone });
  const sameYear = year.format(ms) === year.format(now);
  return dateTimeFormat(dateLocale, {
    day: "2-digit",
    month: "2-digit",
    ...(sameYear ? {} : { year: "numeric" }),
    ...zone,
  }).format(ms);
}

/** shortEndText in the person's language and time zone. */
export function useShortEnd(): (ms: number) => string {
  const { dateLocale, timeZone } = useI18n();
  const zone = zoneOption(timeZone);
  return (ms: number) => shortEndText(ms, Date.now(), dateLocale, zone);
}

/** "vor 12 s", "vor 4 min", "vor 2 h". */
export function useAgo(): (ms: number) => string {
  const { language } = useI18n();
  const format = new Intl.RelativeTimeFormat(language, { numeric: "always", style: "narrow" });
  return (ms: number) => {
    const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (secs < 60) return format.format(-secs, "second");
    if (secs < 3600) return format.format(-Math.floor(secs / 60), "minute");
    if (secs < 86_400) return format.format(-Math.floor(secs / 3600), "hour");
    return format.format(-Math.floor(secs / 86_400), "day");
  };
}

type Tab = "rules" | "policies" | "contactPoints" | "silences" | "history";

/**
 * The tabs (board Redesign089, frame 10, D8): first what is used daily, then after a divider the
 * setup of the delivery.
 */
const TABS: readonly {
  id: Tab;
  to: string;
  label: MessageKey;
  /** The name on a phone, where the row scrolls sideways (frame 18). */
  short?: MessageKey;
  divider?: boolean;
}[] = [
  { id: "rules", to: "/alerting", label: "alerting.tab.rules" },
  {
    id: "silences",
    to: "/alerting/silences",
    label: "alerting.tab.silences",
    short: "alerting.tab.short.silences",
  },
  { id: "history", to: "/alerting/history", label: "alerting.tab.history" },
  {
    id: "contactPoints",
    to: "/alerting/contact-points",
    label: "alerting.tab.contactPoints",
    short: "alerting.tab.short.contactPoints",
    divider: true,
  },
  { id: "policies", to: "/alerting/policies", label: "alerting.tab.policies" },
];

/** The tab's name, the short one on a phone where it has one. */
function tabLabel(item: { label: MessageKey; short?: MessageKey }, phone: boolean): MessageKey {
  return phone && item.short !== undefined ? item.short : item.label;
}

const CRUMBS: Record<Tab, MessageKey> = {
  rules: "alerting.tab.rules",
  policies: "alerting.tab.policies",
  contactPoints: "alerting.tab.contactPoints",
  silences: "alerting.tab.silences",
  history: "alerting.tab.history",
};

/**
 * The frame of the four alerting pages (board frames 1, 8, 9, 10): heading with its lead, the
 * page's actions, the pages as links with their counts, and a note while alerting is off.
 */
export function AlertingLayout({
  tab,
  lead,
  actions,
  children,
}: {
  tab: Tab;
  lead: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  useDocumentTitle(CRUMBS[tab]);
  const { orgId, permissions, status } = useAlerting();
  const phone = usePhone();
  const readable = permissions.has("alerts:read");
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: readable && orgId !== "" });
  const silences = useQuery({
    ...silencesQuery(orgId, "active"),
    enabled: readable && orgId !== "",
  });
  // Policies exist only on a server that has them (0.7.2); an older one is never asked.
  const routing = routingAvailable(status);
  const policies = useQuery({
    ...policiesQuery(orgId),
    enabled: readable && orgId !== "" && routing,
  });
  const counts: Partial<Record<Tab, number>> = {
    ...(status === undefined || !readable ? {} : { rules: status.rules }),
    ...(policies.data === undefined ? {} : { policies: policies.data.length }),
    ...(points.data === undefined ? {} : { contactPoints: points.data.length }),
    ...(silences.data === undefined ? {} : { silences: silences.data.length }),
  };
  const crumbs: Crumb[] = [
    { label: t("alerting.title"), link: { to: "/alerting" } },
    { label: t(CRUMBS[tab]) },
  ];
  if (permissions.loaded && !readable) {
    return (
      <Page title={t("alerting.title")} width="full">
        <Breadcrumbs crumbs={crumbs} />
        <AlertingForbidden />
      </Page>
    );
  }
  return (
    <Page title={t("alerting.title")} lead={lead} width="full">
      <Breadcrumbs crumbs={crumbs} />
      {actions}
      <TabLinks
        label={t("alerting.tabs")}
        className="alert-tabs"
        items={TABS.filter((item) => item.id !== "policies" || routing).map((item) => ({
          key: item.id,
          label: t(tabLabel(item, phone)),
          to: item.to,
          count: counts[item.id],
          divider: item.divider === true,
        }))}
      />
      {status !== undefined && !status.enabled ? (
        <p className="alert-note" role="status">
          {t(status.serverEnabled ? "alerting.off.org" : "alerting.off.server")}
        </p>
      ) : null}
      {permissions.loaded ? (
        children
      ) : (
        // Not even what is known already: the sidebar keeps the rules for its count.
        <div aria-busy="true">
          <Skeleton lines={4} />
        </div>
      )}
    </Page>
  );
}

/**
 * A block of code (a request, a query): long lines scroll inside it, from the keyboard too, and
 * `label` names it there.
 */
export function CodeSample({ label, children }: { label: string; children: string }) {
  const { ref, stop } = useScrollStop({ text: true, name: { label } });
  return (
    <pre ref={ref} className="alert-code" translate="no" {...stop}>
      {children}
    </pre>
  );
}

/**
 * One choice of a few values that applies at once: the kit's segmented control in a cell of its
 * own, so it becomes a full-width list where its row does not fit instead of wrapping (UIP-13).
 */
export function Segmented({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string; mono?: boolean }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="alert-seg-cell">
      <SegmentedControl
        label={label}
        value={value}
        disabled={disabled}
        options={options.map((option) => ({
          value: option.value,
          label:
            option.mono === true ? (
              <span className="alert-seg__mono">{option.label}</span>
            ) : (
              option.label
            ),
        }))}
        onChange={onChange}
      />
    </div>
  );
}
