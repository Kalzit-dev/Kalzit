import { useId } from "react";
import { Button } from "../components/Button";
import { PictureTile } from "../components/ChoiceCard";
import { FieldHint } from "../components/Field";
import { RadioGroup } from "../components/Radio";
import { Segmented } from "../features/settings/rows";
import { useI18n } from "../i18n/i18n";
import {
  DARK_VARIANTS,
  type DarkVariant,
  LIGHT_VARIANTS,
  type LightVariant,
  THEMES,
} from "../theme/theme";
import type { Preferences, PreferencesPatch } from "./preferences";
import "../features/settings/settings.css";
import "./themeChoice.css";

/**
 * The theme on the profile page (board Themes, frame 7): the mode, and below it one light and one
 * dark variant, both always kept; the mode says which applies, and each side's note says when, in
 * the words of Darstellung und Marke. Each tile is a small picture drawn
 * with the real tokens of its variant. A value the person never chose shows the server's default;
 * choosing one makes it their own, and "Use the default" lets all three follow the default again.
 */
export function ThemeChoice({
  preferences,
  busy,
  onChange,
}: {
  preferences: Preferences;
  busy: boolean;
  onChange: (patch: PreferencesPatch) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const modeId = useId();
  const { defaults } = preferences;
  const defaultMode = THEMES.find((theme) => theme === defaults.theme) ?? "system";
  const defaultLight = LIGHT_VARIANTS.find((v) => v === defaults.themeLight) ?? "light";
  const defaultDark = DARK_VARIANTS.find((v) => v === defaults.themeDark) ?? "dark";
  const mode = preferences.theme ?? defaultMode;
  const light = preferences.themeLight ?? defaultLight;
  const dark = preferences.themeDark ?? defaultDark;
  const own =
    preferences.theme !== null || preferences.themeLight !== null || preferences.themeDark !== null;
  const change = (patch: PreferencesPatch) => {
    if (!busy) {
      onChange(patch);
    }
  };

  return (
    <fieldset className="theme-choice" aria-labelledby={titleId}>
      <div className="theme-choice__heading">
        <span className="field__label" id={titleId}>
          {t("shell.preferences.theme")}
        </span>
        <FieldHint>{t("shell.preferences.themeLead")}</FieldHint>
      </div>
      <div className="theme-choice__mode">
        <span className="theme-choice__label" id={modeId}>
          {t("theme.mode")}
        </span>
        <Segmented
          labelled={{ "aria-labelledby": modeId }}
          value={mode}
          options={THEMES.map((theme) => ({ value: theme, label: t(`theme.${theme}`) }))}
          onChange={(value) => {
            const theme = THEMES.find((option) => option === value);
            if (theme !== undefined) change({ theme });
          }}
        />
      </div>
      <VariantTiles
        side="light"
        variants={LIGHT_VARIANTS}
        value={light}
        onChange={(variant) => change({ themeLight: variant as LightVariant })}
      />
      <VariantTiles
        side="dark"
        variants={DARK_VARIANTS}
        value={dark}
        onChange={(variant) => change({ themeDark: variant as DarkVariant })}
      />
      {own ? (
        <div>
          <Button
            variant="ghost"
            size="small"
            aria-disabled={busy}
            onClick={() => change({ theme: null, themeLight: null, themeDark: null })}
          >
            {t("shell.preferences.themeDefault", {
              value: [
                t(`theme.${defaultMode}`),
                t(`theme.variant.${defaultLight}`),
                t(`theme.variant.${defaultDark}`),
              ].join(" · "),
            })}
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}

function VariantTiles({
  side,
  variants,
  value,
  onChange,
}: {
  side: "light" | "dark";
  variants: readonly (LightVariant | DarkVariant)[];
  value: string;
  onChange: (variant: string) => void;
}) {
  const { t } = useI18n();
  // The tile's picture names its variant on the side it belongs to, so tokens.css draws it with
  // that variant's tokens in that scheme.
  const sideAttribute = side === "light" ? "data-light" : "data-dark";
  return (
    <RadioGroup
      className="theme-choice__variants"
      label={
        <span className="theme-choice__legend">
          <span className="theme-choice__label">
            {t(side === "light" ? "theme.lightVariant" : "theme.darkVariant")}
          </span>{" "}
          <span className="theme-choice__applies">
            {t(side === "light" ? "theme.appliesNote.light" : "theme.appliesNote.dark")}
          </span>
        </span>
      }
      value={value}
      onChange={onChange}
    >
      {variants.map((variant) => (
        <PictureTile
          key={variant}
          value={variant}
          label={t(`theme.variant.${variant}`)}
          hint={t(`theme.variantHint.${variant}`)}
          picture={
            <span className="variant-tile__preview" {...{ [sideAttribute]: variant }}>
              <span className="variant-tile__rail" />
              <span className="variant-tile__main">
                <span className="variant-tile__card">
                  <span className="variant-tile__line" />
                  <span className="variant-tile__line variant-tile__line--muted" />
                </span>
                <span className="variant-tile__button" />
              </span>
            </span>
          }
        />
      ))}
    </RadioGroup>
  );
}
