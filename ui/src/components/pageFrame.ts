import { createContext, type ReactNode } from "react";

/** What the frame around a page does for its header (`PageHeader`). */
export interface PageFrame {
  /**
   * Draws the page's actions where the frame keeps them (a bar at the lower edge on a phone):
   * the content's own, the main action, then "...".
   */
  placeActions: (actions: ReactNode) => ReactNode;
}

/**
 * Set by a frame whose top bar already names the page and that has a place of its own for its
 * actions: the settings on a phone (board SettingsRedesign2, frame 13). Without it a header draws
 * its title and its actions itself.
 */
export const PageFrameContext = createContext<PageFrame | null>(null);
