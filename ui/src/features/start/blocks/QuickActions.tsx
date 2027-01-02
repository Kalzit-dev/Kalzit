import { Link, type LinkProps, useNavigate } from "@tanstack/react-router";
import type { QuickAction } from "../../../api/generated/shapes";
import { buttonClass } from "../../../components/Button";
import { Icon, type IconName } from "../../../components/Icon";
import { StartBlock } from "../../../components/StartBlock";
import { Toolbar, ToolbarGroup, ToolbarItem } from "../../../components/Toolbar";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { type BlockProps, chosenParts } from "./block";
import "../start.css";

interface Action {
  icon: IconName;
  /** The word on the button. */
  label: MessageKey;
  /** What it does, for screen readers and in the menu. */
  name: MessageKey;
  link: LinkProps;
}

const ACTIONS: Record<QuickAction, Action> = {
  dashboard: {
    icon: "dashboards",
    label: "start.action.dashboard",
    name: "start.action.dashboard.name",
    link: { to: "/dashboards", search: { create: "dashboard" } },
  },
  explore: {
    icon: "explore",
    label: "start.action.explore",
    name: "start.action.explore.name",
    link: { to: "/explore", search: {} },
  },
  datasource: {
    icon: "dataSources",
    label: "start.action.datasource",
    name: "start.action.datasource.name",
    link: { to: "/data-sources/new", search: {} },
  },
  // An analysis begins as a query in Explore and is saved there.
  analysis: {
    icon: "save",
    label: "start.action.analysis",
    name: "start.action.analysis.name",
    link: { to: "/explore", search: {} },
  },
  alertRule: {
    icon: "bell",
    label: "start.action.alertRule",
    name: "start.action.alertRule.name",
    link: { to: "/alerting/rules/new", search: {} },
  },
  report: {
    icon: "file",
    label: "start.action.report",
    name: "start.action.report.name",
    link: { to: "/reports/new", search: {} },
  },
};

const isAction = (part: string): part is QuickAction => Object.hasOwn(ACTIONS, part);

/**
 * Buttons that begin something, in the order the person gave them and only what they may do. The
 * last ones fold into "More" where the block is too narrow for all.
 */
export function QuickActions({ title, settings, parts }: BlockProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const actions = chosenParts(settings.actions, parts).filter(isAction);
  return (
    <StartBlock title={title}>
      <div className="start-actions">
        <Toolbar moreLabel={t("start.action.more")}>
          <ToolbarGroup>
            {actions.map((id, index) => {
              const { icon, label, name, link } = ACTIONS[id];
              return (
                <ToolbarItem
                  key={id}
                  fold={actions.length - index}
                  menuEntry={{
                    key: id,
                    label: t(name),
                    icon,
                    onSelect: () => void navigate(link),
                  }}
                >
                  <Link {...link} className={buttonClass()} aria-label={t(name)}>
                    <Icon name={icon} />
                    {t(label)}
                  </Link>
                </ToolbarItem>
              );
            })}
          </ToolbarGroup>
        </Toolbar>
      </div>
    </StartBlock>
  );
}
