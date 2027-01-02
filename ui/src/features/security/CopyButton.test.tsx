import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CopyButton } from "./CopyButton";

it("says on the button whether it copied", async () => {
  const user = userEvent.setup();
  render(<CopyButton text="ABCD-EFGH" label="Copy" done="Copied" />);
  const button = screen.getByRole("button", { name: "Copy" });
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
  await user.click(button);
  expect(await screen.findByText("Could not copy")).toBeTruthy();
  await user.click(button);
  expect(await screen.findByText("Copied")).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe("ABCD-EFGH");
});
