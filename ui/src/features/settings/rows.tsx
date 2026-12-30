import { type ReactNode, useId, useRef, useState } from "react";
import {
  ACCENTS,
  checkAccent,
  DENSITIES,
  FONT_SIZES,
  START_PAGES,
} from "../../appearance/contrast";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Dialog } from "../../components/Dialog";
import { Field, FieldError, Input, Textarea } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import {
  type SettingControlProps,
  SettingRow,
  type SettingState,
} from "../../components/SettingRow";
import { Switch } from "../../components/Switch";
import { getLanguage, LANGUAGES, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { REGIONAL_FORMATS } from "../../lib/regionalFormat";
import { WEEK_STARTS } from "../../lib/timeSettings";
import { regionalLabel } from "../../preferences/regionalLabel";
import { DARK_VARIANTS, LIGHT_VARIANTS, THEMES } from "../../theme/theme";
import type { Setting } from "../admin/api";
import { settingText } from "../admin/catalog";
import { formatValue } from "../admin/components/format";
import type { useSettingChanges } from "../admin/components/Settings";
import { rangeLabel } from "../dashboards/rangeLabel";
import { TimeRangePicker } from "../dashboards/TimeRangePicker";
import type { TextRange } from "../dashboards/timeRange";
import { environmentName } from "./environment";
import "../admin/admin.css";
import "./settings.css";

/**
 * The settings of the server's list on the kit's `SettingRow`. Every control applies its value as
 * soon as it is committed (a choice made, a field left or Enter), with an undo notice; a value
 * from kalzit.toml or the environment stays where it is, turned off, and says who holds it.
 */

export type Changes = ReturnType<typeof useSettingChanges>;

export interface Choice {
  value: string | number;
  label: string;
}

const INHERIT = "inherit";

/** Settings whose choices stand side by side: a segmented control, swatches or check boxes. */
const SIDE_BY_SIDE: ReadonlySet<string> = new Set([
  "appearance.default_theme",
  "appearance.default_theme_light",
  "appearance.default_theme_dark",
  "appearance.accent",
  "security.two_factor_required",
  "security.two_factor_methods",
]);

/**
 * Sizes entered in a larger unit than they are stored in: the field shows and takes megabytes,
 * the setting keeps bytes as before.
 */
const UNITS: Readonly<Record<string, { scale: number; unit: string }>> = {
  "graph.max_exploration_bytes": { scale: 1_000_000, unit: "MB" },
  "graph.hold_max_result_bytes": { scale: 1_000_000, unit: "MB" },
  "graph.hold_max_server_bytes": { scale: 1_000_000, unit: "MB" },
};

/** A number as the language writes it (10,000 or 10.000). */
export function numberText(language: string, value: number): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 6 }).format(value);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A number typed as the language writes it; undefined for anything else. Group separators are
 * taken only between groups of exactly three digits after one to three leading digits, the
 * first not 0 ("0,125" in English is no 125), as in 10.000 in German and 10,000 in English, so a separator of the other language ("1.5" in German, "1,5"
 * in English) is no number rather than a number ten times too large. With `integer` there is
 * no decimal part at all (also not "10.000" in English or "10,000" in German, which read as a
 * thousand grouping in the other language) and the number stays a safe integer. A decimal part
 * of exactly three digits after one to three digits ("1.250" in English) reads as the other
 * language's grouping as well and is refused.
 */
export function parseNumber(language: string, text: string, integer = false): number | undefined {
  const parts = new Intl.NumberFormat(language).formatToParts(12345.6);
  const group = parts.find((part) => part.type === "group")?.value ?? ",";
  const decimal = parts.find((part) => part.type === "decimal")?.value ?? ".";
  const spaced = /^[\s\u00a0\u202f]$/.test(group);
  // Languages that group with a space take any space there; elsewhere spaces only around it.
  const trimmed = text.trim();
  const typed = spaced ? trimmed.replace(/[\s\u00a0\u202f]/g, group) : trimmed;
  const g = escaped(group);
  const d = escaped(decimal);
  const match = new RegExp(`^([-+])?([1-9]\\d{0,2}(?:${g}\\d{3})+|\\d+)(?:${d}(\\d+))?$`).exec(
    typed,
  );
  if (match === null) return undefined;
  const [, sign = "", whole = "", fraction] = match;
  if (fraction !== undefined) {
    if (integer) return undefined;
    if (
      !whole.includes(group) &&
      whole.length <= 3 &&
      !whole.startsWith("0") &&
      fraction.length === 3
    ) {
      return undefined;
    }
  }
  const value = Number(
    `${sign}${whole.split(group).join("")}${fraction === undefined ? "" : `.${fraction}`}`,
  );
  if (!Number.isFinite(value)) return undefined;
  if (integer && !Number.isSafeInteger(value)) return undefined;
  return value;
}

