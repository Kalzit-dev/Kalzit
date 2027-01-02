import { useNavigate } from "@tanstack/react-router";
import { handOffToExplore } from "../../explore/handoff";

/** Opens a query of an answer in Explore's editor, where the person runs it. */
export function useOpenInExplore(): (query: { datasourceId: string; query: unknown }) => void {
  const navigate = useNavigate();
  return (query) => {
    handOffToExplore(query);
    void navigate({ to: "/explore", search: {} });
  };
}
