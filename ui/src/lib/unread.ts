/**
 * The text of a cell whose value the server did not read (docs/api/datasources.md): binary data as
 * `(binary, 12 B)`, any other type as `(not read: GEOMETRY)`.
 */
export const UNREAD = /^\((?:binary, (\d+) B|not read: (.{1,64}))\)$/u;

/**
 * Whether a cell says that its value was not read. Two such cells with the same text need not hold
 * the same value, so nothing may match them with each other.
 */
export function isUnread(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("(") && UNREAD.test(value);
}
