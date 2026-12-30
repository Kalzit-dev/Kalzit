import { NativeSelect } from "../../../../ui/src/components/Field";
import { VARIANTS, type Variant } from "./themeChoice";

/** The themes of Kalzit for one live example: the six variants and high contrast. */
export function ThemeSelect({
  id,
  value,
  names,
  onChange,
}: {
  id: string;
  value: Variant;
  names: Readonly<Record<string, string>>;
  onChange: (choice: string) => void;
}) {
  return (
    <NativeSelect id={id} value={value} onChange={(event) => onChange(event.target.value)}>
      {VARIANTS.map((variant) => (
        <option key={variant} value={variant}>
          {names[variant] ?? variant}
        </option>
      ))}
    </NativeSelect>
  );
}
