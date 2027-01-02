import { asSteps, type Step } from "../../analysis/steps";
import { isRecord } from "../../api/client";
import { type DraftOwner, readKept, writeKept } from "../../lib/draftStorage";
import type { Analysis, AnalysisModel } from "../analyses/api";
import type { TextRange } from "../dashboards/timeRange";

/** The saved analysis open in Explore, as last loaded or saved. */
export interface SavedState {
  analysis: Analysis & { model: AnalysisModel };
  /**
   * The editor's queries, steps, look and kept range when it last matched the saved version;
   * worked out on the first render after loading. "Changed" compares against it.
   */
  baseline: string | null;
  /** When it was opened, for the conflict dialog. */
  openedAt: number;
}

/** Options a view keeps itself, for its type and the analysis open when it set them. */
export interface ViewLook {
  type: string;
  analysis: string | null;
  options: Record<string, unknown>;
}

/**
 * Unsaved work in Explore when the session ended, kept in this tab until the same person is
 * signed in again (lib/draftStorage.ts): what the editor held, and the analysis it was made on.
 */
export interface KeptExplore {
  /** The analysis it changes; without one in the address, the one the editor came from. */
  saved: SavedState | null;
  source: string;
  query: unknown;
  /** What its fields held and the query does not (datasources/editors/unparsedText.tsx). */
  texts: Record<string, string>;
  range: TextRange;
  steps: Step[];
  panelType: string | null;
  viewLook: ViewLook | null;
}

/** Where a query without an analysis in the address is kept. */
const UNNAMED = "new";

export function keepExplore(
  owner: DraftOwner,
  analysisId: string | undefined,
  work: KeptExplore,
): boolean {
  return writeKept(owner, "explore", analysisId ?? UNNAMED, work);
}

export function forgetExplore(owner: DraftOwner, analysisId: string | undefined): void {
  writeKept(owner, "explore", analysisId ?? UNNAMED, null);
}

/** The work kept for the analysis in the address, or without one; null where it does not fit. */
export function readExplore(owner: DraftOwner, analysisId: string | undefined): KeptExplore | null {
  const kept = readKept(owner, "explore", analysisId ?? UNNAMED);
  if (
    kept === null ||
    typeof kept.source !== "string" ||
    !isRecord(kept.range) ||
    typeof kept.range.from !== "string" ||
    typeof kept.range.to !== "string" ||
    !Array.isArray(kept.steps)
  ) {
    return null;
  }
  const saved = savedOf(kept.saved);
  if (analysisId !== undefined && saved?.analysis.id !== analysisId) {
    return null;
  }
  return {
    saved,
    source: kept.source,
    query: kept.query,
    texts: textsOf(kept.texts),
    range: { from: kept.range.from, to: kept.range.to },
    steps: asSteps(kept.steps),
    panelType: typeof kept.panelType === "string" ? kept.panelType : null,
    viewLook: lookOf(kept.viewLook),
  };
}

function savedOf(value: unknown): SavedState | null {
  if (
    !isRecord(value) ||
    !isRecord(value.analysis) ||
    typeof value.analysis.id !== "string" ||
    typeof value.analysis.version !== "number" ||
    !isRecord(value.analysis.model) ||
    !Array.isArray(value.analysis.model.targets) ||
    !isRecord(value.analysis.model.visualization) ||
    typeof value.baseline !== "string" ||
    typeof value.openedAt !== "number"
  ) {
    return null;
  }
  return value as unknown as SavedState;
}

function textsOf(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function lookOf(value: unknown): ViewLook | null {
  return isRecord(value) &&
    typeof value.type === "string" &&
    (value.analysis === null || typeof value.analysis === "string") &&
    isRecord(value.options)
    ? { type: value.type, analysis: value.analysis, options: value.options }
    : null;
}
