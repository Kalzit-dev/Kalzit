import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it } from "vitest";
import { type MessageKey, translate } from "../i18n/i18n";
import { FieldConfigEditor } from "./fieldConfig/FieldConfigEditor";
import { type FieldConfig, parseFieldConfig } from "./fieldConfig/fieldConfig";
import { GraphEditor } from "./graph/GraphEditor";
import { parseGraphOptions } from "./graph/options";
import { mapPanel } from "./map";
import { settleNumberDrafts } from "../components/useNumberText";
import { NumberField } from "./shared";
import { parseXYOptions, xyPanel } from "./xy";

/*
 * The number fields of the panel editor, used as a person does: key by key, and with the options
 * read again on every change, as the editor page does.
 */

const en = (key: MessageKey) => translate("en", key);

/** Keeps options in state, read through `parse` on every render, and shows what is stored. */
function setup<T>(
  initial: unknown,
  parse: (stored: unknown) => T,
  draw: (options: T, onChange: (next: T) => void) => ReactNode,
) {
  let now: unknown = initial;
  // biome-ignore lint/correctness/noComponentHookFactories: a host component local to this test
  function Host() {
    const [stored, setStored] = useState(initial);
    return draw(parse(stored), (next) => {
      now = next;
      setStored(next);
    });
  }
  const user = userEvent.setup();
  render(<Host />);
  return { user, stored: () => now as T };
}

const numbers = (key: MessageKey) =>
  screen.getAllByRole<HTMLInputElement>("spinbutton", { name: en(key) });
const number = (key: MessageKey) => {
  const [field] = numbers(key);
  if (field === undefined) throw new Error(`no field ${key}`);
  return field;
};

/** Selects what the field holds and types over it, key by key. */
async function typeOver(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLInputElement,
  text: string,
) {
  await user.click(field);
  await user.keyboard("{Control>}a{/Control}");
  await user.keyboard(text);
}

function setupField(
  initial: number | undefined,
  props: { min?: number; max?: number; step?: number; required?: boolean } = {},
) {
  return setup(
    initial,
    (stored) => stored as number | undefined,
    (value, onChange) => <NumberField label="Size" value={value} onChange={onChange} {...props} />,
  );
}

const size = () => screen.getByRole<HTMLInputElement>("spinbutton", { name: "Size" });