/** Settings chosen from a fixed list, with readable names. */
function choicesOf(t: Translate, key: string): Choice[] | undefined {
  switch (key) {
    case "appearance.default_language":
      return LANGUAGES.map((value) => ({ value, label: t(`language.${value}`) }));
    case "appearance.density":
      return DENSITIES.map((value) => ({ value, label: t(`settings.density.${value}`) }));
    case "appearance.font_size":
      return FONT_SIZES.map((value) => ({ value, label: t("settings.fontSize", { size: value }) }));
    case "appearance.start_page":
      return START_PAGES.map((value) => ({ value, label: t(`settings.startPage.${value}`) }));
    case "appearance.week_start":
      return WEEK_STARTS.map((value) => ({ value, label: t(`settings.weekStart.${value}`) }));
    case "appearance.regional_format":
      return [null, ...REGIONAL_FORMATS].map((format) => ({
        value: format ?? "browser",
        label: regionalLabel(t, getLanguage(), format),
      }));
    case "updates.channel":
      return [
        { value: "stable", label: t("admin.updates.channel.stable") },
        { value: "preview", label: t("admin.updates.channel.preview") },
      ];
    // The organization's own setting; it may only be stricter than the server's.
    case "signin.local_password":
      return [
        { value: INHERIT, label: t("settings.inherit") },
        { value: "off", label: t("settings.off") },
      ];
    case "log.format":
      return [
        { value: "text", label: "Text" },
        { value: "json", label: "JSON" },
      ];
    case "log.event_log":
      return [
        { value: "errors", label: t("settings.eventLog.errors") },
        { value: "warnings", label: t("settings.eventLog.warnings") },
        { value: "off", label: t("settings.off") },
      ];
    // Header names, the same in every language.
    case "security.forwarded_headers":
      return [
        { value: "x-forwarded", label: "X-Forwarded-For, -Proto, -Host" },
        { value: "forwarded", label: "Forwarded (RFC 7239)" },
      ];
    case "security.two_factor_required":
      return [
        { value: "off", label: t("security.policy.off") },
        { value: "admins", label: t("security.policy.admins") },
        { value: "everyone", label: t("security.policy.everyone") },
      ];
    case "security.two_factor_methods":
      return [
        { value: "all", label: t("security.policy.methodsAll") },
        { value: "passkey", label: t("security.policy.methodsPasskey") },
        { value: "totp", label: t("security.policy.methodsTotp") },
      ];
    default:
      return undefined;
  }
}

/** The setting is chosen from a list, so its control never shows a value that does not apply. */
function hasChoices(t: Translate, key: string, choices: readonly Choice[] | undefined): boolean {
  return (
    key === "appearance.time_zone" || choices !== undefined || choicesOf(t, key) !== undefined
  );
}

let zoneList: string[] | undefined;
function timeZones(): string[] {
  if (zoneList === undefined) {
    try {
      zoneList = Intl.supportedValuesOf("timeZone");
    } catch {
      zoneList = ["UTC"];
    }
  }
  return zoneList;
}

function isTextRange(value: unknown): value is TextRange {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { from?: unknown }).from === "string" &&
    typeof (value as { to?: unknown }).to === "string"
  );
}

