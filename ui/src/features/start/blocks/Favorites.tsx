import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FitList, type LinkLook } from "../../../components/FitList";
import { Icon } from "../../../components/Icon";
import { Row } from "../../../components/List";
import { StartBlock } from "../../../components/StartBlock";
import { useI18n } from "../../../i18n/i18n";
import { useTeamContext } from "../../../org/teamContext";
import { starsQuery } from "../../../shell/homeApi";
import { type BlockProps, listState } from "./block";

/**
 * The dashboards the person marked with the star, each with the folder it is in. Analyses join
 * them, and the cards, with the steps of their own (docs/quality/scope-09.md, 5 and 8b).
 */
export function Favorites({ orgId, title, settings }: BlockProps) {
  const { t, language } = useI18n();
  const teams = useTeamContext();
  const stars = useQuery({ ...starsQuery(orgId, teams.scope), enabled: teams.settled });
  const all = t("shell.start.allDashboards");
  // "All dashboards" goes to all of them, "3 more" to the rest of the favorites.
  const link: LinkLook = (look) =>
    look.children === all ? (
      <Link to="/dashboards" search={{}} {...look} />
    ) : (
      <Link to="/dashboards" search={{ view: "starred" }} {...look} />
    );
  const byTitle = new Intl.Collator(language, { sensitivity: "base", numeric: true });
  const items = [...(stars.data?.items ?? [])].sort((a, b) =>
    settings.order === "title" ? byTitle.compare(a.title, b.title) : b.at - a.at,
  );
  return (
    <StartBlock
      title={title}
      state={listState(t, stars, {
        kind: "empty",
        text: t("start.favorites.empty"),
        link: { label: all, draw: link },
      })}
    >
      <FitList link={link} linkLabel={all}>
        {items.map((item) => (
          <Row
            key={item.id}
            leading={<Icon name="dashboards" />}
            title={
              <Link to="/dashboards/$dashboardId" params={{ dashboardId: item.id }}>
                {item.title}
              </Link>
            }
            detail={item.path.at(-1)}
          />
        ))}
      </FitList>
    </StartBlock>
  );
}
