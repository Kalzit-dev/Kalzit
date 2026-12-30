import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";
import type { MenuEntry } from "./Menu";
import { PageHeader } from "./PageHeader";

/** Where a page's header actions go, set by Page for the content inside it. */
const ActionsSlotContext = createContext<HTMLElement | null>(null);

/**
 * Page body inside the app shell: its `PageHeader` (one h1 with an optional lead line on the left,
 * the page's actions on the right, also from anywhere inside with PageActions), then the content.
 * Header and content
 * share one column that stops at the content width (`--content-max-width`), so on a wide screen
 * the actions stay next to the list or form they belong to; `width="full"` is for what uses the
 * whole window: canvases (Explore) and galleries of cards (the dashboards page with cards).
 */
export function Page({
  title,
  lead,
  help,
  action,
  menu,
  back,
  width = "content",
  children,
}: {
  title: string;
  lead?: string;
  /** A `HandbookLink` at the end of the lead, as quiet text. */
  help?: ReactNode;
  /** The page's one main action, where the page itself decides it (else `PageActions`). */
  action?: ReactNode;
  /** The page's other actions, behind "...". */
  menu?: readonly MenuEntry[] | undefined;
  /** A `BackLink` to the page above, over the title. */
  back?: ReactNode;
  width?: "content" | "full";
  children: ReactNode;
}) {
  // Set from a ref callback, so actions move into the header before the first paint.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className={width === "full" ? "page page--full" : "page"}>
      <PageHeader
        title={title}
        lead={lead}
        help={help}
        action={action}
        menu={menu}
        back={back}
        actionsRef={setSlot}
      />
      <ActionsSlotContext value={slot}>{children}</ActionsSlotContext>
    </div>
  );
}

/**
 * Buttons and links for the page as a whole (Add, Trash), shown on the right of its heading as
 * on the blueprint; rendered where the list that decides them is.
 */
export function PageActions({ children }: { children: ReactNode }) {
  const slot = use(ActionsSlotContext);
  return slot === null ? null : createPortal(children, slot);
}
