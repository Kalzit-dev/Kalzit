import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FitList, type LinkLook } from "../../../components/FitList";
import { Icon } from "../../../components/Icon";
import { Row } from "../../../components/List";
import { StartBlock } from "../../../components/StartBlock";
import { useI18n } from "../../../i18n/i18n";
import { useTeamContext } from "../../../org/teamContext";
import { recentsQuery } from "../../../shell/homeApi";
import { relativeTime } from "../../../shell/startData";
import { type BlockProps, useListState } from "./block";

const toRecent: LinkLook = (look) => (
  <Link to="/dashboards" search={{ view: "recent" }} {...look} />
);

/**
 * The dashboards the person opened last, each with how long ago. Analyses and queries from
 * Explore join them with step 8b (docs/quality/scope-09.md).
 */
export function Recents({ orgId, title }: BlockProps) {
  const { t, language } = useI18n();
  const teams = useTeamContext();
  const recents = useQuery({ ...recentsQuery(orgId, teams.scope), enabled: teams.settled });
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  const now = Date.now();
  const state = useListState(recents, { kind: "empty", text: t("start.recents.empty") });
  return (
    <StartBlock title={title} state={state}>
      <FitList link={toRecent}>
        {(recents.data?.items ?? []).map((item) => (
          <Row
            key={item.id}
            leading={<Icon name="dashboards" />}
            title={
              <Link to="/dashboards/$dashboardId" params={{ dashboardId: item.id }}>
                {item.title}
              </Link>
            }
            detail={relativeTime(format, item.at, now, t("shell.start.justNow"))}
          />
        ))}
      </FitList>
    </StartBlock>
  );
}
