/**
 * Whether a node lies in the open list of a `Select` or a `MultiSelect`. The list is drawn at the
 * end of the page, so a popover or panel that closes when the focus or a press leaves it counts
 * the list of a control inside it as its own. The list carries `data-select-popup`.
 */
export function isInsideSelectPopup(node: EventTarget | null): boolean {
  const element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return element?.closest("[data-select-popup]") != null;
}