/** A value as the read-only row shows it. */
export function shownValue(
  t: Translate,
  key: string,
  value: unknown,
  extra: { language: string; timeZone: string | null },
): string {
  if (value === INHERIT) {
    return t("settings.inherit");
  }
  if (value === null || value === "") {
    return t("settings.notSet");
  }
  if (typeof value === "boolean") {
    return t(value ? "settings.on" : "settings.off");
  }
  if (key === "appearance.default_theme" && typeof value === "string") {
    return THEMES.some((theme) => theme === value)
      ? t(`theme.${value as (typeof THEMES)[number]}`)
      : value;
  }
  if (key === "appearance.default_theme_light" && typeof value === "string") {
    return LIGHT_VARIANTS.some((variant) => variant === value)
      ? t(`theme.variant.${value as (typeof LIGHT_VARIANTS)[number]}`)
      : value;
  }
  if (key === "appearance.default_theme_dark" && typeof value === "string") {
    return DARK_VARIANTS.some((variant) => variant === value)
      ? t(`theme.variant.${value as (typeof DARK_VARIANTS)[number]}`)
      : value;
  }
  if (key === "appearance.accent" && typeof value === "string") {
    return (ACCENTS as readonly string[]).includes(value)
      ? t(`settings.accent.${value as (typeof ACCENTS)[number]}`)
      : value;
  }
  if (key === "appearance.time_zone" && value === "browser") {
    return t("settings.browserZone");
  }
  const choice = choicesOf(t, key)?.find((c) => c.value === value);
  if (choice !== undefined) {
    return choice.label;
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? t("settings.notSet") : value.join(", ");
  }
  if (isTextRange(value)) {
    return rangeLabel(t, extra.language as "de" | "en", value, extra.timeZone);
  }
  if (typeof value === "number") {
    const unit = UNITS[key];
    return unit === undefined
      ? numberText(extra.language, value)
      : `${numberText(extra.language, value / unit.scale)} ${unit.unit}`;
  }
  return typeof value === "string" ? value : formatValue(value);
}

/** The sentence under a locked value that says where it is set; undefined when it is not locked. */
export function lockHint(
  t: Translate,
  setting: Pick<Setting, "source" | "editable">,
): string | undefined {
  if (setting.source === "file") {
    return t("settings.lockHint.file");
  }
  if (setting.source === "env") {
    return t("settings.lockHint.env");
  }
  return setting.editable ? undefined : t("settings.lockHint.config");
}

/** The width a setting's control takes in its card; a switch or a few choices keep their own. */
function controlWidth(t: Translate, setting: Setting, choices?: readonly Choice[]) {
  const { key, value } = setting;
  if (SIDE_BY_SIDE.has(key) || typeof value === "boolean" || isTextRange(value)) {
    return undefined;
  }
  if (key === "appearance.time_zone" || (choices ?? choicesOf(t, key)) !== undefined) {
    return "field" as const;
  }
  return typeof value === "number" || setting.integer === true
    ? ("number" as const)
    : ("field" as const);
}

/**
 * What the line under a setting says (board SettingsRedesign2, frame 6): who holds a value that
 * cannot be changed here, or that the value differs from the default, with the way back.
 */
export function settingState(
  t: Translate,
  setting: Setting,
  changes: Changes,
  shown: (value: unknown) => string,
): SettingState | undefined {
  if (lockHint(t, setting) !== undefined) {
    return {
      kind: "overridden",
      source: setting.source === "env" ? environmentName(setting.key) : "kalzit.toml",
    };
  }
  if (
    setting.source !== "database" ||
    JSON.stringify(setting.value) === JSON.stringify(setting.default)
  ) {
    return undefined;
  }
  return {
    kind: "changed",
    defaultText: shown(setting.default),
    onReset: () => changes.reset(setting),
  };
}

/**
 * A row of a form with Save on the settings pages, until those forms stand on the kit's fields
 * (board SettingsRedesign2, D6). A setting that applies at once is a `RegistrySettingRow`.
 */
