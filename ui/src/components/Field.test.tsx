import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldHint,
  FieldLabel,
  Input,
  NativeSelect,
  Textarea,
  useFieldControl,
} from "./Field";
import { TextField } from "./TextField";

/** A control of its own (a picker, a code editor) that takes the field's wiring itself. */
function Custom() {
  const control = useFieldControl();
  return <button type="button" {...control} />;
}

function Harness() {
  const [value, setValue] = useState("");
  return <TextField label="Name" value={value} onValueChange={setValue} error="Zu kurz" />;
}

describe("Field", () => {
  it("names the control with its label and describes it with the error, then the hint", () => {
    render(
      <Field label="Name" hint="Wie andere dich sehen." error="Gib einen Namen ein." required>
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-required")).toBe("true");
    const described = (input.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Gib einen Namen ein.", "Wie andere dich sehen."]);
  });

  it("leaves out what it does not have", () => {
    render(
      <Field label="Name">
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-required")).toBe(false);
    expect(document.querySelector(".field__hint, .field__error")).toBeNull();
  });

  it("puts a link at the end of the label's line, outside the label", () => {
    render(
      <Field label="Passwort" labelEnd={<a href="/reset">Passwort vergessen?</a>}>
        <Input />
      </Field>,
    );
    // Not part of the control's name, and a click on it is no click on the label.
    expect(screen.getByRole("textbox", { name: "Passwort" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Passwort vergessen?" }).closest("label")).toBeNull();
  });

  it("leaves a standalone input out: its own id, name and description", () => {
    render(
      <Field label="Region" hint="Wo der Server steht." error="Fehlt.">
        <Input />
        <Input standalone id="search" aria-label="Suchen" />
      </Field>,
    );
    const search = screen.getByRole("textbox", { name: "Suchen" });
    expect(search.id).toBe("search");
    expect(search.hasAttribute("aria-describedby")).toBe(false);
    expect(search.hasAttribute("aria-invalid")).toBe(false);
    expect(screen.getByRole("textbox", { name: "Region" }).id).not.toBe("search");
  });

  it("keeps a description the control brings itself", () => {
    render(
      <>
        <p id="own">Eigene Beschreibung</p>
        <Field label="Adresse" hint="Mit https://">
          <Input aria-describedby="own" mono />
        </Field>
      </>,
    );
    const input = screen.getByRole("textbox", { name: "Adresse" });
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain("own");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);
    expect(input.className).toBe("input input--mono");
  });

  it("wires a textarea and a native select the same way", () => {
    render(
      <>
        <Field label="Notiz" hint="Optional">
          <Textarea />
        </Field>
        <Field label="Größe" error="Zu klein">
          <NativeSelect defaultValue="10">
            <option value="10">10</option>
          </NativeSelect>
        </Field>
      </>,
    );
    expect(screen.getByRole("textbox", { name: "Notiz" }).getAttribute("aria-describedby")).toMatch(
      /-hint$/,
    );
    const select = screen.getByRole("combobox", { name: "Größe" });
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(select.className).toBe("select");
  });

  it("hands its wiring to any control through useFieldControl", () => {
    render(
      <Field label="Quelle" hint="Wähle eine Datenquelle.">
        <Custom />
      </Field>,
    );
    const button = screen.getByRole("button", { name: "Quelle" });
    expect(button.getAttribute("aria-describedby")).toMatch(/-hint$/);
  });

  it("names a value without a control as a group", () => {
    render(
      <Field label="E-Mail" hint="Ändert ein Admin." readOnlyValue>
        <span>ada@example.org</span>
      </Field>,
    );
    const group = screen.getByRole("group", { name: "E-Mail" });
    expect(group.textContent).toContain("ada@example.org");
    expect(group.getAttribute("aria-describedby")).toMatch(/-hint$/);
    expect(document.querySelector("label")).toBeNull();
  });

  it("gives controls outside a field nothing", () => {
    render(<Input aria-label="Suche" />);
    const input = screen.getByRole("textbox", { name: "Suche" });
    expect(input.hasAttribute("id")).toBe(false);
  });
});

describe("TextField", () => {
  it("is a field around an input and reports each change", async () => {
    render(<Harness />);
    const input = screen.getByRole("textbox", { name: "Name" });
    await userEvent.type(input, "Ada");
    expect(input).toHaveProperty("value", "Ada");
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("FieldGroup", () => {
  it("names a group of controls with its legend, described by its hint and error", () => {
    render(
      <FieldGroup
        label="Labels"
        hint="Schlüssel und Wert"
        error="Zwei Labels mit demselben Schlüssel"
      >
        <Input aria-label="Schlüssel" />
        <Input aria-label="Wert" />
      </FieldGroup>,
    );
    const group = screen.getByRole("group", { name: "Labels" });
    expect(group.tagName).toBe("FIELDSET");
    expect(group.className).toBe("field field--group");
    // A fieldset has no invalid state of its own (ARIA): the error is its description.
    expect(group.hasAttribute("aria-invalid")).toBe(false);
    const described = (group.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Zwei Labels mit demselben Schlüssel", "Schlüssel und Wert"]);
    expect(screen.getByRole("alert").textContent).toBe("Zwei Labels mit demselben Schlüssel");
    expect(screen.getByRole("textbox", { name: "Wert" })).toBeTruthy();
  });

  it("has no description without hint and error", () => {
    render(
      <FieldGroup label="Kontaktpunkte">
        <Input aria-label="Name" />
      </FieldGroup>,
    );
    const group = screen.getByRole("group", { name: "Kontaktpunkte" });
    expect(group.getAttribute("aria-describedby")).toBeNull();
  });
});

describe("FieldHint and FieldError", () => {
  it("draw a hint and an error line in the field's look, the error announced unless told not to", () => {
    render(
      <>
        <FieldHint id="h">Ein Hinweis</FieldHint>
        <FieldError id="e1">Falsch</FieldError>
        <FieldError id="e2" announce={false}>
          Nicht geladen
        </FieldError>
      </>,
    );
    expect(document.getElementById("h")?.className).toBe("field__hint");
    const announced = screen.getByRole("alert");
    expect(announced.id).toBe("e1");
    expect(announced.querySelector("svg")).not.toBeNull();
    expect(document.getElementById("e2")?.getAttribute("role")).toBeNull();
  });

  it("announce a field's error only where it is asked for", () => {
    const field = (announceError: boolean) => (
      <Field label="Name" error="Schon vergeben" announceError={announceError}>
        <Input />
      </Field>
    );
    const { rerender } = render(field(false));
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(field(true));
    const described = screen.getByRole("textbox").getAttribute("aria-describedby");
    expect(screen.getByRole("alert").id).toBe(described);
  });

  it("place an error line by a class of the screen", () => {
    render(<FieldError className="somewhere">Falsch</FieldError>);
    expect(screen.getByRole("alert").className).toBe("field__error somewhere");
  });
});

describe("FieldLabel", () => {
  it("names a fieldset as its legend, and a group as a span it points at", () => {
    render(
      <>
        <fieldset>
          <FieldLabel>Notify by</FieldLabel>
        </fieldset>
        <fieldset aria-labelledby="sort">
          <FieldLabel as="span" id="sort">
            Sort by
          </FieldLabel>
        </fieldset>
      </>,
    );
    expect(screen.getByRole("group", { name: "Notify by" }).firstElementChild?.tagName).toBe(
      "LEGEND",
    );
    expect(screen.getByRole("group", { name: "Sort by" }).firstElementChild?.tagName).toBe("SPAN");
  });
});
