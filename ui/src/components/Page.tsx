import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";
import { useKeyboardInset } from "../lib/useKeyboardInset";
import type { MenuEntry } from "./Menu";
import { PageHeader } from "./PageHeader";

/** Where a page's header actions go, set by Page for the content inside it. */
const ActionsSlotContext = createContext<HTMLElement | null>(null);

/** How wide a page is (`Page width`). */
export type PageWidth = "content" | "full" | "reading";

interface PageBase {
  /** The page's one h1. */
  title: string;
  /** The page's one main action, where the page itself decides it (else `PageActions`). */
  action?: ReactNode;
  /** The page's other actions, behind "...". */
  menu?: readonly MenuEntry[] | undefined;
  /** A `BackLink` to the page above, over the title. */
  back?: ReactNode;
  /**
   * The whole width (`full`) for lists, tiles and canvases, so header, toolbar and content share
   * one left and one right edge (board FullWidth); the column of content (default) for settings,
   * forms and details until they fill the width as well; or one column of running text in the
   * middle (`reading`).
   */
  width?: PageWidth;
  /** Stays at the lower edge while the text scrolls: where a person writes. */
  footer?: ReactNode;
  /**
   * A column at the end edge, as high as the window. It may come and go, the text stays, and it
   * takes no room while nothing in it shows: a `Drawer` that can be pinned stays in it always.
   */
  aside?: ReactNode;
  children: ReactNode;
}

interface PageHeading {
  /** The title is only read out: the top bar shows it already. */
  titleHidden?: false;
  /** A sentence under the title: what the page is for. */
  lead?: string;
  /** A `HandbookLink` at the end of the lead, as quiet text. */
  help?: ReactNode;
}

/**
 * The page's name stands elsewhere on the screen already (the trail in the top bar): its h1 is
 * for screen readers only and takes no room. Without a visible heading there is no lead line.
 */
type PageProps = PageBase & (PageHeading | { titleHidden: true; lead?: never; help?: never });

/**
 * Page body inside the app shell: its `PageHeader` (one h1 with an optional lead line on the left,
 * the page's actions on the right, also from anywhere inside with PageActions), then the content.
 * Header and content share one left and one right edge. `width="full"` is the whole width beside
 * the sidebar: lists, tiles and canvases. Without it the column stops at the content width
 * (`--content-max-width`), which settings, forms and details keep until their own parts fill the
 * width.
 * `width="reading"` is one column of running text in the middle (board Ask091, K1): at least as
 * high as the window, with a `footer` that stays at its lower edge, above a phone's keyboard, and
 * an `aside` beside it. `footer` and `aside` belong to it alone.
 * `titleHidden` keeps the h1 for screen readers only; actions then stand alone in the row, and
 * without any there is no row.
 */
export function Page({
  title,
  titleHidden = false,
  lead,
  help,
  action,
  menu,
  back,
  width = "content",
  footer,
  aside,
  children,
}: PageProps) {
  // Set from a ref callback, so actions move into the header before the first paint.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const reading = width === "reading";
  const page = (
    <div className={width === "content" ? "page" : `page page--${width}`}>
      <PageHeader
        title={title}
        titleHidden={titleHidden}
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