export function RowFrame({
  id,
  title,
  titleId,
  description,
  note,
  badge,
  lock,
  error,
  errorId,
  children,
  found,
}: {
  id: string;
  title: ReactNode;
  titleId: string;
  description: ReactNode;
  /** A line below the description that is not part of the setting, e.g. who it does not reach. */
  note?: ReactNode;
  badge?: string | undefined;
  /** Where a locked value is set (lockHint), with a lock icon. */
  lock?: string | undefined;
  error?: string | undefined;
  errorId?: string;
  children: ReactNode;
  found: boolean;
}) {
  return (
    <div
      id={id}
      className={found ? "settings-row settings-row--found" : "settings-row"}
      tabIndex={-1}
    >
      <div className="settings-row__text">
        <h3 className="settings-row__title" id={titleId}>
          {title}
        </h3>
        {description === null || description === "" ? null : (
          <p className="settings-row__description" id={`${titleId}-description`}>
            {description}
          </p>
        )}
        {note === undefined ? null : <div className="settings-row__note">{note}</div>}
        {badge === undefined ? null : <span className="settings-badge">{badge}</span>}
        {lock === undefined ? null : (
          <p className="settings-lock" id={`${titleId}-lock`}>
            <Icon name="lock" />
            {lock}
          </p>
        )}
        {error === undefined ? null : (
          <FieldError id={errorId} announce={false}>
            {error}
          </FieldError>
        )}
      </div>
      <div className="settings-row__control">{children}</div>
    </div>
  );
}

/** One setting of the server's list, drawn by its type, that applies as soon as it is committed. */
export function RegistrySettingRow({
  setting,
  rowId,
  changes,
  canWrite,
  inheritable,
  found,
  description,
  note,
  choices,
}: {
  setting: Setting;
  rowId: string;
  changes: Changes;
  /** False shows the values as text; the card says once why (`settings.readOnly`). */
  canWrite: boolean;
  /** An organization's override: offers "Like the server". */
  inheritable: boolean;
  found: boolean;
  /** Overrides the catalog's description. */
  description?: string;
  note?: ReactNode;
  /** Choices the page knows, for a setting chosen from data (a provider). */
  choices?: Choice[] | undefined;
}) {
  const { t, language, timeZone } = useI18n();
  const text = settingText(t, setting);
  const locked = lockHint(t, setting) !== undefined;
  const readOnly = !locked && !canWrite;
  // What was typed and is no value at all; it goes with the value or the language it was about.
  const [typed, setTyped] = useState<{ text: string; value: unknown; language: string } | null>(
    null,
  );
  // Counts the discarded drafts: the field then shows the stored value again.
  const [discarded, setDiscarded] = useState(0);
  const problem =
    typed !== null && typed.value === setting.value && typed.language === language
      ? typed.text
      : undefined;
  const rejected = changes.rejected?.key === setting.key ? changes.rejected.message : undefined;
  const error = problem ?? rejected;
  const shown = (value: unknown) => {
    const known = choices?.find((choice) => choice.value === value)?.label;
    return known ?? shownValue(t, setting.key, value, { language, timeZone });
  };
  const width = controlWidth(t, setting, choices);
  // A field keeps what was typed; a switch or a list already shows the value that applies.
  const drafts = width !== undefined && !hasChoices(t, setting.key, choices);
  return (
    <SettingRow
      id={rowId}
      label={text.label ?? <code translate="no">{setting.key}</code>}
      help={description ?? text.description}
      note={note}
      state={readOnly ? undefined : settingState(t, setting, changes, shown)}
      error={error}
      inEffect={error === undefined || !drafts ? undefined : shown(setting.value)}
      onDiscard={() => {
        setTyped(null);
        setDiscarded((count) => count + 1);
        changes.dismiss();
      }}
      width={readOnly ? undefined : width}
      found={found}
    >
      {(labelled) => {
        if (readOnly) {
          const value = shown(setting.value);
          // Addresses, paths and numbers in the code font; words ("not set", "On") in the text font.
          const raw =
            value === String(setting.value) ||
            typeof setting.value === "number" ||
            (Array.isArray(setting.value) && setting.value.length > 0);
          return (
            <output
              className={raw ? "settings-value settings-value--code" : "settings-value"}
              aria-labelledby={labelled["aria-labelledby"]}
            >
              {value}
            </output>
          );
        }
        const control = (
          <Control
            setting={setting}
            inheritable={inheritable}
            pending={!locked && changes.pending}
            labelled={labelled}
            discarded={discarded}
            onProblem={(text) =>
              setTyped(text === undefined ? null : { text, value: setting.value, language })
            }
            onCommit={(value) => {
              if (!locked) {
                changes.apply(setting, value);
              }
            }}
            choices={choices}
          />
        );
        // Set in kalzit.toml or the environment: the control as it would be, turned off, so the
        // value reads the same as everywhere else and there is nothing to undo.
        return locked ? <LockedControl>{control}</LockedControl> : control;
      }}
    </SettingRow>
  );
}

