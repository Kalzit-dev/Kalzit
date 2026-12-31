import {
  FORM_SIDES,
  LOGO_POSITIONS,
  LOGO_SIZES,
  SIGN_IN_LAYOUTS,
} from "../../../appearance/signInDesign";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { SettingCard } from "../../../components/SettingRow";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { type PageContext, PageRow } from "./page";

/** "Aufbau": where the form stands, what the picture does, how large the mark is and where. */
export function LayoutGroup({ page }: { page: PageContext }) {
  const { t } = useI18n();
  const split = page.byKey.get("signin.layout")?.value === "split";
  const centered = page.byKey.get("signin.form_side")?.value === "center";
  return (
    <SettingCard>
      <ChoiceRow
        page={page}
        name="signin.form_side"
        options={FORM_SIDES}
        label={(value) => `settings.signInPage.side.${value}`}
        blocked={split ? "center" : undefined}
        note={split ? t("settings.signInPage.side.centerBlocked") : undefined}
      />
      <ChoiceRow
        page={page}
        name="signin.layout"
        options={SIGN_IN_LAYOUTS}
        label={(value) => `settings.signInPage.layout.${value}`}
        blocked={centered ? "split" : undefined}
        note={centered ? t("settings.signInPage.layout.splitBlocked") : undefined}
      />
      <ChoiceRow
        page={page}
        name="signin.logo_size"
        options={LOGO_SIZES}
        label={(value) => `settings.signInPage.logoSize.${value}`}
      />
      <ChoiceRow
        page={page}
        name="signin.logo_position"
        options={LOGO_POSITIONS}
        label={(value) => `settings.signInPage.logoPosition.${value}`}
      />
    </SettingCard>
  );
}

function ChoiceRow<V extends string>({
  page,
  name,
  options,
  label,
  blocked,
  note,
}: {
  page: PageContext;
  name: string;
  options: readonly V[];
  label: (value: V) => MessageKey;
  /** The choice that does not go with another setting; `note` says why. */
  blocked?: V | undefined;
  note?: string | undefined;
}) {
  const { t } = useI18n();
  const words = (value: unknown) => {
    const known = options.find((option) => option === value);
    return known === undefined ? String(value) : t(label(known));
  };
  return (
    <PageRow page={page} name={name} shown={words} note={note}>
      {(setting, locked) => {
        const value = options.find((option) => option === setting.value) ?? options[0];
        return value === undefined ? null : (
          <SegmentedControl<V>
            value={value}
            disabled={locked}
            options={options.map((option) => ({
              value: option,
              label: t(label(option)),
              disabled: option === blocked,
            }))}
            onChange={(next) => void page.save(name, [{ setting, value: next }])}
          />
        );
      }}
    </PageRow>
  );
}
