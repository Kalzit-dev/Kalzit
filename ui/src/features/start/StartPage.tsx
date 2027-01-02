import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import type { StartBlock as Block, StartPage as Start } from "../../api/generated/shapes";
import { BlockGrid } from "../../components/BlockGrid";
import { Breadcrumbs } from "../../components/Breadcrumbs";
import { EmptyState } from "../../components/EmptyState";
import { Page } from "../../components/Page";
import { Skeleton } from "../../components/Skeleton";
import { StartBlock } from "../../components/StartBlock";
import { useI18n } from "../../i18n/i18n";
import { compact } from "../../lib/grid/gridEngine";
import { pageFailure } from "../../lib/loadFailure";
import { dateTimeFormat } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { useCurrentOrg } from "../../org/useOrg";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { startQuery } from "./api";
import { type BlockKind, kindOf } from "./blocks/registry";

const appRoute = getRouteApi("/_app");

/**
 * The Start page of board Start089: a greeting, and blocks on the grid of the dashboards over the
 * whole width. Behind the switch `start_blocks` until it replaces `pages/HomePage.tsx`; so far it
 * only shows the person's first view, or the default they follow.
 */
export function StartPage() {
  const { t, dateLocale, timeZone } = useI18n();
  useDocumentTitle("home.title");
  const { me } = appRoute.useRouteContext();
  const org = useCurrentOrg();
  const start = useQuery({ ...startQuery(org?.id ?? ""), enabled: org !== undefined });
  const date = dateTimeFormat(dateLocale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...zoneOption(timeZone),
  }).format(Date.now());
  return (
    <Page
      width="full"
      title={t(isNew(start.data) ? "start.welcome" : "start.hello", { name: me.name })}
      lead={org === undefined ? date : t("start.lead", { date, org: org.name })}
    >
      <Breadcrumbs crumbs={[{ label: t("home.title") }]} />
      {org === undefined ? (
        <EmptyState icon="home" title={t("shell.start.noOrg.title")}>
          {t("shell.start.noOrg.text")}
        </EmptyState>
      ) : (
        <Content key={org.id} orgId={org.id} orgName={org.name} />
      )}
    </Page>
  );
}

/** Nothing of the organization is open to the person: only blocks that need no right are. */
const nothingShared = (start: Start) =>
  start.blockTypes.every(({ type }) => type === "note" || type === "learn");

/** Someone who starts out here: with the first steps ahead of them, or with nothing shared yet. */
const isNew = (start: Start | undefined) =>
  start !== undefined &&
  start.origin !== "own" &&
  (nothingShared(start) ||
    start.views.some((view) => view.doc.blocks.some((block) => block.type === "firstSteps")));

function Content({ orgId, orgName }: { orgId: string; orgName: string }) {
  const { t } = useI18n();
  const start = useQuery(startQuery(orgId));
  const failure = pageFailure(start);
  if (failure !== null) {
    return <LoadFailedNotice text={t("start.loadFailed")} failure={failure} />;
  }
  if (start.data === undefined) {
    return <Skeleton lines={6} />;
  }
  return <View orgId={orgId} orgName={orgName} start={start.data} />;
}

/** A block of the view that this version draws. */
interface Shown {
  id: string;
  grid: Block["grid"];
  kind: BlockKind;
  /** Undefined while its right or what it refers to is gone. */
  settings: Record<string, unknown> | undefined;
  parts: readonly string[];
}

/** The blocks to draw; where others are left out, these move up (`compact`), so no gap is left. */
function shownBlocks(start: Start): Shown[] {
  const blocks = start.views[0]?.doc.blocks ?? [];
  return compact(
    blocks.flatMap(({ id, type, grid, available, settings = {} }): Shown[] => {
      const kind = kindOf(type);
      const parts = start.blockTypes.find((one) => one.type === type)?.parts ?? [];
      if (kind === undefined || (available && !kind.draws(settings, parts))) {
        return [];
      }
      return [{ id, grid, kind, settings: available ? settings : undefined, parts }];
    }),
  );
}

function View({ orgId, orgName, start }: { orgId: string; orgName: string; start: Start }) {
  const { t } = useI18n();
  const view = start.views[0];
  if (view?.readable === false) {
    return (
      <EmptyState icon="home" title={t("start.unreadable.title")}>
        {t("start.unreadable.text")}
      </EmptyState>
    );
  }
  const blocks = shownBlocks(start);
  if (blocks.length === 0) {
    if (start.origin !== "own" && nothingShared(start)) {
      return (
        <EmptyState icon="home" title={t("start.nothingShared.title")}>
          {t("start.nothingShared.text", { org: orgName })}
        </EmptyState>
      );
    }
    return view === undefined || view.doc.blocks.length === 0 ? (
      <EmptyState icon="home" title={t("start.empty.title")}>
        {t("start.empty.text")}
      </EmptyState>
    ) : (
      <EmptyState icon="home" title={t("start.notYet.title")}>
        {t("start.notYet.text")}
      </EmptyState>
    );
  }
  return (
    <BlockGrid items={blocks} narrowOrder={view?.doc.narrowOrder}>
      {({ kind: { name, Block: Drawn }, settings, parts }) =>
        settings === undefined ? (
          <StartBlock title={t(name)} state={{ kind: "missing" }} />
        ) : (
          <Drawn orgId={orgId} title={t(name)} settings={settings} parts={parts} />
        )
      }
    </BlockGrid>
  );
}
