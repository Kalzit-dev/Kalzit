import { useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { orgQuery, type Together } from "../api/orgs";
import { useCurrentOrg } from "./useOrg";

const NOTHING: Together = { pictures: false, presence: false, comments: false };

/** What the shell worked out once for everything in it: every avatar in a long list asks. */
export const TogetherContext = createContext<Together>(NOTHING);

/**
 * What of working together is on in the current organization: the server's switch and the
 * organization's own together. Nothing until the organization has answered, so what is off costs
 * no request and no connection.
 */
export function useTogether(): Together {
  return use(TogetherContext);
}

/** The value of `TogetherContext`, for the shell. */
export function useOrgTogether(): Together {
  const org = useCurrentOrg();
  const details = useQuery({ ...orgQuery(org?.id ?? ""), enabled: org !== undefined });
  return details.data?.together ?? NOTHING;
}
