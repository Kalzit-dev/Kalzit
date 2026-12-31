import { createContext, Fragment, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { Button, buttonClass } from "../../components/Button";
import { Icon, type IconName } from "../../components/Icon";
import type { MenuEntry } from "../../components/Menu";
import { ToolbarMenu } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { usePhone } from "../../styles/breakpoints";

/**
 * The place in a settings section's header where the section puts its main action: `null` until
 * the header is in the page, `undefined` outside a section page.
 */
export const SectionActionsSlot = createContext<HTMLElement | null | undefined>(undefined);

export interface FrequentAction {
  key: string;
  label: string;
  icon?: IconName | undefined;
  onSelect: () => void;
  /**
   * For an action that leads to a page: its link with the button's class and content, so it opens
   * in a new tab. `onSelect` then serves the phone's menu.
   */
  link?: ((className: string, content: ReactNode) => ReactNode) | undefined;
}

/**
 * Shows a section's main action on the right of its header ("Anbieter hinzufügen" on
 * Verwaltung > Anmeldung) and what else it can do behind "..." before it, as the header of every
 * page (`PageHeader`). Outside a section page they stay where they are rendered.
 */
export function SectionActions({
  frequent = [],
  menu = [],
  children,
}: {
  /** The one or two other actions used most: buttons of their own, in the menu on a phone. */
  frequent?: readonly FrequentAction[] | undefined;
  menu?: readonly MenuEntry[] | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const slot = useContext(SectionActionsSlot);
  const entries = phone ? [...frequent, ...menu] : menu;
  const actions = (
    <>
      {entries.length === 0 ? null : (
        <ToolbarMenu label={t("common.pageHeader.more")} icon="more" framed entries={entries} />
      )}
      {phone
        ? null
        : frequent.map((action) =>
            action.link === undefined ? (
              <Button key={action.key} icon={action.icon} onClick={action.onSelect}>
                {action.label}
              </Button>
            ) : (
              <Fragment key={action.key}>
                {action.link(
                  buttonClass(),
                  <>
                    {action.icon === undefined ? null : <Icon name={action.icon} />}
                    {action.label}
                  </>,
                )}
              </Fragment>
            ),
          )}
      {children}
    </>
  );
  if (slot === undefined) {
    return actions;
  }
  return slot === null ? null : createPortal(actions, slot);
}