describe("a number option", () => {
  it("counts a number above the maximum as the maximum and says the limits", async () => {
    const { user, stored } = setupField(undefined, { min: 0, max: 10, step: 1 });
    await typeOver(user, size(), "15");
    expect(size().value).toBe("15");
    expect(size().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Allowed: 0 to 10")).toBeTruthy();
    expect(stored()).toBe(10);
    await user.tab();
    expect(size().value).toBe("10");
    expect(size().getAttribute("aria-invalid")).toBeNull();
    // Said on after the field was left, so nothing below moves and the change is explained.
    expect(screen.getByText("Allowed: 0 to 10")).toBeTruthy();
    await typeOver(user, size(), "4");
    expect(screen.queryByText("Allowed: 0 to 10")).toBeNull();
    expect(stored()).toBe(4);
  });

  it("does not put the minimum in the field while a longer number is typed", async () => {
    const { user, stored } = setupField(100, { min: 40, max: 1000, step: 1 });
    await typeOver(user, size(), "120");
    expect(size().value).toBe("120");
    expect(stored()).toBe(120);
  });

  it("gives an emptied field its number back only where the option needs one", async () => {
    const needed = setupField(20, { required: true });
    await needed.user.click(size());
    await needed.user.keyboard("{End}{Backspace}{Backspace}");
    expect(size().value).toBe("");
    await needed.user.tab();
    expect(size().value).toBe("20");
    expect(needed.stored()).toBe(20);
  });

  it("takes a value set elsewhere while something is typed", async () => {
    let setOutside: (value: number) => void = () => undefined;
    // biome-ignore lint/correctness/noComponentHookFactories: a host component local to this test
    function Host() {
      const [value, setValue] = useState<number | undefined>(20);
      setOutside = setValue;
      return <NumberField label="Size" value={value} onChange={setValue} />;
    }
    const user = userEvent.setup();
    render(<Host />);
    await typeOver(user, size(), "35");
    act(() => setOutside(7));
    expect(size().value).toBe("7");
    await user.tab();
    expect(size().value).toBe("7");
  });

  it("says the limits and the correction to a screen reader, once typing stops", async () => {
    const { user } = setupField(undefined, { min: 0, max: 10, step: 1 });
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent;
    await typeOver(user, size(), "15");
    expect(live()).toBe("");
    await waitFor(() => expect(live()).toBe("Allowed: 0 to 10"), { timeout: 3_000 });
    await user.tab();
    await waitFor(() => expect(live()).toBe("Set to 10. Allowed: 0 to 10"), { timeout: 3_000 });
  });

  it("is read-only for the moment of a wheel turn, which would step it", async () => {
    setupField(5);
    fireEvent.wheel(size(), { deltaY: 100 });
    expect(size().readOnly).toBe(true);
    await waitFor(() => expect(size().readOnly).toBe(false));
  });

  it("is empty for no number", async () => {
    const { user, stored } = setupField(20);
    await user.clear(size());
    await user.tab();
    expect(size().value).toBe("");
    expect(stored()).toBeUndefined();
  });

  it("stores a whole number where only those are allowed, and shows the one stored", async () => {
    const { user, stored } = setupField(undefined, { step: 1 });
    await typeOver(user, size(), "2.6");
    await user.keyboard("{Enter}");
    expect(stored()).toBe(3);
    expect(size().value).toBe("3");
  });
});

describe("thresholds", () => {
  const thresholds = (...steps: [number | null, string][]) => ({
    defaults: {
      thresholds: { mode: "absolute", steps: steps.map(([value, tone]) => ({ value, tone })) },
    },
    overrides: [],
  });
  const editor = (initial: unknown) =>
    setup<FieldConfig>(initial, parseFieldConfig, (value, onChange) => (
      <FieldConfigEditor value={value} groups={["thresholds"]} onChange={onChange} />
    ));
  const stepsOf = (config: FieldConfig) =>
    config.defaults.thresholds?.steps.map((s) => `${s.value} ${s.tone}`);

  it("keeps the other steps when a new one gets a smaller value", async () => {
    const { user, stored } = editor(thresholds([null, "ok"], [80, "critical"]));
    await user.click(screen.getByText(en("panels.section.thresholds"), { selector: "summary" }));
    await user.click(screen.getByRole("button", { name: en("panels.thresholds.addStep") }));
    const added = numbers("panels.thresholds.from")[1] as HTMLInputElement;
    await typeOver(user, added, "50");
    expect(stepsOf(stored())).toEqual(["null ok", "50 warn", "80 critical"]);
    expect(numbers("panels.thresholds.from").map((f) => f.value)).toEqual(["80", "50"]);
  });

  it("changes only the step that is typed in, past another step's value too", async () => {
    const { user, stored } = editor(thresholds([null, "ok"], [50, "warn"], [80, "critical"]));
    await user.click(screen.getByText(en("panels.section.thresholds"), { selector: "summary" }));
    await typeOver(user, numbers("panels.thresholds.from")[1] as HTMLInputElement, "120");
    expect(stepsOf(stored())).toEqual(["null ok", "50 warn", "120 critical"]);
    await typeOver(user, numbers("panels.thresholds.from")[0] as HTMLInputElement, "200");
    expect(stepsOf(stored())).toEqual(["null ok", "120 critical", "200 warn"]);
  });
});

describe("an override", () => {
  it("shows an option as empty once it is reset", async () => {
    const { user, stored } = setup<FieldConfig>(
      {
        defaults: {},
        overrides: [{ matcher: { type: "name", value: "a" }, properties: { decimals: 3 } }],
      },
      parseFieldConfig,
      (value, onChange) => (
        <FieldConfigEditor value={value} groups={["standard", "overrides"]} onChange={onChange} />
      ),
    );
    await user.click(screen.getByText(en("panels.section.overrides"), { selector: "summary" }));
    const decimals = () => numbers("panels.decimals").at(-1);
    expect(decimals()?.value).toBe("3");
    await user.click(
      screen.getByRole("button", {
        name: translate("en", "panels.overrides.resetNamed", {
          option: en("panels.option.decimals"),
        }),
      }),
    );
    expect(stored().overrides[0]?.properties).toEqual({});
    expect(decimals()?.value).toBe("");
  });
});

describe("a smallest and a largest size", () => {
  const Editor = xyPanel.Editor;
  const xy = () =>
    setup({ sizeMin: 3, sizeMax: 9 }, parseXYOptions, (options, onChange) => (
      <Editor options={options} onChange={onChange} />
    ));

  it("leaves the smallest alone while the largest is typed", async () => {
    const { user, stored } = xy();
    await typeOver(user, number("panels.xy.sizeMax"), "12");
    expect(stored()).toMatchObject({ sizeMin: 3, sizeMax: 12 });
    expect(number("panels.xy.sizeMin").value).toBe("3");
  });

  it("moves the other one once the field is left, and shows it", async () => {
    const { user, stored } = xy();
    await typeOver(user, number("panels.xy.sizeMax"), "2");
    expect(number("panels.xy.sizeMin").value).toBe("3");
    await user.tab();
    expect(stored()).toMatchObject({ sizeMin: 2, sizeMax: 2 });
    expect(number("panels.xy.sizeMin").value).toBe("2");
  });

  it("takes a waiting size when a shortcut saves with the focus in the field", async () => {
    const { user, stored } = xy();
    const field = number("panels.xy.sizeMax");
    await typeOver(user, field, "2");
    expect(stored()).toMatchObject({ sizeMin: 3, sizeMax: 9 });
    act(() => settleNumberDrafts());
    expect(stored()).toMatchObject({ sizeMin: 2, sizeMax: 2 });
    expect(document.activeElement).toBe(field);
  });

  it("does the same for the nodes of a graph", async () => {
    const { user, stored } = setup(
      { sizeMin: 4, sizeMax: 20 },
      parseGraphOptions,
      (options, onChange) => <GraphEditor network={false} options={options} onChange={onChange} />,
    );
    await typeOver(user, number("graphCanvas.options.sizeMax"), "12");
    expect(stored()).toMatchObject({ sizeMin: 4, sizeMax: 12 });
  });
});

describe("the layers of a map", () => {
  it("take their sizes along when they change places", async () => {
    const layer = (sizeFrom: number, sizeTo: number) => ({
      kind: "points",
      place: "coords",
      latField: "lat",
      lonField: "lon",
      valueField: "v",
      sizeFrom,
      sizeTo,
    });
    const Editor = mapPanel.Editor;
    const { user } = setup(
      { layers: [layer(4, 10), layer(12, 28)] },
      mapPanel.options,
      (options, onChange) => <Editor options={options} onChange={onChange} />,
    );
    // The map's editor loads on first use.
    const layers = await screen.findByRole(
      "region",
      { name: en("map.editor.layers") },
      { timeout: 4_000 },
    );
    const [down] = within(layers).getAllByRole("button", { name: en("map.editor.down") });
    await user.click(down as HTMLElement);
    expect(numbers("map.editor.sizeTo").map((f) => f.value)).toEqual(["28", "10"]);
  });
});
