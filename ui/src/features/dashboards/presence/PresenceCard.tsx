import { SettingCard } from "../../../components/SettingRow";
import { useI18n } from "../../../i18n/i18n";
import { useTogether } from "../../../org/useTogether";
import { ShowMeRow } from "./ShowMe";

/** Konto > Profil, "Anwesenheit" (board Together092, frame 1); only where presence is on. */
export function PresenceCard() {
  const { t } = useI18n();
  const { presence } = useTogether();
  return presence ? (
    <SettingCard title={t("presence.account.title")} lead={t("presence.account.lead")}>
      <ShowMeRow label={t("presence.account.show")} help={t("presence.account.showHint")} />
    </SettingCard>
  ) : null;
}