/**
 * Turns off every control inside at once (a disabled fieldset disables its inputs, selects and
 * buttons natively, those of a picker included), for a value set in kalzit.toml or the
 * environment.
 */
export function LockedControl({ children }: { children: ReactNode }) {
  return (
    <fieldset className="settings-locked" disabled>
      {children}
    </fieldset>
  );
}

/** The label of the chosen option, as the select's title: a long value cut off stays readable. */
export function choiceTitle(choices: readonly Choice[], value: unknown): string | undefined {
  return choices.find((choice) => String(choice.value) === String(value))?.label;
}

interface ControlProps {
  setting: Setting;
  inheritable: boolean;
  pending: boolean;
  labelled: SettingControlProps;
  /** Goes up when the draft of a field is to give way to the stored value. */
  discarded: number;
  /** What was typed is no value; the row says so. */
  onProblem: (text: string | undefined) => void;
  onCommit: (value: unknown) => void;
  /** Choices the page knows (the providers for a function), in place of a fixed list. */
  choices?: Choice[] | undefined;
}

function Control(props: ControlProps) {
  const { t } = useI18n();
  const { setting, inheritable, pending, labelled, onCommit } = props;
  const { key, value } = setting;
  // A change while another save is on its way is queued (useSettingChanges), not dropped.
  const guard = (next: unknown) => onCommit(next);

  if (key === "appearance.default_theme") {
    return (
      <Segmented
        labelled={labelled}
        value={String(value)}
        options={(["light", "dark", "system", "contrast"] as const).map((theme) => ({
          value: theme,
          label: t(`theme.${theme}`),
        }))}
        onChange={guard}
      />
    );
  }
  // The variants each side shows (board Themes, frame 7), for everyone without a choice of
  // their own.
  if (key === "appearance.default_theme_light" || key === "appearance.default_theme_dark") {
    const variants = key === "appearance.default_theme_light" ? LIGHT_VARIANTS : DARK_VARIANTS;
    return (
      <Segmented
        labelled={labelled}
        value={String(value)}
        options={variants.map((variant) => ({
          value: variant,
          label: t(`theme.variant.${variant}`),
        }))}
        onChange={guard}
      />
    );
  }
  // The allowed methods as two boxes (board Identity, frame 5G); the last ticked one stays, so
  // there is always a method to set up.
  if (key === "security.two_factor_methods" && !inheritable) {
    const current = String(value);
    const passkey = current === "all" || current === "passkey";
    const totp = current === "all" || current === "totp";
    const next = (withPasskey: boolean, withTotp: boolean) =>
      withPasskey && withTotp ? "all" : withPasskey ? "passkey" : "totp";
    return (
      <fieldset className="settings-checks" {...labelled}>
        <Checkbox
          label={t("security.policy.methodPasskeys")}
          checked={passkey}
          disabled={passkey && !totp}
          onChange={(event) => guard(next(event.currentTarget.checked, totp))}
        />
        <Checkbox
          label={t("security.policy.methodTotp")}
          checked={totp}
          disabled={totp && !passkey}
          onChange={(event) => guard(next(passkey, event.currentTarget.checked))}
        />
      </fieldset>
    );
  }
  // The second factor's rules, as the board shows them: a few words side by side. An
  // organization cannot turn the server's rule off, only follow it or be stricter.
  if (key === "security.two_factor_required" || key === "security.two_factor_methods") {
    const options = (choicesOf(t, key) ?? [])
      .filter((choice) => !(inheritable && choice.value === "off"))
      .map((choice) => ({ value: String(choice.value), label: choice.label }));
    return (
      <Segmented
        labelled={labelled}
        value={String(value)}
        options={
          inheritable
            ? [{ value: INHERIT, label: t("security.policy.inherit") }, ...options]
            : options
        }
        onChange={guard}
      />
    );
  }
  if (key === "appearance.accent") {
    return (
      <AccentPicker
        value={String(value)}
        inheritable={inheritable}
        labelled={labelled}
        onChange={guard}
      />
    );
  }
  if (key === "appearance.time_zone") {
    const zones = timeZones();
    const current = String(value);
    return (
      <Select
        value={current}
        title={
          current === INHERIT
            ? t("settings.inherit")
            : current === "browser"
              ? t("settings.browserZone")
              : current
        }
        aria-disabled={pending}
        {...labelled}
        onChange={(next) => guard(next)}
      >
        {inheritable ? <option value={INHERIT}>{t("settings.inherit")}</option> : null}
        <option value="browser">{t("settings.browserZone")}</option>
        {current !== INHERIT && current !== "browser" && !zones.includes(current) ? (
          <option value={current}>{current}</option>
        ) : null}
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone}
          </option>
        ))}
      </Select>
    );
  }
  const choices = props.choices ?? choicesOf(t, key);
  if (choices !== undefined) {
    const numeric = typeof choices[0]?.value === "number";
    return (
      <Select
        value={String(value)}
        title={value === INHERIT ? t("settings.inherit") : choiceTitle(choices, value)}
        aria-disabled={pending}
        {...labelled}
        onChange={(next) => {
          const raw = next;
          guard(raw === INHERIT || !numeric ? raw : Number(raw));
        }}
      >
        {inheritable ? <option value={INHERIT}>{t("settings.inherit")}</option> : null}
        {choices.map((choice) => (
          <option key={choice.value} value={String(choice.value)}>
            {choice.label}
          </option>
        ))}
      </Select>
    );
  }
  if (isTextRange(value)) {
    return (
      <TimeRangePicker
        value={value}
        name={settingText(t, setting).label ?? key}
        onChange={(range) => guard({ from: range.from, to: range.to })}
      />
    );
  }
  if (typeof value === "boolean") {
    return (
      <Switch
        checked={value}
        aria-disabled={pending}
        {...labelled}
        onChange={(event) => guard(event.currentTarget.checked)}
      />
    );
  }
  if (Array.isArray(value)) {
    return <ListField {...props} />;
  }
  return <TextField {...props} />;
}

