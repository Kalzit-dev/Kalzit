import { useState } from "react";
import { Button } from "../../../components/Button";
import { ChoiceCard } from "../../../components/ChoiceCard";
import { Dialog } from "../../../components/Dialog";
import { RadioGroup } from "../../../components/Radio";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import "../admin.css";
import "./sso.css";

export type ProviderKind = "oidc" | "saml" | "ldap";

const KINDS: { kind: ProviderKind; mark: string; label: MessageKey; hint: MessageKey }[] = [
  { kind: "oidc", mark: "OI", label: "sso.kind.oidc", hint: "sso.kindChoice.oidcHint" },
  { kind: "saml", mark: "SA", label: "sso.kind.saml", hint: "sso.kindChoice.samlHint" },
  { kind: "ldap", mark: "LD", label: "sso.kindChoice.ldap", hint: "sso.kindChoice.ldapHint" },
];

/**
 * "Add provider" (board frame 5B): first the kind, then the form with its dependent fields.
 * "Continue" or a double click opens the form of the chosen kind.
 */
export function KindDialog({
  onClose,
  onChoose,
}: {
  onClose: () => void;
  onChoose: (kind: ProviderKind) => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<ProviderKind>("oidc");

  return (
    <Dialog
      open
      title={t("sso.kindChoice.title")}
      onClose={onClose}
      footer={
        <div className="sso-dialog__footer">
          <span className="sso-dialog__spacer" />
          <Button onClick={onClose}>{t("admin.common.cancel")}</Button>
          <Button variant="primary" onClick={() => onChoose(kind)}>
            {t("sso.kindChoice.continue")}
          </Button>
        </div>
      }
    >
      <RadioGroup label={t("sso.kindChoice.label")} value={kind} onChange={setKind}>
        {KINDS.map((choice) => (
          <ChoiceCard
            key={choice.kind}
            value={choice.kind}
            label={t(choice.label)}
            description={t(choice.hint)}
            mark={<span className="sso-mark">{choice.mark}</span>}
            onConfirm={() => onChoose(choice.kind)}
          />
        ))}
      </RadioGroup>
    </Dialog>
  );
}
