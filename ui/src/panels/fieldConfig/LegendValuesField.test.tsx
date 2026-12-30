import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { type MessageKey, translate } from "../../i18n/i18n";
import type { Calc } from "../calcs";
import { LegendValuesField } from "./LegendValuesField";

/** A text in English, as the tests render. */
const en = (key: MessageKey) => translate("en", key);

function Editor({ start }: { start: readonly Calc[] }) {
  const [values, setValues] = useState<readonly Calc[]>(start);
  return (
    <>
      <LegendValuesField values={values} onChange={setValues} />
      <output>{values.join(" ")}</output>
    </>
  );
}

const stored = () => document.querySelector("output")?.textContent;
const list = () => screen.getByRole("listbox", { name: en("panels.legend.values") });
const option = (key: MessageKey) =>
  within(list()).getByRole("option", { name: new RegExp(`^${en(key)}`) });

async function openPicker(start: readonly Calc[] = []) {
  const user = userEvent.setup();
  render(<Editor start={start} />);
  await user.click(screen.getByRole("button", { name: en("panels.legend.addValue") }));
  return user;
}

describe("the picker of the legend's values", () => {
  it("takes several values with Enter, stays open, and closes with Escape", async () => {
    const user = await openPicker(["max"]);
    const search = screen.getByRole("combobox", { name: en("panels.legend.searchValue") });
    expect(document.activeElement).toBe(search);
    expect(option("panels.calc.max").getAttribute("aria-selected")).toBe("true");
    await user.type(search, en("panels.calc.sum"));
    await user.keyboard("{Enter}");
    expect(stored()).toBe("max sum");
    expect(option("panels.calc.sum").getAttribute("aria-selected")).toBe("true");
    // Once more takes it out.
    await user.keyboard("{Enter}");
    expect(stored()).toBe("max");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    // The focus is back on the button that opened it.
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: en("panels.legend.addValue") }),
    );
  });

  it("names the four groups and shows the rest on request", async () => {
    const user = await openPicker();
    expect(within(list()).getAllByRole("group")).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: en("panels.legend.moreValues") }));
    expect(within(list()).getByRole("group", { name: en("panels.calcGroup.more") })).toBeTruthy();
    expect(stored()).toBe("");
  });

  it("offers no seventh value, but still takes one out", async () => {
    const user = await openPicker(["last", "min", "max", "mean", "sum", "first"]);
    expect(option("panels.calc.count").getAttribute("aria-disabled")).toBe("true");
    await user.click(option("panels.calc.count"));
    expect(stored()).toBe("last min max mean sum first");
    await user.click(option("panels.calc.sum"));
    expect(stored()).toBe("last min max mean first");
  });

  it("asks for the number of a percentile and closes with Escape from there too", async () => {
    const user = await openPicker();
    await user.click(option("panels.calc.percentileEntry"));
    const number = screen.getByRole("spinbutton", { name: en("panels.legend.percentileNumber") });
    await user.clear(number);
    await user.type(number, "99{Enter}");
    expect(stored()).toBe("p99");
    expect(option("panels.calc.percentileEntry").getAttribute("aria-selected")).toBe("true");
    screen.getByRole("button", { name: en("panels.legend.moreValues") }).focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