function TextField({
  setting,
  inheritable,
  pending,
  labelled,
  discarded,
  onProblem,
  onCommit,
}: ControlProps) {
  const { t, language } = useI18n();
  // A number by the setting's type: also while an organization's value inherits the server's.
  const numeric = typeof setting.value === "number" || setting.integer === true;
  const unit = UNITS[setting.key];
  // Whole numbers take no fractions; a size in a larger unit does (0,5 MB), kept as whole bytes.
  const integer = setting.integer === true && unit === undefined;
  // A number that may take the server's value again: an empty field says so in its placeholder.
  const inherits = numeric && (inheritable || setting.default === INHERIT);
  // Numbers as the language writes them, sizes in their unit (megabytes, kept as bytes); the
  // server's value as an empty field, not the bare word "inherit".
  const textOf = (value: unknown): string =>
    typeof value === "number"
      ? numberText(language, unit === undefined ? value : value / unit.scale)
      : inherits && value === INHERIT
        ? ""
        : String(value ?? "");
  const [draft, setDraft] = useState(() => textOf(setting.value));
  const [shown, setShown] = useState(setting.value);
  const [shownIn, setShownIn] = useState(language);
  const [seen, setSeen] = useState(discarded);
  // A new value or a new language: the field shows the value as that language writes it, so a
  // draft in the old language's separators is never read in the new one. A discarded draft too.
  if (shown !== setting.value || shownIn !== language || seen !== discarded) {
    setShown(setting.value);
    setShownIn(language);
    setSeen(discarded);
    setDraft(textOf(setting.value));
  }
  const committed = useRef<string | null>(null);
  function commit() {
    // What the field shows for the stored value is that value, also where it would not read
    // back as typed (1,234,000 bytes shows as "1.234" MB): nothing to check or send.
    if (draft === textOf(setting.value)) {
      onProblem(undefined);
      return;
    }
    let next: unknown = draft;
    // An organization's value goes back to the server's when emptied (or with "inherit") where it
    // inherits by default.
    const inherit =
      (draft.trim() === INHERIT || (numeric && draft.trim() === "")) &&
      (inheritable || setting.default === INHERIT);
    if (numeric && !inherit) {
      const number = parseNumber(language, draft, integer);
      if (number === undefined) {
        onProblem(t("admin.settings.invalidNumber"));
        return;
      }
      next = unit === undefined ? number : Math.round(number * unit.scale);
    } else if (numeric) {
      next = INHERIT;
    }
    onProblem(undefined);
    const textValue = JSON.stringify(next);
    if (textValue !== JSON.stringify(setting.value) && committed.current !== textValue) {
      committed.current = textValue;
      onCommit(next);
    }
  }
  const input = (
    <Input
      type="text"
      inputMode={integer ? "numeric" : numeric ? "decimal" : undefined}
      value={draft}
      placeholder={inherits ? t("settings.inherit") : undefined}
      readOnly={pending}
      {...labelled}
      onChange={(event) => {
        committed.current = null;
        setDraft(event.currentTarget.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          commit();
        }
      }}
    />
  );
  return unit === undefined ? (
    input
  ) : (
    <span className="settings-unit">
      {input}
      <span className="settings-unit__name">{unit.unit}</span>
    </span>
  );
}

