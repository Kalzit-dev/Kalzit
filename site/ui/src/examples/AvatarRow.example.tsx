import { AvatarRow } from "../../../../ui/src/components/AvatarRow";
import { AVATAR_ROW_TEXT } from "./AvatarRow.spec";
import type { ExampleProps } from "./types";

const NAMES = ["Mira Okafor", "Jonas Weber", "Lea Sommer", "Tom Ost", "Nina Graf", "Paul Haas"];

/** The page AvatarRow: six people, the first one editing and the third one idle. */
export default function AvatarRowExample({ locale, values }: ExampleProps) {
  const text = AVATAR_ROW_TEXT[locale];
  return (
    <AvatarRow
      label={text.label}
      people={NAMES.map((name, index) => ({
        key: name,
        name,
        detail: index === 0 ? text.edits : text.watches,
        editing: index === 0,
        idle: index === 2,
      }))}
      shown={Number(values.shown ?? "3")}
      open={false}
      onOpen={() => undefined}
    />
  );
}
