/**
 * A size in bytes as the language writes it, in steps of 1000 up to gigabytes ("1.5 MB"). Plain
 * bytes are written out with the language's plural ("0 bytes", "1 byte"); the short unit has no
 * plural in English ("0 byte").
 */
export function formatBytes(bytes: number, language: string): string {
  return inSteps(bytes, language, 1000);
}

/**
 * A size beside a limit of the server, whose limits are set in steps of 1024: 10485760 is the
 * "10 MB" an administrator set, not "10.5 MB". What is compared with the limit is written the
 * same way.
 */
export function formatLimitBytes(bytes: number, language: string): string {
  return inSteps(bytes, language, 1024);
}

function inSteps(bytes: number, language: string, step: number): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= step && unit < units.length - 1) {
    value /= step;
    unit += 1;
  }
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: units[unit],
    unitDisplay: unit === 0 ? "long" : "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}
