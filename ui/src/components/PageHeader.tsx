import type { ReactNode, Ref } from "react";
import { useI18n } from "../i18n/i18n";
import type { MenuEntry } from "./Menu";
import { ToolbarMenu } from "./ToolbarMenu";
import "./pageHeader.css";

export interface PageHeaderProps {
  /** The page's h1. */
  title: ReactNode;
  /** The id of the h1, for a section that is named by it. */
  titleId?: string | undefined;
  /** At most one sentence; the rest belongs into a `Hint` at its setting or into the handbook. */
  lead?: ReactNode;
  /**
   * The way into the handbook: a `HandbookLink` (help/handbook) without a class. It stands at the
   * end of the lead as quiet text, never as a button.
   */
  help?: ReactNode;
  /** A `BackLink` to the page above this one, on a line of its own over the title. */
  back?: ReactNode;
  /** What one mostly comes for: one primary `Button` or `LinkButton`. */
  action?: ReactNode;
  /** Everything else the page can do, behind "..." before the main action. */
  menu?: readonly MenuEntry[] | undefined;
  /** Where `PageActions` puts the actions of the content below; `Page` sets it. */
  actionsRef?: Ref<HTMLDivElement> | undefined;
}

/**
 * The head of every page, one look for all of them (board SettingsRedesign2, frame 9, D8): the
 * title, one sentence with a quiet handbook link at its end, and on the right one main action
 * with the rest in a menu. `Page` draws it for its own title; a frame with a landmark of its own
 * (the sections of the administration) uses it directly.
 */
export function PageHeader({
  title,
  titleId,
  lead,
  help,
  back,
  action,
  menu,
  actionsRef,
}: PageHeaderProps) {
  const { t } = useI18n();
  const hasLead = lead !== undefined && lead !== null;
  const hasHelp = help !== undefined && help !== null;
  const hasMenu = menu !== undefined && menu.length > 0;
  const hasOwn = hasMenu || (action !== undefined && action !== null);
  const header = (
    // data-layout: the layout rules of the e2e checks (e2e/support/layout-rules.ts).
    <div className="page__top" data-layout="header">
      <div className="page__header" data-layout-part="title">
        <h1 id={titleId}>{title}</h1>
        {hasLead || hasHelp ? (
          <p className="page__lead">
            {lead}
            {hasLead && hasHelp ? " " : null}
            {hasHelp ? <span className="page-header__help">{help}</span> : null}
          </p>
        ) : null}
      </div>
      {hasOwn || actionsRef !== undefined ? (
        <div className="page__actions" data-layout="row" data-layout-part="actions">
          {hasMenu ? (
            <ToolbarMenu label={t("common.pageHeader.more")} icon="more" framed entries={menu} />
          ) : null}
          {/* One element for the content's actions as long as the page stands: they are drawn into
              it, and a menu or an action that comes later must not take it away. */}
          {actionsRef === undefined ? null : (
            <div ref={actionsRef} className="page-header__slot" data-layout="row" />
          )}
          {action}
        </div>
      ) : null}
    </div>
  );
  if (back === undefined || back === null) {
    return header;
  }
  return (
    <div className="page-header__with-back">
      <div>{back}</div>
      {header}
    </div>
  );
}
