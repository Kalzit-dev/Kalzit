import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";
import { useKeyboardInset } from "../lib/useKeyboardInset";

/** Where a page's header actions go, set by Page for the content inside it. */
const ActionsSlotContext = createContext<HTMLElement | null>(null);

/**
 * Page body inside the app shell: one h1 with an optional lead line on the left, the page's
 * actions on the right (PageActions, from anywhere inside), then the content. Header and content
 * share one column that stops at the content width (`--content-max-width`), so on a wide screen
 * the actions stay next to the list or form they belong to; `width="full"` is for what uses the
 * whole window: canvases (Explore) and galleries of cards (the dashboards page with cards).
 * `width="reading"` is one column of running text in the middle (board Ask091, K1): at least as
 * high as the window, with a `footer` that stays at its lower edge, above a phone's keyboard, and
 * an `aside` beside it. `footer` and `aside` belong to it alone.
 */
export function Page({
  title,
  lead,
  width = "content",
  footer,
  aside,
  children,
}: {
  /** The page's one h1. */
  title: string;
  /** A sentence under it: what the page is for. */
  lead?: string;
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
      {/* data-layout: the layout rules of the e2e checks (e2e/support/layout-rules.ts). */}
      <div className="page__top" data-layout="header">
        <div className="page__header" data-layout-part="title">
          <h1>{title}</h1>
          {lead === undefined ? null : <p className="page__lead">{lead}</p>}
        </div>
        <div ref={setSlot} className="page__actions" data-layout="row" data-layout-part="actions" />
      </div>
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
