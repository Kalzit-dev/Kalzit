import type { StartBlockState } from "../../../components/StartBlock";
import type { Translate } from "../../../i18n/i18n";
import { type LoadFailure, loadFailure } from "../../../lib/loadFailure";
import { apiErrorText } from "../../../shell/shellErrors";

/** What a block of the Start page gets to draw itself; its place is the grid's business. */
export interface BlockProps {
  orgId: string;
  /** The block's name in the page's language. */
  title: string;
  /** As the view holds them: what is left out has its default (docs/api/start.md, "Blocks"). */
  settings: Record<string, unknown>;
  /** The parts of the block the person may use, from the server. */
  parts: readonly string[];
}

/** The parts to show: the ones the view names, in its order, as far as the person may use them. */
export function chosenParts(chosen: unknown, parts: readonly string[]): string[] {
  return Array.isArray(chosen) ? chosen.filter((part) => parts.includes(part)) : [...parts];
}

/** What a list in a block shows in place of its rows, or undefined once it has some. */
export function listState(
  t: Translate,
  read: Parameters<typeof loadFailure>[0] & { data: { items: readonly unknown[] } | undefined },
  empty: StartBlockState,
): StartBlockState | undefined {
  const failure: LoadFailure | null = loadFailure(read);
  if (failure !== null) {
    const retrying = failure.error === null;
    return {
      kind: "error",
      text: retrying ? t("common.loading") : apiErrorText(t, failure.error),
      onRetry: failure.retry,
      retrying,
    };
  }
  if (read.data === undefined) {
    return { kind: "loading" };
  }
  return read.data.items.length === 0 ? empty : undefined;
}
