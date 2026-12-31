import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useId } from "react";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Field } from "../components/Field";
import { Form } from "../components/Form";
import { FormAlert } from "../components/FormAlert";
import { SettingCard, SettingRow } from "../components/SettingRow";
import { Skeleton } from "../components/Skeleton";
import { LANGUAGES, type MessageKey, type Translate, useI18n } from "../i18n/i18n";
import { regionalExample, regionalFormatOf, useDefaultRegionalFormat } from "../lib/regionalFormat";
import { browserZone, timeZones } from "../lib/timeSettings";
import { showErrorToast, showToast } from "../lib/toasts";
import { useCurrentOrg } from "../org/useOrg";
import { search } from "../shell/homeApi";
import { apiErrorText } from "../shell/shellErrors";
import {
  type Preferences,
  type PreferencesPatch,
  preferencesQuery,
  REGIONAL_FORMATS,
  usePreferenceChange,
  WEEK_STARTS,
} from "./preferences";
import { regionalLabel } from "./regionalLabel";
import { ThemeChoice } from "./ThemeChoice";
import "../features/admin/admin.css";
import "../shell/shellUx.css";
import { Select } from "../components/Select";

const appRoute = getRouteApi("/_app");

/** Dashboards offered as start dashboard; more than this are found through search later. */
const START_CHOICES = 200;

/** What a patch changes, as the patch that takes it back. */
function undoPatch(patch: PreferencesPatch, previous: Preferences): PreferencesPatch {
  const undo: PreferencesPatch = {};
  if (patch.language !== undefined) undo.language = previous.language;
  if (patch.theme !== undefined) undo.theme = previous.theme;
  if (patch.themeLight !== undefined) undo.themeLight = previous.themeLight;
  if (patch.themeDark !== undefined) undo.themeDark = previous.themeDark;
  if (patch.timeZone !== undefined) undo.timeZone = previous.timeZone;
  if (patch.weekStart !== undefined) undo.weekStart = previous.weekStart;
  if (patch.regionalFormat !== undefined) undo.regionalFormat = previous.regionalFormat;
  if (patch.showTips !== undefined) undo.showTips = previous.showTips ? null : false;
  // Seen tips are added, so undoing "show all again" adds the ones seen before.
  if (patch.seenTips !== undefined) undo.seenTips = previous.seenTips;
  if (patch.startDashboard !== undefined) {
    undo.startDashboard =
      previous.startDashboard === null
        ? null
        : {
            orgId: previous.startDashboard.orgId,
            dashboardId: previous.startDashboard.dashboardId,
          };
  }
  return undo;
}

function savedText(t: Translate, patch: PreferencesPatch): string {
  if (patch.language !== undefined) return t("shell.preferences.saved.language");
  if (patch.theme === null && patch.themeLight === null && patch.themeDark === null) {
    return t("shell.preferences.saved.themeDefault");
  }
  if (patch.theme !== undefined) return t("shell.preferences.saved.theme");
  if (patch.themeLight !== undefined) return t("shell.preferences.saved.themeLight");
  if (patch.themeDark !== undefined) return t("shell.preferences.saved.themeDark");
  if (patch.timeZone !== undefined) return t("shell.preferences.saved.timeZone");
  if (patch.weekStart !== undefined) return t("shell.preferences.saved.weekStart");
  if (patch.regionalFormat !== undefined) return t("shell.preferences.saved.regionalFormat");
  if (patch.showTips !== undefined) return t("shell.preferences.saved.showTips");
  if (patch.seenTips !== undefined) return t("shell.preferences.saved.seenTips");
  return t("shell.preferences.saved.startDashboard");
}

/** The person's preferences and the change that applies one at once, with undo in its toast. */
function usePreferencesEditor() {
  const { t } = useI18n();
  const { me } = appRoute.useRouteContext();
  const preferences = useQuery(preferencesQuery(me.id));
  const change = usePreferenceChange(me.id, {
    onSaved: (patch, previous) => {
      showToast({
        message: savedText(t, patch),
        undo: previous === undefined ? undefined : () => change.mutate(undoPatch(patch, previous)),
      });
    },
    onFailed: (error) => showErrorToast(apiErrorText(t, error)),
  });
  return { preferences, change };
}

/** Until the preferences arrived: loading, or why they did not. */
function PreferencesPending({ error }: { error: unknown }) {
  const { t } = useI18n();
  return error === null ? (
    <p className="loading">{t("common.loading")}</p>
  ) : (
    <FormAlert>{apiErrorText(t, error)}</FormAlert>
  );
}

