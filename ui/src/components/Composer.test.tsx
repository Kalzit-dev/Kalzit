import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { stubPhone } from "../test/matchMedia";
import { Composer, type ComposerProps } from "./Composer";

function Writing({
  start = "",
  ...rest
}: Partial<ComposerProps> & {
  start?: string;
}) {
  const [value, setValue] = useState(start);
  return (
    <Composer
      label="Question"
      value={value}
      onChange={setValue}
      onSubmit={() => undefined}
      submitLabel="Send"
      stopLabel="Stop"
      {...rest}
    />
  );
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Question" });
const send = () => screen.getByRole("button", { name: "Send" });
const reason = (button: HTMLElement) =>
  document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;

describe("Composer", () => {
  it("sends with Enter and with the button, and starts a new line with Shift+Enter", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Writing onSubmit={onSubmit} />);
    await user.type(field(), "First{Shift>}{Enter}{/Shift}second");
    expect(field().value).toBe("First\nsecond");
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // Enter sent it; it is no new line as well.
    expect(field().value).toBe("First\nsecond");
    await user.click(send());
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("leaves Enter and Escape to an input method that is composing a word", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(<Writing start="ni" onSubmit={onSubmit} onStop={onStop} />);
    const enter = createEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent(field(), enter);
    expect(enter.defaultPrevented).toBe(false);
    // Some browsers report the confirming key late, with the key code 229 only.
    fireEvent.keyDown(field(), { key: "Enter", keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(<Writing start="ni" busy onSubmit={onSubmit} onStop={onStop} />);
    fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
    expect(onStop).not.toHaveBeenCalled();
  });

  it("forgets a refusal once something is sent", async () => {
    const user = userEvent.setup();
    const at = (value: string) => (
      <Composer
        label="Question"
        value={value}
        onChange={() => undefined}
        onSubmit={() => undefined}
        submitLabel="Send"
        stopLabel="Stop"
      />
    );
    const { container, rerender } = render(at(""));
    const said = () => container.querySelector(".composer > [role=status]")?.textContent;
    await user.click(field());
    await user.keyboard("{Enter}");
    expect(said()).toBe("Write something first.");
    // The page puts a question in, it is sent with the button, and the field is empty again.
    rerender(at("Which rack is the warmest?"));
    await user.click(send());
    rerender(at(""));
    expect(said()).toBe("");
  });

  it("keeps Send reachable while the field is empty, and says why it does nothing", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Writing onSubmit={onSubmit} start="  " />);
    await user.tab();
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Enter}");
    await user.tab();
    expect(document.activeElement).toBe(send());
    expect(send().getAttribute("aria-disabled")).toBe("true");
    expect(reason(send())).toBe("Write something first.");
    await user.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("puts Stop in Send's place while an answer runs; the field stays writable", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(<Writing start="Next" onSubmit={onSubmit} onStop={onStop} />);
    const button = send();
    button.focus();
    rerender(<Writing start="Next" busy onSubmit={onSubmit} onStop={onStop} />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    await user.type(field(), " one{Enter}");
    expect(field().value).toBe("Next one");
    expect(onSubmit).not.toHaveBeenCalled();
    // Enter while it runs says why nothing was sent.
    expect(screen.getByText("Wait until this is done.").getAttribute("role")).toBe("status");
    await user.keyboard("{Escape}");
    expect(onStop).toHaveBeenCalledTimes(1);
    await user.click(button);
    expect(onStop).toHaveBeenCalledTimes(2);
  });

  it("does not stop the answer with the second click of a double click on Send", () => {
    const onStop = vi.fn();
    render(<Writing start="Next" busy onStop={onStop} />);
    const button = screen.getByRole("button", { name: "Stop" });
    fireEvent.click(button, { detail: 2 });
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 });
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape alone when nothing runs, and waits without a way to stop", () => {
    const outer = vi.fn();
    const { rerender } = render(<Writing start="Next" onStop={() => undefined} />);
    document.body.addEventListener("keydown", outer);
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
    document.body.removeEventListener("keydown", outer);
    rerender(<Writing start="Next" busy />);
    expect(send().getAttribute("aria-disabled")).toBe("true");
    expect(reason(send())).toBe("Wait until this is done.");
  });

  it("blocks sending with a reason and announces it when Enter is pressed", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const text = "Today's requests are used up.";
    render(<Writing start="Next" disabledReason={text} onSubmit={onSubmit} />);
    expect(reason(send())).toBe(text);
    const announced = () =>
      screen.getAllByRole("status").some((region) => region.textContent === text);
    expect(announced()).toBe(false);
    await user.type(field(), "{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(announced()).toBe(true);
    await user.type(field(), "x");
    expect(announced()).toBe(false);
    expect(field().value).toBe("Nextx");
  });

  it("shows the choices, the note as a status and the lines below; names the keys", () => {
    render(
      <Writing
        start="Next"
        controls={<button type="button">Sources</button>}
        note="3 requests left"
        submitShortcut="ask.send"
        submitDetail="Shift+Enter starts a new line."
        footerStart="Reads only"
        footerEnd="Local model"
      />,
    );
    expect(screen.getByRole("button", { name: "Sources" })).toBeTruthy();
    expect(screen.getByText("3 requests left").getAttribute("role")).toBe("status");
    expect(screen.getByText("Reads only")).toBeTruthy();
    expect(screen.getByText("Local model")).toBeTruthy();
    expect(send().getAttribute("aria-keyshortcuts")).toBe("Enter");
    expect(reason(send())).toBe("Shift+Enter starts a new line.");
    expect(reason(field())).toBe("Shift+Enter starts a new line.");
  });

  it("is one line with who writes until it is used, and stays open then", async () => {
    const user = userEvent.setup();
    render(<Writing compact lead={<span>MH</span>} />);
    expect(screen.getByText("MH")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await user.click(field());
    expect(send()).toBeTruthy();
    await user.tab();
    expect(send()).toBeTruthy();
  });

  it("shows its row for a text that was there before", () => {
    render(<Writing compact start="Half a th" />);
    expect(send()).toBeTruthy();
  });

  it("grows to eight lines, on a phone to five", () => {
    const { unmount } = render(<Writing />);
    expect(field().style.getPropertyValue("--input-rows-max")).toBe("8");
    unmount();
    stubPhone();
    render(<Writing />);
    expect(field().style.getPropertyValue("--input-rows-max")).toBe("5");
  });
});
