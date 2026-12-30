import { AddPlace } from "../../../../ui/src/components/AddPlace";
import { ADD_PLACE_TEXT } from "./AddPlace.spec";
import type { ExampleProps } from "./types";

/** The page AddPlace: where the next pinned dashboard would stand. */
export default function AddPlaceExample({ locale, values }: ExampleProps) {
  return (
    <AddPlace
      size={values.size === "area" ? "area" : "row"}
      disabled={values.disabled === "on"}
      onClick={() => undefined}
    >
      {ADD_PLACE_TEXT[locale].add}
    </AddPlace>
  );
}