/**
 * Konto > Profil und Sprache, card "Sprache und Region" (board SettingsRedesign2, frame 12): the
 * language, the regional format with the organization's default, the time zone and the first day
 * of the week, each a row of the settings pages. Each choice applies at once and its toast offers
 * to undo it.
 */
export function LanguageRegionCard() {
  const { t, language } = useI18n();
  const { preferences, change } = usePreferencesEditor();
  const regionalDefault = useDefaultRegionalFormat();
  const org = useCurrentOrg();
  const data = preferences.data;
  const busy = change.isPending;
  const apply = (patch: PreferencesPatch) => {
    if (!busy) change.mutate(patch);
  };
  if (data === undefined) {
    // While loading, the rows stand with their titles and a placeholder in place of the
    // control, so the parts of the page below do not move when the choices arrive.
    const rows: [MessageKey, MessageKey | undefined][] = [
      ["shell.preferences.language", "shell.preferences.languageHint"],
      ["shell.preferences.regionalFormat", "shell.preferences.regionalFormatHint"],
      ["shell.preferences.timeZone", "shell.preferences.timeZoneHint"],
      ["shell.preferences.weekStartsOn", undefined],
    ];
    return preferences.isError ? (
      <Card title={t("shell.preferences.languageRegion")} titleAs="h2" padded>
        <PreferencesPending error={preferences.error} />
      </Card>
    ) : (
      <SettingCard title={t("shell.preferences.languageRegion")} aria-busy="true">
        {rows.map(([label, hint]) => (
          <SettingRow
            key={label}
            label={t(label)}
            help={hint === undefined ? undefined : t(hint)}
            width="field"
          >
            {() => <Skeleton lines={1} />}
          </SettingRow>
        ))}
      </SettingCard>
    );
  }
  const defaultLanguage = LANGUAGES.find((l) => l === data.defaults.language);
  const zones = timeZones();
  const zone = data.timeZone;
  if (zone !== null && !zones.includes(zone)) {
    zones.unshift(zone);
  }
  const defaultFormat = regionalLabel(t, language, regionalDefault);
  // Without an own choice the note names the default the option shows by its example; with one,
  // the line for a changed value names it and offers the way back.
  const defaultNow =
    org === undefined
      ? t("shell.preferences.regionalDefaultNow", { format: defaultFormat })
      : t("shell.preferences.regionalDefaultNowOrg", { org: org.name, format: defaultFormat });
  return (
    <SettingCard title={t("shell.preferences.languageRegion")}>
      <SettingRow
        label={t("shell.preferences.language")}
        help={t("shell.preferences.languageHint")}
        width="field"
      >
        <ChoiceSelect
          value={data.language ?? ""}
          busy={busy}
          options={[
            {
              value: "",
              label: t("shell.preferences.default", {
                value: defaultLanguage === undefined ? "" : t(`language.${defaultLanguage}`),
              }),
            },
            ...LANGUAGES.map((l) => ({ value: l, label: t(`language.${l}`), lang: l })),
          ]}
          onChange={(value) => apply({ language: LANGUAGES.find((l) => l === value) ?? null })}
        />
      </SettingRow>
      <SettingRow
        label={t("shell.preferences.regionalFormat")}
        help={t("shell.preferences.regionalFormatHint")}
        note={data.regionalFormat === null ? defaultNow : undefined}
        state={
          data.regionalFormat === null
            ? undefined
            : {
                kind: "changed",
                defaultText: defaultFormat,
                onReset: () => apply({ regionalFormat: null }),
              }
        }
        width="field"
      >
        <ChoiceSelect
          value={data.regionalFormat ?? ""}
          busy={busy}
          options={[
            // The default by its example only: the note below names it, and a select cuts
            // "Default (Browser (12/05/2026, 2:30 PM))".
            {
              value: "",
              label: t("shell.preferences.default", {
                value: regionalExample(language, regionalDefault),
              }),
            },
            ...REGIONAL_FORMATS.map((format) => ({
              value: format,
              label: regionalLabel(t, language, format),
            })),
          ]}
          onChange={(value) => apply({ regionalFormat: regionalFormatOf(value) })}
        />
      </SettingRow>
      <SettingRow
        label={t("shell.preferences.timeZone")}
        help={t("shell.preferences.timeZoneHint")}
        width="field"
      >
        <ChoiceSelect
          value={zone ?? ""}
          busy={busy}
          options={[
            {
              value: "",
              label: t("shell.preferences.timeZoneBrowser", { zone: browserZone() }),
            },
            ...zones.map((name) => ({ value: name, label: name.replaceAll("_", " ") })),
          ]}
          onChange={(value) => apply({ timeZone: value === "" ? null : value })}
        />
      </SettingRow>
      <SettingRow label={t("shell.preferences.weekStartsOn")} width="field">
        <ChoiceSelect
          value={data.weekStart ?? ""}
          busy={busy}
          options={[
            { value: "", label: t("shell.preferences.weekStartDefault") },
            ...WEEK_STARTS.map((day) => ({
              value: day,
              label: t(`shell.preferences.week.${day}`),
            })),
          ]}
          onChange={(value) =>
            apply({ weekStart: WEEK_STARTS.find((day) => day === value) ?? null })
          }
        />
      </SettingRow>
    </SettingCard>
  );
}

