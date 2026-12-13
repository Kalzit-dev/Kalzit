/*
 * The page around live examples. A frame grows to the height its example reports, never below
 * the height of its spec (so nothing jumps while it loads, and a narrow screen that wraps the
 * example onto two lines still shows all of it). An example that could not load says so next to
 * its frame, with a button that loads it again.
 */

interface ExampleMessage {
  source?: string;
  kind?: string;
  height?: number;
}

/** The box after a frame that says its example failed (ExampleFrame.astro). */
function failedBox(frame: HTMLIFrameElement): HTMLElement | null {
  const box = frame.nextElementSibling;
  return box instanceof HTMLElement && box.hasAttribute("data-example-failed") ? box : null;
}

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as ExampleMessage | null;
  if (data?.source !== "kalzit-ui-example") return;
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[data-example]")) {
    if (frame.contentWindow !== event.source) continue;
    const box = failedBox(frame);
    if (data.kind === "size" && typeof data.height === "number" && Number.isFinite(data.height)) {
      const least = Number(frame.dataset.height ?? 0);
      frame.height = String(Math.max(least, Math.ceil(data.height)));
    } else if (data.kind === "failed" && box !== null) {
      box.hidden = false;
    } else if (data.kind === "ready" && box !== null) {
      box.hidden = true;
    }
  }
});

for (const box of document.querySelectorAll<HTMLElement>("[data-example-failed]")) {
  box.querySelector("button")?.addEventListener("click", () => {
    const frame = box.previousElementSibling;
    if (!(frame instanceof HTMLIFrameElement)) return;
    box.hidden = true;
    frame.contentWindow?.location.reload();
  });
}
