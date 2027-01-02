/**
 * Whether the focus is nowhere in particular: what had it is gone, or the shell gave it to the main
 * area after a change of page. A page may then put it where its work starts.
 */
export function focusIsFree(): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || at.id === "main";
}
