import { isApiError } from "../../../api/client";
import type { StartBlockState } from "../../../components/StartBlock";
import { useI18n } from "../../../i18n/i18n";
import { type LoadFailure, loadFailure } from "../../../lib/loadFailure";
import { apiErrorText } from "../../../shell/shellErrors";
import { changeTime } from "../../../shell/startData";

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

/**
 * What a list in a block shows in place of its rows, or undefined once it has some. Rows that could
 * not be read again for want of a connection stay, with the time they are from.
 */
export function useListState(
  read: Parameters<typeof loadFailure>[0] & {
    data: { items: readonly unknown[] } | undefined;
    dataUpdatedAt: number;
    fetchStatus: "fetching" | "paused" | "idle";
  },
  empty: StartBlockState,
): StartBlockState | undefined {
  const { t, dateLocale, timeZone } = useI18n();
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
  if (read.data.items.length === 0) {
    return empty;
  }
  const cutOff =
    read.fetchStatus === "paused" || (read.isError && isApiError(read.error, "network"));
  return cutOff
    ? { kind: "offline", time: changeTime(read.dataUpdatedAt, Date.now(), dateLocale, timeZone) }
    : undefined;
}
