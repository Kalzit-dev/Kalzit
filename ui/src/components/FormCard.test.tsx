import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { Field, Input } from "./Field";
import { FieldRow, FormCard, FormLine } from "./FormCard";
import { SettingRow } from "./SettingRow";

describe("FormCard", () => {
  it("is one form named by its title, sent by its button and by Enter", async () => {
    const onSubmit = vi.fn();
    render(
      <FormCard
        title="Mail server"
        onSubmit={onSubmit}
        actions={
          <Button variant="primary" type="submit">
            Save
          </Button>
        }
      >
        <FieldRow layout="lead">
          <Field label="Host">
            <Input />
          </Field>
          <Field label="Port">
            <Input />
          </Field>
        </FieldRow>
      </FormCard>,
    );
    expect(screen.getByRole("form", { name: "Mail server" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Mail server", level: 3 })).toBeTruthy();
    // The card inside is no second landmark of the same name.
    expect(screen.queryByRole("region")).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: "Port" }), "25{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("holds setting rows, with what is no setting in a line between them", () => {
    render(
      <FormCard layout="rows" title="Target" onSubmit={() => {}}>
        <SettingRow label="Folder" width="field">
          <Input />
        </SettingRow>
        <FormLine>Notice</FormLine>
      </FormCard>,
    );
    const rows = screen.getByRole("textbox", { name: "Folder" }).closest(".setting-rows--card");
    expect(rows).toBeTruthy();
    expect(screen.getByText("Notice").parentElement).toBe(rows);
  });

  it("says a result politely in a region that is there before it", () => {
    const { container, rerender } = render(
      <FormCard title="Mail server" onSubmit={() => {}}>
        x
      </FormCard>,
    );
    const region = container.querySelector('[aria-live="polite"]');
    expect(region?.textContent).toBe("");
    rerender(
      <FormCard title="Mail server" onSubmit={() => {}} result="Test passed.">
        x
      </FormCard>,
    );
    expect(container.querySelector('[aria-live="polite"]')).toBe(region);
    expect(region?.textContent).toBe("Test passed.");
  });

  it("names a control and its button in one field", () => {
    render(
      <Field label="Test mail to" hint="Sends one mail.">
        <FieldRow layout="lead">
          <Input type="email" />
          <Button>Send</Button>
        </FieldRow>
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Test mail to" });
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});
