import { isApiError } from "../../api/client";
import type { CertificateOffer } from "../../api/generated/shapes";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { pieceSource } from "../../components/LazyPiece";
import { type Translate, useI18n } from "../../i18n/i18n";
import { writeClipboard } from "../../lib/clipboard";
import { showToast } from "../../lib/toasts";
import { errorReason } from "../datasources/reasons";
import type { ContactPoint, ContactPointInput, TestResult } from "./api";
import type { JiraContactFormProps } from "./JiraContactForm";
import { alertingErrorText, deliveryResultText } from "./reasons";
import "./alerting.css";

/**
 * Pieces the contact point list, its dialog (alerting switch off) and its own page (switch on,
 * board Redesign089, frame 15) share: what a test answered, the certificate a failed test
 * offers, the reasons that belong to a field, and the secret shown once.
 */

// The Jira part of the form loads with the Jira texts (area jira).
export const JIRA_FORM = pieceSource<JiraContactFormProps>(() =>
  import("./JiraContactForm").then((module) => ({ default: module.JiraContactForm })),
);

export const MAX_RECIPIENTS = 20;

export function testText(t: Translate, result: TestResult, name: string): string {
  if (result.result === "429" && result.retryAfterSecs !== null) {
    return t("alerting.contact.testThrottled", { name, secs: result.retryAfterSecs });
  }
  if (result.ok && result.issueKey !== null) {
    return t("alerting.jira.testOk", { key: result.issueKey });
  }
  if (result.ok) {
    return result.durationMs === null
      ? t("alerting.contact.testSent", { name })
      : t("alerting.contact.testOk", { name, ms: result.durationMs });
  }
  return t("alerting.contact.testFailed", { name, error: deliveryResultText(t, result.result) });
}

/**
 * The certificate a failed test offers to trust, unless the certificate check is off (it wins
 * over a trusted certificate) or exactly that one is trusted already.
 */
export function trustOffer(
  result: TestResult,
  skipVerify: boolean,
  pinned: string | undefined,
): CertificateOffer | null {
  if (result.ok || result.certificate === null || skipVerify) return null;
  return result.certificate.sha256 === pinned ? null : result.certificate;
}

/**
 * The stored contact point again with another trusted certificate: what "Vertrauen" saves.
 * Slack and Teams keep their URL; Jira keeps its token (the address does not change).
 */
export function trustInput(point: ContactPoint, pin: string | null, version = point.version) {
  const input: ContactPointInput = {
    name: point.name,
    kind: point.kind,
    language: point.language,
    tlsSkipVerify: point.tlsSkipVerify === true,
    networkProfile: point.networkProfile ?? "",
    tlsPinSha256: pin,
    version,
  };
  if (point.kind === "webhook" && point.url !== undefined) input.url = point.url;
  if (point.kind === "jira" && point.jira !== undefined) input.jira = point.jira;
  return input;
}

/** A contact point in use: by rules, and since 0.7.2 by policies, which are named. */
export function deleteErrorText(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  const policies = reason?.params?.policies;
  if (
    reason?.reason === "alerts.contact_point_in_use" &&
    policies !== undefined &&
    policies !== ""
  ) {
    return t("alerting.contact.inUsePolicies", { rules: reason.params?.rules ?? "0", policies });
  }
  return alertingErrorText(t, error);
}

/** Reasons about the URL, shown at its field. */
export function urlReason(error: unknown): boolean {
  const reason = errorReason(error)?.reason;
  return (
    reason === "alerts.chat_url_invalid" ||
    reason === "alerts.webhook_url_invalid" ||
    reason === "alerts.webhook_url_kalzit" ||
    (reason?.startsWith("target.") ?? false)
  );
}

/** A refusal of the certificate switch shows at the switch. */
export function tlsReason(error: unknown): boolean {
  const reason = errorReason(error)?.reason;
  return (
    reason !== undefined &&
    (reason.startsWith("alerts.tls_skip_") || reason.startsWith("alerts.tls_pin_"))
  );
}

export function testErrorText(t: Translate, error: unknown): string {
  if (isApiError(error, "rate_limited")) return t("alerting.contact.testLimited");
  if (isApiError(error) && (error.status === 404 || error.status === 405)) {
    return t("alerting.contact.testMissing");
  }
  return alertingErrorText(t, error);
}

/** "benutzt von 1 Richtlinie", "nicht benutzt". */
export function usedByText(t: Translate, point: Pick<ContactPoint, "rules" | "policies">): string {
  const parts = [
    point.rules === 0
      ? null
      : point.rules === 1
        ? t("alerting.contactPage.rulesOne")
        : t("alerting.contactPage.rulesMany", { count: point.rules }),
    point.policies === 0
      ? null
      : point.policies === 1
        ? t("alerting.contactPage.policiesOne")
        : t("alerting.contactPage.policiesMany", { count: point.policies }),
  ].filter((part) => part !== null);
  return parts.length === 0 ? t("alerting.contactPage.unused") : parts.join(" · ");
}

/** The signing secret, shown once after it was made or renewed. */
export function SecretDialog({
  value,
  onClose,
}: {
  value: { name: string; secret: string } | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={value !== null}
      title={t("alerting.contact.secretTitle", { name: value?.name ?? "" })}
      onClose={onClose}
      footer={
        <>
          <Button
            onClick={() =>
              void writeClipboard(value?.secret ?? "").then((ok) =>
                showToast({
                  message: t(ok ? "alerting.contact.copied" : "alerting.contact.copyFailed"),
                }),
              )
            }
          >
            <Icon name="copy" />
            {t("alerting.contact.copy")}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t("alerting.contact.secretDone")}
          </Button>
        </>
      }
    >
      <p>{t("alerting.contact.secretText")}</p>
      <pre className="alert-code alert-secret" translate="no">
        {value?.secret ?? ""}
      </pre>
    </Dialog>
  );
}
