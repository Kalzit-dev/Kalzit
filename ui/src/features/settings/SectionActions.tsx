import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import type { MenuEntry } from "../../components/Menu";
import { ToolbarMenu } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";

/**
 * The place in a settings section's header where the section puts its main action: `null` until
 * the header is in the page, `undefined` outside a section page.
 */
export const SectionActionsSlot = createContext<HTMLElement | null | undefined>(undefined);

/**
 * Shows a section's main action on the right of its header ("Anbieter hinzufügen" on
 * Verwaltung > Anmeldung) and what else it can do behind "..." before it, as the header of every
 * page (`PageHeader`). Outside a section page they stay where they are rendered.
 */
export function SectionActions({
  menu,
  children,
}: {
  menu?: readonly MenuEntry[] | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const slot = useContext(SectionActionsSlot);
  const actions = (
    <>
      {menu === undefined || menu.length === 0 ? null : (
        <ToolbarMenu label={t("common.pageHeader.more")} icon="more" framed entries={menu} />
      )}
      {children}
    </>
  );
  if (slot === undefined) {
    return actions;
  }
  return slot === null ? null : createPortal(actions, slot);
}