/** A list of texts (folders, hosts), one per line. */
function ListField({ setting, pending, labelled, discarded, onCommit }: ControlProps) {
  const { t } = useI18n();
  const items = Array.isArray(setting.value) ? (setting.value as unknown[]).map(String) : [];
  const [draft, setDraft] = useState(items.join("\n"));
  const [shown, setShown] = useState(setting.value);
  const [seen, setSeen] = useState(discarded);
  if (shown !== setting.value || seen !== discarded) {
    setShown(setting.value);
    setSeen(discarded);
    setDraft(items.join("\n"));
  }
  function commit() {
    const next = draft
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (JSON.stringify(next) !== JSON.stringify(items)) {
      onCommit(next);
    }
  }
  return (
    <>
      <Textarea
        mono
        value={draft}
        readOnly={pending}
        rows={Math.min(6, Math.max(2, items.length + 1))}
        {...labelled}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
      />
      <span className="settings-hint">{t("settings.listHint")}</span>
    </>
  );
}

/**
 * A settings choice of a few values, the kit's `SegmentedControl` in a cell of its own: the
 * control measures the room of its parent to turn into a list when its row does not fit, and the
 * cell keeps a label or a hint beside it out of that room.
 */
export function Segmented({
  labelled,
  value,
  options,
  onChange,
  disabled = false,
}: {
  labelled: SettingControlProps;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  /** A value that cannot be changed here (set in kalzit.toml): shown, but not chosen. */
  disabled?: boolean;
}) {
  return (
    <div className="settings-segmented">
      <SegmentedControl
        labelledBy={labelled["aria-labelledby"]}
        aria-describedby={labelled["aria-describedby"]}
        aria-invalid={labelled["aria-invalid"]}
        value={value}
        options={options}
        onChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}

function formatRatio(language: string, ratio: number): string {
  return new Intl.NumberFormat(language, {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(Math.floor(ratio * 10) / 10);
}

export function contrastText(t: Translate, language: string, hex: string, key: MessageKey): string {
  const check = checkAccent(hex);
  if (check === null) {
    return "";
  }
  return t(key, {
    dark: formatRatio(language, check.onDark),
    light: formatRatio(language, check.onLight),
    label: formatRatio(language, check.label),
  });
}

/** Swatches of the vetted accents, "Like the server" for organizations, and a custom color. */
function AccentPicker({
  value,
  inheritable,
  labelled,
  onChange,
}: {
  value: string;
  inheritable: boolean;
  labelled: { "aria-labelledby": string };
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [customOpen, setCustomOpen] = useState(false);
  const custom = value !== INHERIT && !(ACCENTS as readonly string[]).includes(value);
  const swatches: { value: string; label: string }[] = [
    ...(inheritable ? [{ value: INHERIT, label: t("settings.accent.inheritSwatch") }] : []),
    ...ACCENTS.map((accent) => ({ value: accent, label: t(`settings.accent.${accent}`) })),
  ];
  return (
    <div className="settings-accent">
      <div
        className="settings-swatches"
        role="radiogroup"
        aria-labelledby={labelled["aria-labelledby"]}
      >
        {swatches.map((swatch) => {
          const checked = swatch.value === value;
          return (
            // biome-ignore lint/a11y/useSemanticElements: radio buttons as buttons, so a choice applies at once
            <button
              key={swatch.value}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={swatch.label}
              title={swatch.label}
              className={
                swatch.value === INHERIT
                  ? "settings-swatch settings-swatch--inherit"
                  : "settings-swatch"
              }
              data-accent={swatch.value === INHERIT ? undefined : swatch.value}
              onClick={() => {
                if (!checked) {
                  onChange(swatch.value);
                }
              }}
            >
              {checked ? <Icon name="check" /> : null}
            </button>
          );
        })}
        <Button
          size="small"
          className="settings-custom-color"
          role="radio"
          aria-checked={custom}
          onClick={() => setCustomOpen(true)}
        >
          {custom ? (
            <span
              className="settings-custom-color__chip"
              data-accent="custom"
              ref={(element) => element?.style.setProperty("--accent-custom", value)}
            />
          ) : null}
          {custom ? value : t("settings.accent.custom")}
        </Button>
      </div>
      {customOpen ? (
        <CustomAccentDialog
          initial={custom ? value : "#2563eb"}
          onClose={() => setCustomOpen(false)}
          onApply={(hex) => {
            setCustomOpen(false);
            onChange(hex);
          }}
        />
      ) : null}
    </div>
  );
}

function CustomAccentDialog({
  initial,
  onClose,
  onApply,
}: {
  initial: string;
  onClose: () => void;
  onApply: (hex: string) => void;
}) {
  const { t, language } = useI18n();
  const id = useId();
  const [hex, setHex] = useState(initial);
  const normalized = /^#?[0-9a-fA-F]{6}$/.test(hex.trim())
    ? `#${hex.trim().replace(/^#/, "").toLowerCase()}`
    : null;
  const check = normalized === null ? null : checkAccent(normalized);
  const problem =
    normalized === null
      ? t("settings.accent.invalidHex")
      : check?.passes === false
        ? t("settings.accent.tooLow")
        : undefined;
  return (
    <Dialog
      open
      title={t("settings.accent.customTitle")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("settings.transfer.cancel")}</Button>
          <Button
            variant="primary"
            aria-disabled={problem !== undefined}
            onClick={() => {
              if (problem === undefined && normalized !== null) {
                onApply(normalized);
              }
            }}
          >
            {t("settings.accent.apply")}
          </Button>
        </>
      }
    >
      <p>{t("settings.accent.customLead")}</p>
      <div className="settings-custom">
        <Field id={`${id}-picker`} label={t("settings.accent.picker")}>
          <input
            id={`${id}-picker`}
            type="color"
            className="settings-color-input"
            value={normalized ?? "#000000"}
            onChange={(event) => setHex(event.currentTarget.value)}
          />
        </Field>
        <Field id={`${id}-hex`} label={t("settings.accent.hex")}>
          <Input
            mono
            value={hex}
            spellCheck={false}
            aria-invalid={problem === undefined ? undefined : true}
            aria-describedby={`${id}-contrast`}
            onChange={(event) => setHex(event.currentTarget.value)}
          />
        </Field>
      </div>
      <p id={`${id}-contrast`} className="settings-hint" role="status">
        {normalized === null
          ? ""
          : contrastText(t, language, normalized, "settings.accent.contrast")}
        {problem === undefined ? null : <span className="field__error"> {problem}</span>}
      </p>
    </Dialog>
  );
}
