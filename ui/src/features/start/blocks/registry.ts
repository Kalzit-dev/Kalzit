import type { ComponentType } from "react";
import type { StartBlockKind } from "../../../api/generated/shapes";
import type { MessageKey } from "../../../i18n/i18n";
import { type BlockProps, chosenParts } from "./block";
import { Favorites } from "./Favorites";
import { QuickActions } from "./QuickActions";
import { Recents } from "./Recents";

/** A kind of block this version can draw. */
export interface BlockKind {
  /** Its name, which is its title. */
  name: MessageKey;
  Block: ComponentType<BlockProps>;
  /** Whether it has anything to draw with these settings and rights. */
  draws: (settings: Record<string, unknown>, parts: readonly string[]) => boolean;
}

/** So far only dashboards; a list of analyses or queries alone has nothing to show yet. */
const hasDashboards: BlockKind["draws"] = (settings, parts) =>
  chosenParts(settings.kinds, parts).includes("dashboards");

/**
 * The kinds of blocks the page draws. The others of the server (docs/api/start.md, "Blocks") come
 * with their steps of the plan (docs/quality/scope-09.md); until then the page leaves them out.
 */
const KINDS: Partial<Record<StartBlockKind, BlockKind>> = {
  favorites: { name: "start.block.favorites", Block: Favorites, draws: hasDashboards },
  recents: { name: "start.block.recents", Block: Recents, draws: hasDashboards },
  quickActions: {
    name: "start.block.quickActions",
    Block: QuickActions,
    draws: (settings, parts) => chosenParts(settings.actions, parts).length > 0,
  },
};

/** The kind of a block in a view; undefined for one this version does not draw. */
export function kindOf(type: string): BlockKind | undefined {
  return Object.hasOwn(KINDS, type) ? KINDS[type as StartBlockKind] : undefined;
}
