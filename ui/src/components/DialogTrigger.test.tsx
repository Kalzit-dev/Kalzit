import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DialogTrigger } from "./DialogTrigger";

describe("DialogTrigger", () => {
  it("says that it opens a dialog, brings only the place's class and opens by click and key", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <DialogTrigger onOpen={onOpen} className="place" aria-keyshortcuts="/">
        Search
      </DialogTrigger>,
    );
    const button = screen.getByRole("button", { name: "Search" });
    expect(button.className).toBe("place");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("/");
    await user.click(button);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(3);
  });
});
