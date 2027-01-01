import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { pickOption } from "../../test/select";
import { setSeriesProperty } from "./ColorsEditor";
import { FieldConfigEditor } from "./FieldConfigEditor";
import { EMPTY_FIELD_CONFIG, type FieldConfig } from "./fieldConfig";

const TIME_SERIES = ["colors", "graphStyle", "thresholds", "overrides"] as const;

/** The editor with its config kept in state; `seen` holds every config it sent. */
function setup(initial: FieldConfig = EMPTY_FIELD_CONFIG) {
  const seen: FieldConfig[] = [];
  // biome-ignore lint/correctness/noComponentHookFactories: a host component local to this test
  function Host() {
    const [config, setConfig] = useState<FieldConfig>(initial);
    return (
      <FieldConfigEditor
        value={config}
        groups={TIME_SERIES}
        seriesNames={["Umsatz", "Vortag"]}
        onChange={(next) => {
          seen.push(next);
          setConfig(next);
        }}
      />
    );
  }
  const user = userEvent.setup();
  render(<Host />);
  return { user, seen, last: () => seen.at(-1) ?? initial };
}

async function openSection(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByText(name, { selector: "summary" }));
}

describe("colours editor", () => {
  it("sets the scheme and keeps the palette as the unset default", async () => {
    const { user, last } = setup();
    await openSection(user, "Colors");
    await pickOption(user, screen.getByRole("combobox", { name: "Color scheme" }), "blues");
    expect(last().defaults.colorScheme).toBe("blues");
    await pickOption(user, screen.getByRole("combobox", { name: "Color scheme" }), "palette");
    expect(last().defaults).toEqual({});
  });

  it("drops the panel's colour when a scheme that does not use it is picked", async () => {
    const { user, last } = setup({
      defaults: { colorScheme: "single", color: "#6aa3d8" },
      overrides: [{ matcher: { type: "name", value: "Vortag" }, properties: { color: "chart-2" } }],
    });
    await openSection(user, "Colors");
    await pickOption(user, screen.getByRole("combobox", { name: "Color scheme" }), "blues");
    expect(last().defaults).toEqual({ colorScheme: "blues" });
    // A series' own colour stays: it is the series' choice, not the panel's.
    expect(last().overrides[0]?.properties.color).toBe("chart-2");
  });

  it("styles a series through its own override, removed again when cleared", async () => {
    const { user, last } = setup();
    await openSection(user, "Colors");
    await pickOption(user, screen.getByRole("combobox", { name: "Color of Vortag" }), "chart-2");
    await pickOption(
      user,
      screen.getByRole("combobox", { name: "Line style of Vortag" }),
      "dashed",
    );
    await user.type(screen.getByRole("spinbutton", { name: "Opacity of Vortag in percent" }), "85");
    expect(last().overrides).toEqual([
      {
        matcher: { type: "name", value: "Vortag" },
        properties: { color: "chart-2", lineStyle: "dashed", opacity: 85 },
      },
    ]);
    await pickOption(user, screen.getByRole("combobox", { name: "Color of Vortag" }), "auto");
    await pickOption(user, screen.getByRole("combobox", { name: "Line style of Vortag" }), "auto");
    await user.clear(screen.getByRole("spinbutton", { name: "Opacity of Vortag in percent" }));
    expect(last().overrides).toEqual([]);
  });

  it("says the limits of a series' opacity", async () => {
    const { user, last } = setup();
    await openSection(user, "Colors");
    const opacity = screen.getByRole("spinbutton", { name: "Opacity of Vortag in percent" });
    await user.type(opacity, "150");
    const note = screen.getByText("Allowed: 0 to 100");
    expect(opacity.getAttribute("aria-describedby")).toBe(note.id);
    expect(last().overrides[0]?.properties.opacity).toBe(100);
  });

  it("takes a free colour only once it is a full hex colour", async () => {
    const { user, last } = setup();
    await openSection(user, "Colors");
    const select = screen.getByRole("combobox", { name: "Color of Umsatz" });
    await pickOption(user, select, "custom");
    const row = select.closest("li") as HTMLElement;
    const hex = within(row).getByRole("textbox", { name: "Hex" });
    await user.clear(hex);
    await user.type(hex, "#12ab");
    const wrong = screen.getByText(/Enter a color as # and six \(or three\) hex digits/);
    // Said as an error, not as a quiet hint.
    expect(wrong.closest(".field__error")).not.toBeNull();
    expect(hex.getAttribute("aria-invalid")).toBe("true");
    expect(last().overrides[0]?.properties.color).toBe("#6aa3d8");
    await user.type(hex, "EF");
    expect(last().overrides[0]?.properties.color).toBe("#12abef");
    // A pasted colour with spaces around it is taken as well.
    await user.clear(hex);
    await user.click(hex);
    await user.paste(" #A1B2C3 ");
    expect(last().overrides[0]?.properties.color).toBe("#a1b2c3");
    // The short form counts once the field is left, stored in full.
    await user.clear(hex);
    await user.type(hex, "#F0A");
    expect(last().overrides[0]?.properties.color).toBe("#a1b2c3");
    await user.tab();
    expect(last().overrides[0]?.properties.color).toBe("#ff00aa");
    expect(hex).toHaveProperty("value", "#ff00aa");
    // Enter applies it as well.
    await user.clear(hex);
    await user.type(hex, "#0b8{Enter}");
    expect(last().overrides[0]?.properties.color).toBe("#00bb88");
  });

  it("offers a custom colour for the fixed colour, thresholds and mappings of every panel", async () => {
    const seen: FieldConfig[] = [];
    // biome-ignore lint/correctness/noComponentHookFactories: a host component local to this test
    function Host() {
      const [config, setConfig] = useState<FieldConfig>(EMPTY_FIELD_CONFIG);
      return (
        <FieldConfigEditor
          value={config}
          groups={["thresholds", "mappings", "color", "overrides"]}
          seriesNames={[]}
          onChange={(next) => {
            seen.push(next);
            setConfig(next);
          }}
        />
      );
    }
    const user = userEvent.setup();
    render(<Host />);
    await openSection(user, "Color");
    const fixed = screen.getByRole("group", { name: "Series color" });
    await user.click(within(fixed).getByRole("radio", { name: "Custom color" }));
    await user.type(within(fixed).getByRole("textbox", { name: "Hex" }), "2a9d8f");
    expect(seen.at(-1)?.defaults.color).toBe("#2a9d8f");
    await openSection(user, "Value mappings");
    await user.click(screen.getByRole("button", { name: "Add mapping" }));
    const mapped = screen.getAllByRole("group", { name: "Color" }).at(-1) as HTMLElement;
    await user.click(within(mapped).getByRole("radio", { name: "Custom color" }));
    await user.type(within(mapped).getByRole("textbox", { name: "Hex" }), "e0115f");
    expect(seen.at(-1)?.defaults.mappings).toEqual([
      { type: "value", value: "", color: "#e0115f" },
    ]);
    // A tone replaces the free colour: one colour per mapping.
    await user.click(within(mapped).getByRole("radio", { name: "Warning" }));
    expect(seen.at(-1)?.defaults.mappings).toEqual([{ type: "value", value: "", tone: "warn" }]);
    await openSection(user, "Thresholds");
    await user.click(screen.getByRole("button", { name: "Add thresholds" }));
    const base = screen.getByRole("group", { name: "Base color" });
    expect(within(base).getByRole("radio", { name: "Custom color" })).toBeTruthy();
  });

  it("gives threshold steps free colours and shows them in the chart on request", async () => {
    const { user, last } = setup();
    await openSection(user, "Thresholds");
    await user.click(screen.getByRole("button", { name: "Add thresholds" }));
    const base = screen.getByRole("group", { name: "Base color" });
    await user.click(within(base).getByRole("radio", { name: "Custom color" }));
    const hex = within(base).getByRole("textbox", { name: "Hex" });
    await user.clear(hex);
    await user.type(hex, "#8a8a93");
    expect(last().defaults.thresholds?.steps[0]).toEqual({
      value: null,
      tone: "ok",
      color: "#8a8a93",
    });
    // Picking a tone again drops the free colour.
    await user.click(within(base).getByRole("radio", { name: "Neutral" }));
    expect(last().defaults.thresholds?.steps[0]).toEqual({ value: null, tone: "neutral" });
    await pickOption(
      user,
      screen.getByRole("combobox", { name: "Show in the chart" }),
      "linesAndAreas",
    );
    expect(last().defaults.thresholdDisplay).toBe("linesAndAreas");
  });
});

describe("free colour field", () => {
  it("follows a value changed elsewhere, as by undo", async () => {
    // biome-ignore lint/correctness/noComponentHookFactories: a host component local to this test
    function Host() {
      const [config, setConfig] = useState<FieldConfig>({
        defaults: { colorScheme: "single", color: "#111111" },
        overrides: [],
      });
      return (
        <>
          <button
            type="button"
            onClick={() =>
              setConfig({ defaults: { colorScheme: "single", color: "#222222" }, overrides: [] })
            }
          >
            Undo
          </button>
          <FieldConfigEditor value={config} groups={TIME_SERIES} onChange={setConfig} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Host />);
    await openSection(user, "Colors");
    const group = screen.getByRole("group", { name: "Color" });
    expect(within(group).getByRole("textbox", { name: "Hex" })).toHaveProperty("value", "#111111");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(group).getByRole("textbox", { name: "Hex" })).toHaveProperty("value", "#222222");
  });
});

describe("series overrides", () => {
  it("add, change and drop one series' override without touching the others", () => {
    const other = { matcher: { type: "regex" as const, value: "^cpu" }, properties: { unit: "%" } };
    let config: FieldConfig = { defaults: {}, overrides: [other] };
    config = setSeriesProperty(config, "Vortag", "opacity", 85);
    config = setSeriesProperty(config, "Vortag", "color", "#4fb3a9");
    expect(config.overrides[1]?.properties).toEqual({ opacity: 85, color: "#4fb3a9" });
    config = setSeriesProperty(config, "Vortag", "opacity", undefined);
    config = setSeriesProperty(config, "Vortag", "color", undefined);
    expect(config.overrides).toEqual([other]);
  });
});
