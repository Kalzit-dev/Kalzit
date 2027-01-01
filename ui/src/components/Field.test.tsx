import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { parseCss } from "../test/cssParse";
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

  it("grows a text area between two numbers of lines, bare inside another box", () => {
    render(
      <>
        <Textarea aria-label="Fest" rows={4} />
        <Textarea aria-label="Wächst" autoGrow minRows={2} maxRows={6} />
        <Textarea aria-label="Ohne Rahmen" autoGrow bare />
      </>,
    );
    const area = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
    expect(area("Fest").className).toBe("input");
    expect(area("Fest").rows).toBe(4);
    expect(area("Fest").getAttribute("style")).toBeNull();
    // The least height also counts as rows, for a browser that cannot size it by its content.
    expect(area("Wächst").rows).toBe(2);
    expect(area("Wächst").style.getPropertyValue("--input-rows-min")).toBe("2");
    expect(area("Wächst").style.getPropertyValue("--input-rows-max")).toBe("6");
    expect(area("Ohne Rahmen").className).toBe("input input--grow input--bare");
    expect(area("Ohne Rahmen").rows).toBe(1);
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
  it("draws a hint inside a line of text as a span, in the same look", () => {
    render(
      <output>
        1.000{" "}
        <FieldHint as="span" id="unit">
          Zeilen
        </FieldHint>
      </output>,
    );
    const hint = screen.getByText("Zeilen");
    expect(hint.tagName).toBe("SPAN");
    expect(hint.className).toBe("field__hint");
    expect(hint.id).toBe("unit");
    expect(screen.getByRole("status").contains(hint)).toBe(true);
  });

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

  it("carry the whole text as a tooltip where the place cuts the line short", () => {
    render(
      <>
        <FieldHint title="Ein langer Hinweis">Ein langer Hinweis</FieldHint>
        <FieldError title="Ein langer Fehler" announce={false}>
          Ein langer Fehler
        </FieldError>
      </>,
    );
    expect(screen.getByTitle("Ein langer Hinweis").className).toBe("field__hint");
    expect(screen.getByTitle("Ein langer Fehler").className).toBe("field__error");
  });

  it("cut a line with an ellipsis on request: the hint itself, the error's words", () => {
    render(
      <>
        <FieldHint title="Ein langer Hinweis" truncate>
          Ein langer Hinweis
        </FieldHint>
        <FieldError title="Ein langer Fehler" truncate announce={false}>
          Ein langer Fehler
        </FieldError>
      </>,
    );
    expect(screen.getByTitle("Ein langer Hinweis").className).toBe("field__hint truncate");
    // The words shrink and cut themselves; the icon stays whole.
    expect(screen.getByText("Ein langer Fehler").className).toBe("truncate");
  });

  // jsdom has no layout, so the test asks the sheet: which of its rules match, and what they set.
  it("lets one long word break instead of widening its place", () => {
    const rules = parseCss(readFileSync(resolve(import.meta.dirname, "field.css"), "utf8"));
    render(
      <>
        <FieldHint>customer_lifetime_value</FieldHint>
        <FieldError announce={false}>order_total_including_tax</FieldError>
      </>,
    );
    const words = screen.getByText("order_total_including_tax");
    for (const element of [
      screen.getByText("customer_lifetime_value"),
      words.parentElement as HTMLElement,
      words,
    ]) {
      const set = rules
        .filter((rule) =>
          rule.selector.split(/,(?![^()]*\))/).some((selector) => element.matches(selector)),
        )
        .flatMap((rule) => rule.declarations.map((d) => `${d.property}: ${d.value}`));
      expect(set, element.tagName).toContain("min-width: 0");
      expect(set, element.tagName).toContain("overflow-wrap: anywhere");
    }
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
