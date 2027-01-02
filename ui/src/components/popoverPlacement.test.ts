import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepInArea, placePopover, roomEnd } from "./popoverPlacement";

describe("keepInArea", () => {
  it("moves a popover off the sidebar into the main area", () => {
    // 1280 px window, sidebar 240 px: the picker of 704 px would start at 66 px.
    expect(keepInArea(66, 704, { left: 240 }, 1280, 16)).toBe(256);
  });

  it("leaves a popover that already starts in the main area", () => {
    expect(keepInArea(400, 704, { left: 240 }, 1280, 16)).toBe(400);
  });

  it("leaves it where the room right of the sidebar is too narrow, and without an area", () => {
    expect(keepInArea(16, 900, { left: 240 }, 1024, 16)).toBe(16);
    expect(keepInArea(16, 704, null, 1280, 16)).toBe(16);
  });
});

describe("the popover's width", () => {
  it("leaves the gutter on both sides of the window, as the placement does", () => {
    const css = readFileSync(resolve(import.meta.dirname, "popover.css"), "utf8");
    const limits = css.match(/100vw - [^;]*?var\(--space-4\)/g) ?? [];
    expect(limits).toHaveLength(2);
    for (const limit of limits) {
      expect(limit).toBe("100vw - 2 * var(--space-4)");
    }
  });
});

describe("placePopover", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lines up with the button's start on request, and stays in the window", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
    const button = document.createElement("button");
    const popover = document.createElement("div");
    const at = vi.spyOn(button, "getBoundingClientRect");
    at.mockReturnValue(new DOMRect(300, 40, 80, 24));
    vi.spyOn(popover, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 350, 200));
    placePopover(button, popover, "start");
    expect(popover.style.getPropertyValue("--popover-left")).toBe("300px");
    expect(popover.style.getPropertyValue("--popover-top")).toBe("64px");
    placePopover(button, popover);
    expect(popover.style.getPropertyValue("--popover-left")).toBe("30px");
    at.mockReturnValue(new DOMRect(900, 40, 80, 24));
    placePopover(button, popover, "start");
    expect(popover.style.getPropertyValue("--popover-left")).toBe("650px");
  });

  it("ends before the scroll bar of the main area, not in a dialog or kiosk mode", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
    const main = document.createElement("main");
    main.className = "shell__main";
    main.innerHTML = "<button></button><dialog><button></button></dialog>";
    const [button, inDialog] = main.querySelectorAll("button") as unknown as HTMLElement[];
    vi.spyOn(main, "getBoundingClientRect").mockReturnValue(new DOMRect(240, 0, 760, 800));
    vi.spyOn(main, "clientWidth", "get").mockReturnValue(745);
    expect(roomEnd(button as HTMLElement)).toBe(985);
    expect(roomEnd(inDialog as HTMLElement)).toBe(1000);
    const popover = document.createElement("div");
    vi.spyOn(popover, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 350, 200));
    vi.spyOn(button as HTMLElement, "getBoundingClientRect").mockReturnValue(
      new DOMRect(900, 40, 80, 24),
    );
    placePopover(button as HTMLElement, popover, "start");
    expect(popover.style.getPropertyValue("--popover-left")).toBe("635px");
    main.classList.add("dashboard--kiosk");
    main.classList.remove("shell__main");
    expect(roomEnd(button as HTMLElement)).toBe(1000);
  });
});
