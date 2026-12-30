import type { ReactNode } from "react";
import { useI18n } from "../i18n/i18n";
import { Card } from "./Card";
import "./fileValuesCard.css";

/**
 * One value that only the file or the environment sets. Never a secret (a key, a password, a
 * token, an address with one in it): the card shows what it gets as plain text, and its text can
 * be copied. Whether a secret is set belongs to the page that replaces it.
 */
export interface FileValue {
  /** The key of the entry, and the id of its row, for a link or a search that leads to it. */
  id: string;
  /** What the value is, in words. */
  label: ReactNode;
  /** What it does, one sentence. */
  help?: ReactNode;
  /** The value as text; `null` says "not set", which is a value too. */
  value: ReactNode;
  /** The value is an address, a path or a name as typed in the file: the code font. */
  mono?: boolean | undefined;
  /** Its key in the file, or the variable that holds it: what one searches for to change it. */
  source: string;
  /** Neither the file nor the environment sets it: the value is Kalzit's own default. */
  isDefault?: boolean | undefined;
  /** Reached through a search or a link: a quiet tint for a moment. */
  found?: boolean | undefined;
}

/**
 * The values of a section that stand only in kalzit.toml or the environment (board
 * SettingsRedesign2, D5): one card, always the last of its section, one sentence for all of them,
 * the values as text beside the name to look for, a default marked as one. No control, no badge, no lock. A value that can
 * be changed here and is only overridden stays in its place, a `SettingRow` with the state
 * `overridden`. Draws nothing without values.
 */
export function FileValuesCard({
  values,
  title,
  lead,
}: {
  /** The values, in the order they are read. */
  values: readonly FileValue[];
  /** "Set in the file" when left out. */
  title?: string | undefined;
  /** The sentence for all values; the general one when left out. */
  lead?: ReactNode;
}) {
  const { t } = useI18n();
  if (values.length === 0) {
    return null;
  }
  return (
    <Card title={title ?? t("common.fileValues.title")} titleAs="h2">
      <p className="file-values__lead">{lead ?? t("common.fileValues.lead")}</p>
      <dl className="file-values">
        {values.map((entry) => {
          const unset = entry.value === null;
          return (
            <div
              key={entry.id}
              id={entry.id}
              className={
                entry.found === true
                  ? "file-values__row file-values__row--found"
                  : "file-values__row"
              }
              tabIndex={-1}
            >
              <dt className="file-values__label">{entry.label}</dt>
              <dd
                className={
                  unset
                    ? "file-values__value file-values__value--unset"
                    : entry.mono === true
                      ? "file-values__value file-values__value--mono"
                      : "file-values__value"
                }
              >
                {unset ? t("common.fileValues.unset") : entry.value}
                {unset || entry.isDefault !== true ? null : (
                  // The space inside the mark: as wide after words as after the code font.
                  <span className="file-values__default">
                    {` ${t("common.fileValues.default")}`}
                  </span>
                )}
              </dd>
              {entry.help === undefined || entry.help === "" ? null : (
                <dd className="file-values__help">{entry.help}</dd>
              )}
              <dd className="file-values__source">
                <code translate="no">{entry.source}</code>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
