import { useState } from "react";
import {
  Combobox,
  ComboboxField,
  ComboboxList,
  ComboboxPopup,
} from "../../../../ui/src/components/Combobox";
import { Hint } from "../../../../ui/src/components/Hint";
import { type ComboboxOption, useCombobox } from "../../../../ui/src/components/useCombobox";
import { COMBOBOX_TEXT } from "./Combobox.spec";
import type { ExampleProps } from "./types";

interface Setting extends ComboboxOption {
  name: string;
}

/** The page Combobox: a search whose hits stand under it, over the page, or are chosen. */
export default function ComboboxExample({ locale, values }: ExampleProps) {
  const text = COMBOBOX_TEXT[locale];
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const popup = values.kind === "popup";
  const multiple = values.kind === "multiple";
  const open = !popup || typed.trim() !== "";
  const groups = text.groups.map(({ heading, names }) => ({
    key: heading,
    heading,
    options: names
      .filter((name) => name.toLowerCase().includes(typed.trim().toLowerCase()))
      .map((name): Setting => ({ key: name, name, chosen: multiple && chosen.includes(name) })),
  }));
  const count = groups.reduce((sum, group) => sum + group.options.length, 0);
  const box = useCombobox<Setting>({
    groups,
    search: typed,
    open,
    onChoose: ({ name }) => {
      if (multiple) {
        setChosen(
          chosen.includes(name) ? chosen.filter((entry) => entry !== name) : [...chosen, name],
        );
      } else {
        setTyped("");
      }
    },
    onEscape: typed === "" ? undefined : () => setTyped(""),
  });
  const field = (
    <ComboboxField
      combobox={box}
      label={text.field}
      value={typed}
      onValueChange={setTyped}
      status={typed === "" ? "" : text.status(count)}
    />
  );
  const list = (
    <>
      <ComboboxList
        combobox={box}
        label={text.list}
        multiple={multiple}
        renderOption={({ name }) => name}
      />
      {count === 0 ? <Hint>{text.none}</Hint> : null}
    </>
  );
  return popup ? (
    <Combobox onLeave={() => setTyped("")}>
      {field}
      <ComboboxPopup open={open}>{list}</ComboboxPopup>
    </Combobox>
  ) : (
    <>
      {field}
      {list}
    </>
  );
}
