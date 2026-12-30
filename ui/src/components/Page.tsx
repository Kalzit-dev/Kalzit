import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";
import { useKeyboardInset } from "../lib/useKeyboardInset";
import type { MenuEntry } from "./Menu";
import { PageHeader } from "./PageHeader";

/** Where a page's header actions go, set by Page for the content inside it. */
const ActionsSlotContext = createContext<HTMLElement | null>(null);

/**
 * Page body inside the app shell: its `PageHeader` (one h1 with an optional lead line on the left,
 * the page's actions on the right, also from anywhere inside with PageActions), then the content.
 * Header and content share one column that stops at the content width (`--content-max-width`), so
 * on a wide screen the actions stay next to the list or form they belong to; `width="full"` is for
 * what uses the whole window: canvases (Explore) and galleries of cards (the dashboards page with
 * cards).
 * `width="reading"` is one column of running text in the middle (board Ask091, K1): at least as
 * high as the window, with a `footer` that stays at its lower edge, above a phone's keyboard, and
 * an `aside` beside it. `footer` and `aside` belong to it alone.
 */
export function Page({
  title,
  lead,
  help,
  action,
  menu,
  back,
  width = "content",
  footer,
  aside,
  children,
}: {
  /** The page's one h1. */
  title: string;
  /** A sentence under it: what the page is for. */
  lead?: string;
  /** A `HandbookLink` at the end of the lead, as quiet text. */
  help?: ReactNode;
  /** The page's one main action, where the page itself decides it (else `PageActions`). */
  action?: ReactNode;
  /** The page's other actions, behind "...". */
  menu?: readonly MenuEntry[] | undefined;
  /** A `BackLink` to the page above, over the title. */
  back?: ReactNode;
  /** How wide the page is; see above. */
  width?: "content" | "full" | "reading";
  /** Stays at the lower edge while the text scrolls: where a person writes. */
  footer?: ReactNode;
  /**
   * A column at the end edge, as high as the window. It may come and go, the text stays, and it
   * takes no room while nothing in it shows: a `Drawer` that can be pinned stays in it always.
   */
  aside?: ReactNode;
  children: ReactNode;
}) {
  // Set from a ref callback, so actions move into the header before the first paint.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const reading = width === "reading";
  const page = (
    <div className={width === "content" ? "page" : `page page--${width}`}>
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
      {reading && footer !== undefined ? <PageFooter>{footer}</PageFooter> : null}
    </div>
  );
  // Always the same frame around a reading page, so nothing in it starts anew with the aside.
  return reading ? (
    <div className="page-frame">
      {page}
      {aside === undefined || aside === null ? null : (
        <div className="page-frame__aside">{aside}</div>
      )}
    </div>
  ) : (
    page
  );
}

function PageFooter({ children }: { children: ReactNode }) {
  const ref = useKeyboardInset<HTMLDivElement>();
  return (
    <div ref={ref} className="page__footer">
      {children}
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
