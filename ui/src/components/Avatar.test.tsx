import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "./Avatar";
import { AVATAR_TONES, avatarTone } from "./avatarTone";
import { initialsOf } from "./initials";

describe("Avatar", () => {
  it("shows the initials, hidden from screen readers next to the written name", () => {
    const { container } = render(<Avatar name="Mira Hansen" />);
    const avatar = container.querySelector(".avatar");
    expect(avatar?.textContent).toBe("MH");
    expect(avatar?.className).toBe("avatar");
    expect(avatar?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("is an image named by the name when it stands alone", () => {
    render(<Avatar name="Jonas Weber" size="large" alone />);
    const avatar = screen.getByRole("img", { name: "Jonas Weber" });
    expect(avatar.className).toBe("avatar avatar--large");
    expect(avatar.textContent).toBe("JW");
  });

  it("gives a person one tint by their id, a team none", () => {
    const { container, rerender } = render(<Avatar name="Mira Hansen" person="u-1" />);
    const first = container.querySelector(".avatar")?.className;
    expect(first).toBe(`avatar avatar--tone-${avatarTone("u-1")}`);
    rerender(<Avatar name="Someone Else" person="u-1" />);
    expect(container.querySelector(".avatar")?.className).toBe(first);
    rerender(<Avatar name="Operations" />);
    expect(container.querySelector(".avatar")?.className).toBe("avatar");
  });

  it("spreads people over all tints", () => {
    const counts = new Map<number, number>();
    for (let index = 0; index < 800; index += 1) {
      const tone = avatarTone(`0193f2c1-7a5b-7c3e-9d41-${String(index).padStart(12, "0")}`);
      counts.set(tone, (counts.get(tone) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual(
      Array.from({ length: AVATAR_TONES }, (_, index) => index + 1),
    );
    expect(Math.min(...counts.values())).toBeGreaterThan(50);
  });

  it("shows the picture over the initials, and the initials when it does not load", () => {
    const { container, rerender } = render(<Avatar name="Mira Hansen" src="/one" />);
    const picture = container.querySelector("img");
    expect(picture?.getAttribute("alt")).toBe("");
    expect(container.querySelector(".avatar")?.textContent).toBe("MH");
    fireEvent.error(picture as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    // A new picture has a new address and gets its try.
    rerender(<Avatar name="Mira Hansen" src="/two" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/two");
  });

  it("marks who edits with a pen and who is idle with a class", () => {
    const { container } = render(<Avatar name="Mira Hansen" editing idle />);
    expect(container.querySelector(".avatar__pen .icon")).not.toBeNull();
    expect(container.querySelector(".avatar--idle")).not.toBeNull();
  });

  it("is a neutral question mark for a deleted person", () => {
    render(<Avatar name="Deleted person" person="u-1" src="/one" gone alone />);
    const avatar = screen.getByRole("img", { name: "Deleted person" });
    expect(avatar.textContent).toBe("?");
    expect(avatar.className).toBe("avatar");
    expect(avatar.querySelector("img")).toBeNull();
  });

  it("takes the first letters of the first and the last word", () => {
    expect(initialsOf("Ada Augusta King")).toBe("AK");
    expect(initialsOf("Maria Keller (de)")).toBe("MK");
    expect(initialsOf("ßenja Weiß")).toBe("SW");
    expect(initialsOf("  ")).toBe("?");
  });
});
