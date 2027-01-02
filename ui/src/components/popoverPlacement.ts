import { placeUnderButton, tokenPx } from "./menuPlacement";

/**
 * A popover's left edge moved right so it starts inside the main area, not over the sidebar
 * beside it (final UI run FR-55), as far as it then still fits in the window. `area` is the main
 * area's box; without one, or where the popover is wider than the room right of it, it stays.
 */
export function keepInArea(
  left: number,
  width: number,
  area: { left: number } | null,
  viewWidth: number,
  gutter: number,
): number {
  if (area === null) {
    return left;
  }
  const start = area.left + gutter;
  return left < start && start + width <= viewWidth - gutter ? start : left;
}

/**
 * Where the room for a box next to `button` ends on the right: at the window's edge, or before the
 * scroll bar of the main area the button stands in. That area scrolls instead of the window, so
 * the window's own width counts its bar in. A dialog and kiosk mode cover the whole window.
 */
export function roomEnd(button: Element): number {
  const view = document.documentElement.clientWidth || window.innerWidth;
  const around = button.closest("dialog, .dashboard--kiosk, .shell__main");
  if (around === null || !around.classList.contains("shell__main") || around.clientWidth === 0) {
    return view;
  }
  return Math.min(
    view,
    around.getBoundingClientRect().left + around.clientLeft + around.clientWidth,
  );
}

/**
 * Under the button, its right edge on the button's, moved sideways to stay inside the window (a
 * button near the left edge would push it out on the left) and the main area beside the sidebar;
 * above the button when there is more room there. `align="start"` puts its left edge on the
 * button's instead. Never over the button: it is as high as the room beside it.
 */
export function placePopover(
  button: HTMLElement | null,
  popover: HTMLElement | null,
  align: "start" | "end" = "end",
) {
  if (button === null || popover === null) {
    return;
  }
  const box = button.getBoundingClientRect();
  const viewWidth = roomEnd(button);
  const { width } = popover.getBoundingClientRect();
  // The whole content's height, not what an earlier limit lets show.
  const height = popover.scrollHeight + popover.offsetHeight - popover.clientHeight;
  const place = placeUnderButton(
    box,
    { width, height },
    {
      width: viewWidth,
      height: document.documentElement.clientHeight || window.innerHeight,
    },
    tokenPx(popover, "--space-4"),
    tokenPx(popover, "--space-1"),
  );
  // Kiosk mode covers the whole window: there the window is the area.
  const main = button.closest(".dashboard--kiosk") === null ? button.closest(".shell__main") : null;
  const gutter = tokenPx(popover, "--space-4");
  const left =
    align === "start"
      ? Math.max(gutter, Math.min(box.left, viewWidth - gutter - width))
      : keepInArea(
          place.left,
          width,
          main === null ? null : main.getBoundingClientRect(),
          viewWidth,
          gutter,
        );
  popover.style.setProperty("--popover-left", `${left}px`);
  popover.style.setProperty("--popover-top", place.top === undefined ? "auto" : `${place.top}px`);
  popover.style.setProperty(
    "--popover-bottom",
    place.bottom === undefined ? "auto" : `${place.bottom}px`,
  );
  popover.style.setProperty("--popover-max", `${place.maxHeight}px`);
}
