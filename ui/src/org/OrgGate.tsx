import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { logout } from "../api/auth";
import { isApiError } from "../api/client";
import { orgQuery } from "../api/orgs";
import { Button, buttonClass } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { LazyPiece, pieceSource } from "../components/LazyPiece";
import { fetchSecurity, securityKeys } from "../features/security/api";
import type { ConfirmFactorDialogProps } from "../features/security/ConfirmFactorDialog";
import { useI18n } from "../i18n/i18n";
import { withBase, withoutBase } from "../lib/basePath";
import { isStaleBuildError } from "../lib/staleBuild";
import { showErrorToast, showToast } from "../lib/toasts";
import { isOrgGateCode, type OrgGateCode } from "./gateCodes";
import { useCurrentOrg } from "./useOrg";

export { isOrgGateCode, type OrgGateCode };

// The dialog's texts stay in the start catalogs (scripts/i18n-split.mjs keeps what a prefix
// here names), so it opens with them and the security catalog stays within its size.
export const CONFIRM_TEXTS = [
  "security.factor.",
  "security.dialog.cancel",
  "security.dialog.confirmFirst",
  "security.dialog.settingText",
  "security.totp.scan",
  "security.totp.manual",
  "security.totp.meta",
  "security.totp.open",
  "security.totp.codeStep",
  "security.totp.copyKey",
  "security.totp.copied",
  "security.totp.qrLabel",
];

// Loaded when someone presses "confirm": the dialog stays out of the first page load.
const CONFIRM_FACTOR = pieceSource<ConfirmFactorDialogProps>(() =>
  import("../features/security/ConfirmFactorDialog").then((module) => ({
    default: module.ConfirmFactorDialog,
  })),
);

/**
 * Pages that stay open while the current organization refuses the session: the account, its
 * second factor and the shortcuts, which belong to the person, not to the organization. The
 * account's own address is the list of its sections on a phone.
 */
const OPEN_PATHS = ["/account/profile", "/account/security", "/account/shortcuts"];

export function isOpenWhileGated(pathname: string): boolean {
  return (
    pathname === "/account" ||
    OPEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  );
}

/** The rule of the current organization that refuses this session, if any. */
export function useOrgGate(): OrgGateCode | undefined {
  const org = useCurrentOrg();
  const query = useQuery({ ...orgQuery(org?.id ?? ""), enabled: org !== undefined });
  const error = query.error;
  return isApiError(error) && isOrgGateCode(error.code) ? error.code : undefined;
}

/**
 * Shown in place of an organization's pages while its rules refuse the session. The other
 * organizations (the workspace menu), the account, leaving the organization and signing out stay
 * reachable; the server refuses the organization's routes either way.
 */
export function OrgGatePage({ code, orgName }: { code: OrgGateCode; orgName: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  // A member who has a second factor confirms it in this session; one without sets one up.
  const security = useQuery({
    queryKey: securityKeys.status,
    queryFn: ({ signal }) => fetchSecurity(signal),
    enabled: code !== "org_provider_sign_in_required",
  });
  const [confirming, setConfirming] = useState(false);
  const signIn = useMutation({
    // A full load of the sign-in page drops this page and its cache. Until it happens requests stay
    // refused (the step never settles), so nothing on screen asks with the ended session.
    mutationFn: () =>
      logout(false, () => {
        // The sign-in page lists the providers; afterwards the person is back where they were.
        const back = `${withoutBase(window.location.pathname)}${window.location.search}`;
        window.location.assign(withBase(`/login?redirect=${encodeURIComponent(back)}`));
        return new Promise<never>(() => {});
      }),
  });
  const leave = (
    <Link
      to="/account/$section"
      params={{ section: "profile" }}
      hash="organizations"
      className={buttonClass()}
    >
      {t("shell.orgGate.leave")}
    </Link>
  );
  if (code !== "org_provider_sign_in_required") {
    const status = security.data;
    const hasFactor = status !== undefined && (status.totp !== null || status.passkeys.length > 0);
    // Without a membership there is nothing to leave: the organization menu leads elsewhere.
    const reach = code !== "org_second_factor_required";
    return (
      <>
        <EmptyState
          icon="lock"
          title={t(reach ? "shell.orgGate.serverAdmin.title" : "shell.orgGate.secondFactor.title")}
          actions={
            <>
              {hasFactor ? (
                <Button variant="primary" onClick={() => setConfirming(true)}>
                  {t("shell.orgGate.secondFactor.confirm")}
                </Button>
              ) : (
                <Link
                  to="/account/$section"
                  params={{ section: "security" }}
                  className={buttonClass({ variant: "primary" })}
                >
                  {t("shell.orgGate.secondFactor.setUp")}
                </Link>
              )}
              {reach ? null : leave}
            </>
          }
        >
          {reach
            ? t(
                hasFactor
                  ? "shell.orgGate.serverAdmin.confirmText"
                  : "shell.orgGate.serverAdmin.setUpText",
                { name: orgName },
              )
            : hasFactor
              ? t("shell.orgGate.secondFactor.confirmText", { name: orgName })
              : t("shell.orgGate.secondFactor.text", { name: orgName })}
        </EmptyState>
        {status !== undefined && hasFactor && confirming ? (
          <LazyPiece
            source={CONFIRM_FACTOR}
            onLoadError={(failure) => {
              setConfirming(false);
              // A tab older than an update: the dialog's file is gone, and asking again does not help.
              if (isStaleBuildError(failure)) {
                showToast({
                  message: t("errorPage.updated.text"),
                  error: true,
                  action: {
                    label: t("errorPage.updated.reload"),
                    run: () => window.location.reload(),
                  },
                });
              } else {
                showErrorToast(t("errors.network"));
              }
            }}
            props={{
              open: true,
              title: t("security.dialog.confirmTitle"),
              confirmLabel: t("security.factor.confirm"),
              status,
              onClose: () => setConfirming(false),
              action: async () => {
                // The organization lets this session in now: its pages load again.
                setConfirming(false);
                await queryClient.invalidateQueries();
              },
              children: t(
                reach
                  ? "shell.orgGate.serverAdmin.confirmDialog"
                  : "shell.orgGate.secondFactor.confirmDialog",
                { name: orgName },
              ),
            }}
          />
        ) : null}
      </>
    );
  }
  return (
    <EmptyState
      icon="lock"
      title={t("shell.orgGate.provider.title")}
      actions={
        <>
          <Button variant="primary" disabled={signIn.isPending} onClick={() => signIn.mutate()}>
            {t("shell.orgGate.provider.signIn")}
          </Button>
          {leave}
        </>
      }
    >
      {signIn.isError
        ? t(isApiError(signIn.error) ? `errors.${signIn.error.code}` : "errors.internal")
        : t("shell.orgGate.provider.text", { name: orgName })}
    </EmptyState>
  );
}
