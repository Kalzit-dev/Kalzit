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
   * forms and details until they fill the width as well; or running text at the left edge with
   * room for columns beside it (`reading`).
   */
  width?: PageWidth;
  /** Stays at the lower edge while the text scrolls: where a person writes. */
  footer?: ReactNode;
  /**
   * A column before the text, as high as the window (the chats there are). It may come and go, the
   * text stays, and it takes no room while nothing in it shows.
   */
  start?: ReactNode;
  /**
   * The same at the end edge, after the text: a `Drawer` that can be pinned stays in it always.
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
 * `width="reading"` is running text over the whole width (boards Ask091, K1, and FullWidth, frame
 * 9): the text and the `footer` start at the left edge and keep the length of a line
 * (`--size-reading`), a block of the text may be wider. At least as high as the window, with the
 * footer at its lower edge, above a phone's keyboard, and a column `start` before and `aside`
 * after it. `footer`, `start` and `aside` belong to it alone.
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
  start,
  aside,
  children,
}: PageProps) {
  // Set from a ref callback, so actions move into the header before the first paint.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const reading = width === "reading";
  const text = <ActionsSlotContext value={slot}>{children}</ActionsSlotContext>;
  return (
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
      {reading ? (
        // Always the same three places, so nothing in the text starts anew with a column.
        <div className="page-frame">
          {given(start) ? <div className="page-frame__start">{start}</div> : null}
          <div key="text" className="page-frame__text">
            {text}
            {footer === undefined ? null : <PageFooter>{footer}</PageFooter>}
          </div>
          {given(aside) ? <div className="page-frame__aside">{aside}</div> : null}
        </div>
      ) : (
        text
      )}
    </div>
  );
}

const given = (part: ReactNode) => part !== undefined && part !== null;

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
