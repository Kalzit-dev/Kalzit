/*
 * The page around live examples: a frame grows to the height its example reports, never below the
 * height of its spec (so nothing jumps while it loads, and a narrow screen that wraps the example
 * onto two lines still shows all of it).
 */

interface ExampleMessage {
  source?: string;
  kind?: string;
  height?: number;
}

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as ExampleMessage | null;
  if (data?.source !== "kalzit-ui-example" || data.kind !== "size") return;
  if (typeof data.height !== "number" || !Number.isFinite(data.height)) return;
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[data-example]")) {
    if (frame.contentWindow !== event.source) continue;
    const least = Number(frame.dataset.height ?? 0);
    frame.height = String(Math.max(least, Math.ceil(data.height)));
  }
});
