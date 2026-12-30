import { SourceMark } from "../../../../ui/src/components/SourceMark";
import { PLUGIN, SOURCES } from "./SourceMark.spec";
import type { ExampleProps } from "./types";

/** The page SourceMark: built-in types with their logos, and a plugin's type with letters. */
export default function SourceMarkExample({ locale, values }: ExampleProps) {
  const size = values.size === "small" ? "small" : "medium";
  return (
    <>
      {SOURCES.map(({ type, name }) => (
        <SourceMark key={type} type={type} size={size} label={name} />
      ))}
      <SourceMark type={PLUGIN.type} size={size} label={PLUGIN[locale]} />
    </>
  );
}
