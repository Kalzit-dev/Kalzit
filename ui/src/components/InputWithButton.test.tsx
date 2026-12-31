import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { InputWithButton } from "./InputWithButton";

function Reveal({ error, onPress }: { error?: string; onPress?: () => void }) {
  const [shown, setShown] = useState(false);
  const [value, setValue] = useState("");
  return (
    <Field label="Password" hint="At least 12 characters." error={error}>
      <InputWithButton
        type={shown ? "text" : "password"}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        icon={shown ? "eyeOff" : "eye"}
        buttonLabel="Show password"
        pressed={shown}
        onPress={() => {
          setShown(!shown);
          onPress?.();
        }}
      />
    </Field>
  );
}

describe("InputWithButton", () => {
  it("is named and described by the field, and its button points at the input", () => {
    render(<Reveal error="Too short." />);
    const input = screen.getByLabelText<HTMLInputElement>("Password");
    expect(input.tagName).toBe("INPUT");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = (input.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Too short.", "At least 12 characters."]);
    const button = screen.getByRole("button", { name: "Show password" });
    expect(button.getAttribute("aria-controls")).toBe(input.id);
    expect(button.getAttribute("type")).toBe("button");
  });

  it("works from the keyboard: type, Tab to the button, Space and Enter press it", async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(<Reveal onPress={onPress} />);
    const input = screen.getByLabelText<HTMLInputElement>("Password");
    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.keyboard("secret");
    await user.tab();
    const button = screen.getByRole("button", { name: "Show password" });
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await user.keyboard(" ");
    expect(input.type).toBe("text");
    // One name; the state says whether it is on.
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await user.keyboard("{Enter}");
    expect(input.type).toBe("password");
    expect(input.value).toBe("secret");
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("keeps its own id outside a field and has no pressed state for a plain action", () => {
    render(
      <InputWithButton
        aria-label="Code"
        id="code"
        defaultValue="A1"
        icon="close"
        buttonLabel="Clear"
        onPress={() => undefined}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Code" }).id).toBe("code");
    const button = screen.getByRole("button", { name: "Clear" });
    expect(button.getAttribute("aria-controls")).toBe("code");
    expect(button.hasAttribute("aria-pressed")).toBe(false);
  });

  it("takes the button along when the input is disabled", async () => {
    const onPress = vi.fn();
    render(
      <InputWithButton
        aria-label="Code"
        disabled
        icon="close"
        buttonLabel="Clear"
        onPress={onPress}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onPress).not.toHaveBeenCalled();
  });
});
