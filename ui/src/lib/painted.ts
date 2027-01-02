/** The longest a hidden tab, which draws no frames, holds up what waits for one. */
const HIDDEN_MS = 50;

/**
 * Resolves once the browser has drawn what is on the page now, so the answer to a click (a closed
 * list, a pressed button) is seen before the larger work the click asks for begins.
 */
export function painted(): Promise<void> {
  return new Promise((resolve) => {
    const limit = setTimeout(resolve, HIDDEN_MS);
    // The frame is drawn after its callbacks: the next task comes behind it.
    requestAnimationFrame(() => {
      setTimeout(() => {
        clearTimeout(limit);
        resolve();
      }, 0);
    });
  });
}
