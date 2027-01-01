import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { FormDialog } from "./Dialog";
import { Field, FieldPart, Input } from "./Field";
import { Form, FormActions } from "./Form";

describe("Form", () => {
  it("sends on Enter and by its button, without a page load", async () => {
    const onSubmit = vi.fn((event: { defaultPrevented: boolean }) => event.defaultPrevented);
    render(
      <Form aria-label="Order" onSubmit={onSubmit}>
        <Field label="Name">
          <Input />
        </Field>
        <FormActions>
          <Button type="submit">Send</Button>
        </FormActions>
      </Form>,
    );
    expect(screen.getByRole<HTMLFormElement>("form", { name: "Order" }).noValidate).toBe(true);
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "a{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit.mock.results.map((result) => result.value)).toEqual([true, true]);
  });

  it("is not sent by a dialog opened from inside it", async () => {
    const onSubmit = vi.fn();
    const onCreate = vi.fn();
    render(
      <Form onSubmit={onSubmit}>
        <FormDialog title="New folder" submitLabel="Create" onSubmit={onCreate} onClose={() => {}}>
          <Field label="Folder">
            <Input />
          </Field>
        </FormDialog>
      </Form>,
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Folder" }), "a{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("is a named group when it is no form but has a name", () => {
    render(<Form aria-label="Filters">x</Form>);
    expect(screen.getByRole("group", { name: "Filters" })).toBeTruthy();
  });

  it("is no form without onSubmit, so Enter sends nothing", async () => {
    const { container } = render(
      <Form id="fields">
        <Field label="Name">
          <Input />
        </Field>
      </Form>,
    );
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector("#fields")?.tagName).toBe("DIV");
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    await userEvent.type(field, "a{Enter}");
    expect(field.form).toBeNull();
    expect(field.value).toBe("a");
  });
});

describe("FieldPart", () => {
  it("gives the second control its own id and name, and the field's hint and error", () => {
    render(
      <Field label="Type" hint="Any of them" error="Unknown type">
        <Input />
        <FieldPart label="Add a type">
          <Input />
        </FieldPart>
      </Field>,
    );
    const first = screen.getByRole("textbox", { name: "Type" });
    const second = screen.getByRole("textbox", { name: "Add a type" });
    expect(second.id).not.toBe("");
    expect(second.id).not.toBe(first.id);
    expect(second.getAttribute("aria-describedby")).toBe(first.getAttribute("aria-describedby"));
    expect(second.getAttribute("aria-invalid")).toBe("true");
  });
});
