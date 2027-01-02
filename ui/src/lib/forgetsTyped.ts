/**
 * For mutations whose variables are a form's values, a password or a key among them: nothing of
 * them stays in the cache once the form is gone. With it goes `onSettled: () => mutation.reset()`,
 * which lets go of them as soon as the answer is there.
 */
export const forgetsTyped = { gcTime: 0 } as const;
