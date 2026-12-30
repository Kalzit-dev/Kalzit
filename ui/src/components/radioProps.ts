import { createContext, use } from "react";

/** A group of radio buttons: one name, one chosen value. */
export interface RadioChoice<Value extends string> {
  /** The inputs' shared name: what makes them one tab stop and lets the arrow keys choose. */
  name: string;
  /** The chosen value; null while none is. */
  value: Value | null;
  onChange: (value: Value) => void;
}

/**
 * What the radio button for one value of a group carries, whatever it looks like: the plain ones
 * of `RadioGroup` and the swatches of `SwatchGroup` behave the same. The browser goes through
 * all inputs of the name with the arrow keys, also past other controls between them.
 */
export function radioProps<Value extends string>(group: RadioChoice<Value>, value: Value) {
  return {
    type: "radio",
    name: group.name,
    value,
    checked: group.value === value,
    onChange: () => group.onChange(value),
  } as const;
}

/** What a `RadioGroup` hands to the choices in it, whatever they look like. */
export const RadioContext = createContext<RadioChoice<string> | null>(null);

/** The radio button for one value of the `RadioGroup` around it. */
export function useRadio(value: string) {
  const group = use(RadioContext);
  if (group === null) {
    throw new Error("A Radio, ChoiceCard or PictureTile stands inside a RadioGroup");
  }
  return radioProps(group, value);
}
