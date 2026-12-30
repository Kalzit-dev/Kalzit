import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ColorInput, type ColorStatus, type TypedColor } from "../../components/ColorInput";
import { SwatchGroup } from "../../components/SwatchGroup";
import { useI18n } from "../../i18n/i18n";
import { useOptionShown } from "../optionFilter";
import { useThemeVersion } from "../useThemeVersion";
import { contrastRatio, MIN_MARK_CONTRAST } from "./contrast";
import { type ColorValue, type HexColor, isHexColor, TONES, type Tone } from "./fieldConfig";
import { Swatch } from "./Legend";
import { toneLabel } from "./toneLabel";
import "../viz.css";

/**
 * A colour picked from the theme's tones as swatches, or a free colour (`#rrggbb`, typed as
 * `#rgb` too) typed or picked next to them; every panel draws both. A free colour stays the same
 * in every theme, so its contrast is checked against the panel surface in the light and in the
 * dark scheme.
 */
export function ColorField({
  label,
  value,
  onChange,
  optional = false,
  compact = false,
}: {
  label: string;
  value: ColorValue | undefined;
  onChange: (color: ColorValue | undefined) => void;
  /** Offer "none", which leaves the colour to the scheme or palette. */
  optional?: boolean;
  /** Smaller swatches, for rows such as threshold steps. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const free = isHexColor(value);
  const [customOpen, setCustomOpen] = useState(free);
  // A value changed elsewhere (undo, reset) opens or closes the custom colour with it.
  useEffect(() => {
    setCustomOpen(free);
  }, [free]);
  const shown = useOptionShown(label, value);
  const choose = (next: ColorValue | undefined) => {
    setCustomOpen(false);
    onChange(next);
  };
  if (!shown) {
    return null;
  }
  // The colours by their option in the group: "none", a tone, or "custom" for a free one.
  const chip = (className: string, freeColor: string | null = null) => (
    <Swatch className={`color-field__chip ${className}`} freeColor={freeColor} />
  );
  return (
    <SwatchGroup<Tone | "none" | "custom">
      label={label}
      data-option=""
      compact={compact}
      value={free || customOpen ? "custom" : (value ?? "none")}
      onChange={(next) => {
        if (next === "custom") {
          setCustomOpen(true);
        } else {
          choose(next === "none" ? undefined : next);
        }
      }}
      options={[
        ...(optional
          ? [
              {
                value: "none" as const,
                label: t("panels.tone.none"),
                swatch: chip("color-field__none"),
              },
            ]
          : []),
        ...TONES.map((tone) => ({
          value: tone,
          label: toneLabel(t, tone),
          swatch: chip(`tone--${tone}`),
        })),
        {
          value: "custom",
          label: t("panels.color.custom"),
          swatch: free ? chip("series-free", value) : chip("color-field__add"),
          icon: free ? undefined : "plus",
        },
      ]}
    >
      {free || customOpen ? (
        <FreeColorInput value={free ? value : undefined} onChange={(hex) => onChange(hex)} />
      ) : null}
    </SwatchGroup>
  );
}

/** Reads the panel surface colour in the light and in the dark scheme, through two probes. */
function useSurfaces(): {
  probes: RefObject<HTMLSpanElement | null>[];
  surfaces: { light: string; dark: string };
} {
  const light = useRef<HTMLSpanElement>(null);
  const dark = useRef<HTMLSpanElement>(null);
  const [surfaces, setSurfaces] = useState({ light: "", dark: "" });
  const theme = useThemeVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `theme` stands for the theme the probes resolve in
  useLayoutEffect(() => {
    const read = (el: HTMLSpanElement | null) => (el === null ? "" : getComputedStyle(el).color);
    setSurfaces({ light: read(light.current), dark: read(dark.current) });
  }, [theme]);
  return { probes: [light, dark], surfaces };
}

/**
 * The free colour: the kit's `ColorInput` with the contrast against the panel surface under it.
 * Only a full colour is passed on; it is stored as `#rrggbb`.
 */
export function FreeColorInput({
  value,
  onChange,
}: {
  value: HexColor | undefined;
  onChange: (hex: HexColor) => void;
}) {
  const { t, language } = useI18n();
  const { probes, surfaces } = useSurfaces();
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const status = ({ color, invalid }: TypedColor): ColorStatus => {
    const ratio = (surface: string) =>
      color === null || surface === "" ? null : contrastRatio(color, surface);
    const light = ratio(surfaces.light);
    const dark = ratio(surfaces.dark);
    const low =
      (light !== null && light < MIN_MARK_CONTRAST) || (dark !== null && dark < MIN_MARK_CONTRAST);
    return {
      problem: invalid || low,
      text: invalid
        ? t("panels.color.hexInvalid")
        : light === null || dark === null
          ? t("panels.color.hexHint")
          : t(low ? "panels.color.contrastLow" : "panels.color.contrastOk", {
              light: format.format(light),
              dark: format.format(dark),
            }),
    };
  };
  return (
    <div>
      <span className="color-field__probe color-field__probe--light" ref={probes[0]} />
      <span className="color-field__probe color-field__probe--dark" ref={probes[1]} />
      <ColorInput
        value={value}
        onChange={(hex) => {
          if (hex !== null) {
            onChange(hex);
          }
        }}
        pickerLabel={t("panels.color.picker")}
        hexLabel={t("panels.color.hex")}
        status={status}
      />
    </div>
  );
}
