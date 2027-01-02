import { useQuery } from "@tanstack/react-query";
import { orgQuery, type Together } from "../api/orgs";
import { useCurrentOrg } from "./useOrg";

const NOTHING: Together = { pictures: false, presence: false, comments: false };

/**
 * What of working together is on in the current organization: the server's switch and the
 * organization's own together. Nothing until the organization has answered, so what is off costs
 * no request and no connection.
 */
export function useTogether(): Together {
  const org = useCurrentOrg();
  const details = useQuery({ ...orgQuery(org?.id ?? ""), enabled: org !== undefined });
  return details.data?.together ?? NOTHING;
}
