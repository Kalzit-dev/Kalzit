import type { Datasource, SettingSpec } from "./api";

/** A secret in the form: the stored one kept or removed, or a new one. */
export type SecretState = { mode: "keep" } | { mode: "remove" } | { mode: "set"; value: string };

/** What the data source form holds. */
export interface FormFields {
  name: string;
  isDefault: boolean;
  values: Record<string, string | boolean>;
  secrets: Record<string, SecretState>;
  /** A connection string that cannot be read, as typed; else empty. */
  unread: string;
}

/** What the form held when it was sent, and what it holds now. */
export interface Typed {
  sent: FormFields;
  now: FormFields;
}

/**
 * Where the add page leaves what was typed while the source was being added, for the source's own
 * page. In memory and never in the address or the history: it may hold a password.
 */
export const carriedKey = (orgId: string, datasourceId: string) =>
  ["datasource-typed", orgId, datasourceId] as const;

/**
 * What a field starts with: the stored value, else the kind's default, so an untouched form never
 * sends something weaker than the server would use (TLS modes, encryption).
 */
export function initialValue(spec: SettingSpec, initial: Datasource | undefined): string | boolean {
  const stored = initial?.settings[spec.name];
  const value = stored === undefined || stored === null ? spec.default : stored;
  if (spec.type === "bool") {
    return value === true;
  }
  return value === undefined || value === null ? "" : String(value);
}

/** The form of a stored source, or of a new one, maybe copied from `prefill`. */
export function startFields(
  settings: readonly SettingSpec[],
  initial: Datasource | undefined,
  prefill: Datasource | undefined,
): FormFields {
  const seed = initial ?? prefill;
  return {
    name: seed?.name ?? "",
    // Not copied by Duplicate: an organization has one default.
    isDefault: initial?.isDefault === true,
    values: Object.fromEntries(
      settings.filter((spec) => !spec.secret).map((spec) => [spec.name, initialValue(spec, seed)]),
    ),
    secrets: Object.fromEntries(
      settings
        .filter((spec) => spec.secret)
        .map((spec): [string, SecretState] => [
          spec.name,
          initial?.secrets[spec.name]?.set === true ? { mode: "keep" } : { mode: "set", value: "" },
        ]),
    ),
    unread: "",
  };
}

/** `stored` with what was typed since the form was sent; every other field as it is stored. */
export function mergeTyped(stored: FormFields, { sent, now }: Typed): FormFields {
  const pick = <T>(before: T, current: T, kept: T): T =>
    JSON.stringify(before) === JSON.stringify(current) ? kept : current;
  const each = <T>(
    before: Record<string, T>,
    current: Record<string, T>,
    kept: Record<string, T>,
  ): Record<string, T> =>
    Object.fromEntries(
      Object.entries(kept).map(([field, value]) => [
        field,
        current[field] === undefined
          ? value
          : (pick(before[field], current[field], value) ?? value),
      ]),
    );
  return {
    name: pick(sent.name, now.name, stored.name),
    isDefault: pick(sent.isDefault, now.isDefault, stored.isDefault),
    values: each(sent.values, now.values, stored.values),
    secrets: each(sent.secrets, now.secrets, stored.secrets),
    unread: pick(sent.unread, now.unread, stored.unread),
  };
}
