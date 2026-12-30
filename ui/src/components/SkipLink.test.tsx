import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import { SkipLink } from "./SkipLink";

function Page() {
  const main = useRef<HTMLElement>(null);
  return (
    <>
      <SkipLink target={main}>Skip to content</SkipLink>
      <a href="/elsewhere">Navigation</a>
      <main ref={main} tabIndex={-1}>
        <button type="button">First action</button>
      </main>
    </>
  );
}

describe("SkipLink", () => {
  it("is the first Tab stop and moves the focus past the navigation", async () => {
    const user = userEvent.setup();
    render(<Page />);
    const address = window.location.href;
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Skip to content" }));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("main"));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "First action" }));
    // No "#..." in the address: no entry in the history, no lost token of a mailed link.
    expect(window.location.href).toBe(address);
  });
});
