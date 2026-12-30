import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field";
import { TagInput, type TagInputProps } from "./TagInput";
import { draftText, replaceInDraft, type TagInputDraft, typeInDraft } from "./tagInputDraft";

function Fields({
  start = ["iban", "email", "phone"],
  refuse = () => false,
  onAdd,
  onRemove,
  error,
  ...props
}: {
  start?: string[];
  /** The values that go back into the input. */
  refuse?: (text: string) => boolean;
  onAdd?: (texts: string[]) => void;
  onRemove?: (key: string) => void;
  error?: string;
} & Partial<Pick<TagInputProps, "busy" | "readOnly" | "empty" | "suggestions" | "separators">>) {
  const [names, setNames] = useState(start);
  const [text, setText] = useState<TagInputDraft>("");
  return (
    <Field label="Excluded fields" hint="One name each." error={error}>
      <TagInput
        label="Excluded"
        tags={names.map((name) => ({ key: name, text: name, removeLabel: `Remove ${name}` }))}
        value={text}
        onValueChange={setText}
        onAdd={(texts) => {
          onAdd?.(texts);
          setNames([...names, ...texts.filter((entry) => !refuse(entry))]);
          setText(texts.filter(refuse));
        }}
        onRemove={(key) => {
          onRemove?.(key);
          setNames(names.filter((name) => name !== key));
        }}
        {...props}
      />
    </Field>
  );
}

const input = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Excluded fields" });
const shown = () =>
  within(screen.getByRole("list", { name: "Excluded" }))
    .queryAllByRole("listitem")
    .map((item) => item.textContent);
const remove = (name: string) => screen.getByRole("button", { name: `Remove ${name}` });

