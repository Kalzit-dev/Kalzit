/**
 * A size in bytes as the language writes it, in steps of 1000 up to gigabytes ("1.5 MB"). Plain
 * bytes are written out with the language's plural ("0 bytes", "1 byte"); the short unit has no
 * plural in English ("0 byte").
 */
export function formatBytes(bytes: number, language: string): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: units[unit],
    unitDisplay: unit === 0 ? "long" : "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}