/** A choice of a row: the select of the settings width, named by the row. */
function ChoiceSelect({
  value,
  options,
  busy,
  onChange,
}: {
  value: string;
  options: { value: string; label: string; lang?: string }[];
  busy: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      value={value}
      title={options.find((option) => option.value === value)?.label}
      aria-disabled={busy}
      onChange={(next) => {
        if (!busy) onChange(next);
      }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} lang={option.lang}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/**
 * The other personal preferences on the account page (theme, start dashboard, tips), stored on
 * the server for the user, until they get Konto areas of their own (board SettingsRedesign2,
 * frame 12). Each choice applies at once and confirms itself with a notice that offers to undo
 * it (CLAUDE.md).
 */
export function PreferencesSection() {
  const { t } = useI18n();
  const titleId = useId();
  const { preferences, change } = usePreferencesEditor();
  return (
    <section className="admin-section admin-account__section" aria-labelledby={titleId}>
      <div className="admin-section__heading">
        <h2 id={titleId}>{t("shell.preferences.title")}</h2>
        <p className="admin-section__lead">{t("shell.preferences.lead")}</p>
      </div>
      {preferences.data === undefined ? (
        <PreferencesPending error={preferences.isError ? preferences.error : null} />
      ) : (
        <PreferenceFields
          preferences={preferences.data}
          busy={change.isPending}
          onChange={(patch) => change.mutate(patch)}
        />
      )}
    </section>
  );
}

function PreferenceFields({
  preferences,
  busy,
  onChange,
}: {
  preferences: Preferences;
  busy: boolean;
  onChange: (patch: PreferencesPatch) => void;
}) {
  const { t } = useI18n();
  const org = useCurrentOrg();
  const dashboards = useQuery({
    queryKey: ["preferences", "dashboards", org?.id],
    queryFn: ({ signal }) =>
      search(org?.id ?? "", { q: "", kind: "dashboard", limit: START_CHOICES }, signal),
    enabled: org !== undefined,
  });
  const start = preferences.startDashboard;
  const startChoices = (dashboards.data?.items ?? []).map((hit) => ({
    id: hit.id,
    label: [...hit.path, hit.title].join(" / "),
  }));
  if (
    start !== null &&
    start.orgId === org?.id &&
    !startChoices.some((c) => c.id === start.dashboardId)
  ) {
    startChoices.unshift({ id: start.dashboardId, label: start.title });
  }
  startChoices.sort((a, b) => a.label.localeCompare(b.label));

  return (
    <Form className="admin-account__form preferences">
      <ThemeChoice preferences={preferences} busy={busy} onChange={onChange} />
      <Choice
        label={t("shell.preferences.startDashboard")}
        hint={t("shell.preferences.startDashboardHint")}
        value={start !== null && start.orgId === org?.id ? start.dashboardId : ""}
        disabled={busy || org === undefined}
        options={[
          { value: "", label: t("shell.preferences.startPage") },
          ...startChoices.map((choice) => ({ value: choice.id, label: choice.label })),
        ]}
        onChange={(value) =>
          onChange({
            startDashboard:
              value === "" || org === undefined ? null : { orgId: org.id, dashboardId: value },
          })
        }
      />
      <Choice
        label={t("shell.preferences.showTips")}
        hint={t("shell.preferences.showTipsHint")}
        value={preferences.showTips ? "on" : "off"}
        disabled={busy}
        options={[
          { value: "on", label: t("shell.preferences.tipsOn") },
          { value: "off", label: t("shell.preferences.tipsOff") },
        ]}
        onChange={(value) => onChange({ showTips: value === "on" ? null : false })}
      />
      {preferences.showTips && preferences.seenTips.length > 0 ? (
        <div>
          <Button
            size="small"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onChange({ seenTips: null });
            }}
          >
            {t("shell.preferences.resetTips")}
          </Button>
        </div>
      ) : null}
    </Form>
  );
}

function Choice({
  label,
  hint,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  options: { value: string; label: string; lang?: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} hint={hint}>
      <Select
        className="preferences__select"
        value={value}
        aria-disabled={disabled}
        onChange={(next) => {
          if (!disabled) {
            onChange(next);
          }
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} lang={option.lang}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}
