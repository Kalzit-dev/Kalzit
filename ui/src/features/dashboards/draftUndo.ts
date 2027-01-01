import { dismissToast, showToast } from "../../lib/toasts";
import type { DashboardModel } from "./model";

type Change = (current: DashboardModel) => DashboardModel;

/**
 * Undo for changes to a dashboard's draft. The toast outlives the view it was shown from: a save
 * draws the new version in a view of its own, and Undo belongs to the draft there is then. So the
 * toast asks this link, and the view on the page connects itself to it.
 */
export interface DraftUndo {
  /** The view that takes changes from now on; answers how to disconnect it. */
  connect: (take: (change: Change) => void) => () => void;
  /** Shows a toast whose Undo applies `back` to the draft. */
  offer: (message: string, back: Change) => void;
  /** The dashboard is left: there is nothing to undo into any more, so the toast goes. */
  withdraw: () => void;
}

export function createDraftUndo(): DraftUndo {
  let taker: ((change: Change) => void) | null = null;
  let toast: number | null = null;
  return {
    connect: (take) => {
      taker = take;
      return () => {
        if (taker === take) {
          taker = null;
        }
      };
    },
    offer: (message, back) => {
      toast = showToast({ message, undo: () => taker?.(back) });
    },
    withdraw: () => {
      if (toast !== null) {
        dismissToast(toast);
        toast = null;
      }
    },
  };
}