describe("TagInput", () => {
  it("takes the field's name, hint and error to the input", () => {
    render(<Fields error="Not a name." />);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    const described = (input().getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Not a name.", "One name each."]);
    expect(shown()).toEqual(["iban", "email", "phone"]);
  });

  it("adds what is typed with Enter, trimmed, and never sends the form around it", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const submit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => submit(event.nativeEvent)}>
        <Fields onAdd={onAdd} />
      </form>,
    );
    await user.type(input(), "  name {Enter}{Enter}");
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["name"]);
    expect(shown()).toEqual(["iban", "email", "phone", "name"]);
    expect(input().value).toBe("");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: "ka" } });
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("takes the last tag away with Backspace in the empty input only", async () => {
    const user = userEvent.setup();
    render(<Fields />);
    await user.type(input(), "a{Backspace}");
    expect(shown()).toHaveLength(3);
    await user.keyboard("{Backspace}");
    expect(shown()).toEqual(["iban", "email"]);
    expect(document.activeElement).toBe(input());
  });

  it("stops at the empty input while Backspace is held down", () => {
    render(<Fields />);
    fireEvent.keyDown(input(), { key: "Backspace", repeat: true });
    expect(shown()).toHaveLength(3);
    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(shown()).toHaveLength(2);
  });

  it("adds a pasted list in one call, one value per line, with what stood in the input", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<Fields onAdd={onAdd} />);
    await user.type(input(), "cust");
    await user.paste("omer\r\n\n  name \nname\na, b\n");
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["customer", "name", "a, b"]);
    expect(input().value).toBe("");
    // One line is text to go on with.
    await user.paste("one, two\n");
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(input().value.trim()).toBe("one, two");
  });

  it("ends a value at a separator where the place allows it, typed or pasted", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<Fields onAdd={onAdd} separators={[",", ";"]} />);
    await user.type(input(), ",one,");
    expect(onAdd.mock.calls).toEqual([[["one"]]]);
    expect(input().value).toBe("");
    await user.paste("two; three,\nfour");
    expect(onAdd).toHaveBeenLastCalledWith(["two", "three", "four"]);
    await user.paste("five;six");
    expect(onAdd).toHaveBeenLastCalledWith(["five", "six"]);
    expect(onAdd).toHaveBeenCalledTimes(3);
  });

  it("keeps a separator as text without the setting", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<Fields onAdd={onAdd} />);
    await user.type(input(), "a,b;c{Enter}");
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["a,b;c"]);
  });

  it("keeps the keyboard's place when a tag is removed: the next one, at last the input", async () => {
    const user = userEvent.setup();
    render(<Fields />);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(remove("email"));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(remove("phone"));
    await user.keyboard(" ");
    expect(document.activeElement).toBe(remove("iban"));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(input());
  });

  it("removes nothing while a change is saved, and says why", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<Fields busy="Saving…" onRemove={onRemove} />);
    expect(remove("iban").getAttribute("aria-disabled")).toBe("true");
    expect(remove("iban").title).toBe("Saving…");
    await user.click(remove("iban"));
    await user.type(input(), "{Backspace}");
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("waits for the running save with what is typed or pasted", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const { rerender } = render(<Fields busy="Saving…" onAdd={onAdd} separators={[","]} />);
    await user.type(input(), "one,two{Enter}");
    expect(input().value).toBe("one,two");
    expect(onAdd).not.toHaveBeenCalled();
    // Typed, it is the person's to send; Enter splits it.
    rerender(<Fields onAdd={onAdd} separators={[","]} />);
    expect(onAdd).not.toHaveBeenCalled();
    await user.type(input(), "{Enter}");
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["one", "two"]);
  });

  it("adds lists pasted during a save when it ends, each value on its own", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const { rerender } = render(<Fields start={[]} busy="Saving…" onAdd={onAdd} />);
    await user.click(input());
    await user.paste("iban\nemail");
    await user.paste("phone");
    expect(input().value).toBe("iban, email, phone");
    expect(onAdd).not.toHaveBeenCalled();
    rerender(<Fields start={[]} onAdd={onAdd} />);
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["iban", "email", "phone"]);
    expect(input().value).toBe("");
    // The next save has nothing left to add.
    rerender(<Fields start={[]} busy="Saving…" onAdd={onAdd} />);
    rerender(<Fields start={[]} onAdd={onAdd} />);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("leaves a pasted list that was typed on for Enter, still as single values", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const { rerender } = render(<Fields busy="Saving…" onAdd={onAdd} />);
    await user.click(input());
    await user.paste("one\ntwo");
    await user.type(input(), "x");
    rerender(<Fields onAdd={onAdd} />);
    expect(onAdd).not.toHaveBeenCalled();
    await user.type(input(), "{Enter}");
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["one", "twox"]);
  });

  it("keeps values the place gives back apart, also after one is corrected", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<Fields onAdd={onAdd} refuse={(entry) => entry.includes("..")} />);
    await user.click(input());
    await user.paste("a..b\nname\nc..d");
    expect(input().value).toBe("a..b, c..d");
    await user.type(input(), "{Backspace}", { initialSelectionStart: 3, initialSelectionEnd: 3 });
    expect(input().value).toBe("a.b, c..d");
    await user.keyboard("{Enter}");
    expect(onAdd).toHaveBeenLastCalledWith(["a.b", "c..d"]);
    expect(input().value).toBe("c..d");
  });

  it("adds a suggestion picked from the browser's list at once", () => {
    const onAdd = vi.fn();
    render(
      <Fields onAdd={onAdd} suggestions={[{ value: "ada@example.org", label: "Ada Example" }]} />,
    );
    const field = screen.getByLabelText<HTMLInputElement>("Excluded fields");
    expect(document.getElementById(field.getAttribute("list") ?? "")?.tagName).toBe("DATALIST");
    fireEvent.change(field, { target: { value: "ada" } });
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "ada@example.org" } });
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(["ada@example.org"]);
  });

  it("shows the tags alone when read only, or that there are none", () => {
    const { rerender } = render(<Fields readOnly />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(shown()).toEqual(["iban", "email", "phone"]);
    rerender(<Fields key="none" readOnly start={[]} empty="No fields." />);
    expect(screen.getByText("No fields.")).toBeTruthy();
  });
});

describe("a list in the input", () => {
  const list = ["iban", "a, b", "email"];

  it("shows its values with a comma between them", () => {
    expect(draftText(list)).toBe("iban, a, b, email");
    expect(draftText([])).toBe("");
    expect(draftText("iban")).toBe("iban");
  });

  it("keeps the bounds of its values while one of them is changed", () => {
    expect(typeInDraft(list, "ibans, a, b, email").draft).toEqual(["ibans", "a, b", "email"]);
    expect(typeInDraft(list, "iban, a, bc, email").draft).toEqual(["iban", "a, bc", "email"]);
    expect(typeInDraft(list, "iban, a, b, mail").draft).toEqual(["iban", "a, b", "mail"]);
    expect(typeInDraft(list, "iban, a, b, ").draft).toEqual(["iban", "a, b", ""]);
    expect(typeInDraft("iba", "iban")).toEqual({ draft: "iban", typed: "n" });
    expect(typeInDraft("", "i")).toEqual({ draft: "i", typed: "i" });
  });

  it("makes one value of two where the text between them is changed", () => {
    expect(replaceInDraft(list, 4, 6, "")).toEqual(["ibana, b", "email"]);
    expect(replaceInDraft(list, 2, 13, "-")).toEqual(["ib-mail"]);
    expect(typeInDraft(list, "").draft).toBe("");
  });
});
