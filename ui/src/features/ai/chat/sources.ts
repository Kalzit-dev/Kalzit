import { useQuery } from "@tanstack/react-query";
import { datasourcesQuery } from "../../datasources/api";
import { useAiReadableSources } from "../source/useAiReadable";

/** A source the person may read. */
export interface AskSource {
  id: string;
  name: string;
  kind: string;
  /** AI may read it (the source's opt-in). */
  open: boolean;
  mayQuery: boolean;
}

/** The sources the person may read, by name, and whether the list is there yet. */
export function useAskSources(orgId: string): { sources: AskSource[]; loaded: boolean } {
  const query = useQuery(datasourcesQuery(orgId));
  const open = useAiReadableSources(orgId);
  const sources = (query.data ?? [])
    .filter((source) => source.access?.read === true || source.access?.query === true)
    .map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.kind,
      open: open.has(source.id),
      mayQuery: source.access?.query === true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { sources, loaded: query.data !== undefined };
}
