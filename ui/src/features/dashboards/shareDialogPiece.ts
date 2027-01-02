import { pieceSource } from "../../components/LazyPiece";
import type { ShareDialogProps } from "../sharing/ShareDialog";

/**
 * The share dialog's code, apart from the dashboard page: the page draws it, and the toolbar
 * starts loading it when someone reaches for its button.
 */
export const SHARE_DIALOG = pieceSource<ShareDialogProps>(() =>
  import("../sharing/ShareDialog").then((module) => ({ default: module.ShareDialog })),
);
