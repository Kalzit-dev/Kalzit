import { useMutationState } from "@tanstack/react-query";

/**
 * Changes that apply at once and do not wait for each other on screen: one made while another is
 * being saved is sent after it, never dropped. The options go into `useMutation`; `key` names
 * what the changes belong to.
 */
export function queued(...key: readonly string[]) {
  return { mutationKey: key, scope: { id: key.join(" ") } };
}

/**
 * The changes of `queued(...key)` still on their way, oldest first: what a control shows, and what
 * the next change builds on, until the stored value has caught up.
 */
export function useWaitingChanges<V>(...key: readonly string[]): V[] {
  return useMutationState({
    filters: { mutationKey: key, exact: true, status: "pending" },
    select: (mutation) => mutation.state.variables as V,
  });
}
