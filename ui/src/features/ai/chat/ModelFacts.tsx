import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { AiStatus } from "../../../api/generated/shapes";
import { Button } from "../../../components/Button";
import { FactList } from "../../../components/FactList";
import { Popover } from "../../../components/Popover";
import { useI18n } from "../../../i18n/i18n";
import { useOrgPermissions } from "../../../org/useOrg";
import { providerFor } from "../AiNotice";
import "./ask.css";

/**
 * Under the composer (board Ask091, frame 8): which model answers and whether data leaves the own
 * network, in a few words that open the whole of it.
 */
export function ModelFacts({ status }: { status: AiStatus | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // The provider the chat goes to, which the server may have chosen apart from the others.
  const provider = providerFor(status, "chat");
  if (provider === undefined) {
    return null;
  }
  return (
    <>
      <Button
        ref={buttonRef}
        variant="link"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
      >
        {[
          provider.model,
          provider.leavesNetwork
            ? t("ai.chat.goesTo", { host: provider.host })
            : t("ai.chat.inOwnNetwork"),
        ].join(" · ")}
      </Button>
      <Popover
        open={open}
        onClose={(returnFocus) => {
          setOpen(false);
          if (returnFocus) {
            buttonRef.current?.focus();
          }
        }}
        anchorRef={buttonRef}
        title={t("ai.chat.modelAndData")}
        align="end"
        size="wide"
        sheet
      >
        <div className="ask-pick">
          <FactList
            items={[
              { term: t("ai.chat.model"), value: `${provider.name} · ${provider.model}` },
              {
                term: t("ai.chat.chosenBy"),
                value:
                  provider.scope === "org" ? t("ai.chat.providerOrg") : t("ai.chat.providerServer"),
              },
              { term: t("ai.chat.endpoint"), value: provider.endpoint || provider.host },
              {
                term: t("ai.chat.providerStatus"),
                value:
                  provider.reachable === true
                    ? t("ai.chat.reachable")
                    : provider.reachable === false
                      ? t("ai.chat.unreachable")
                      : t("ai.chat.untested"),
              },
              {
                term: t("ai.chat.leavesServer"),
                // The administrators' word as a fact; from the address only an estimate.
                value: provider.leavesNetworkEstimated
                  ? provider.leavesNetwork
                    ? t("ai.chat.leavesEstimateYes", { host: provider.host })
                    : t("ai.chat.leavesEstimateNo")
                  : provider.leavesNetwork
                    ? t("ai.chat.leavesYes", { host: provider.host })
                    : t("ai.chat.leavesNo"),
              },
              { term: t("ai.chat.fact.rights"), value: t("ai.chat.rightsText") },
            ]}
          />
          <ProviderSetBy
            scope={provider.scope}
            orgProvidersAllowed={status?.orgProvidersAllowed === true}
          />
        </div>
      </Popover>
    </>
  );
}

/**
 * Where model and provider are chosen, linked only where the person can go: the server's AI page
 * for server admins under the server's provider, the organization's AI page for those who change
 * its settings. Who cannot go there learns who chooses the provider instead.
 */
function ProviderSetBy({
  scope,
  orgProvidersAllowed,
}: {
  scope: string;
  orgProvidersAllowed: boolean;
}) {
  const { t } = useI18n();
  const permissions = useOrgPermissions();
  const orgAdmin = permissions.has("settings:write");
  const orgLink = (
    <Link to="/admin/org/$section" params={{ section: "ai" }}>
      {t("ai.chat.orgAdminLink")}
    </Link>
  );
  if (scope === "org") {
    if (orgAdmin) {
      return (
        <p className="ask-quiet">
          {t("ai.chat.orgModelSetBy")} {orgLink}
        </p>
      );
    }
    // The server's AI page does not choose the organization's own provider.
    return permissions.isServerAdmin ? (
      <p className="ask-quiet">{t("ai.chat.orgModelByOrgAdmins")}</p>
    ) : null;
  }
  if (permissions.isServerAdmin) {
    return (
      <p className="ask-quiet">
        {t("ai.chat.modelSetBy")}{" "}
        <Link to="/admin/server/$section" params={{ section: "ai" }}>
          {t("ai.chat.adminLink")}
        </Link>
      </p>
    );
  }
  if (!orgAdmin) {
    return null;
  }
  return orgProvidersAllowed ? (
    <p className="ask-quiet">
      {t("ai.chat.serverModelOwnAllowed")} {orgLink}
    </p>
  ) : (
    <p className="ask-quiet">{t("ai.chat.serverModelOnly")}</p>
  );
}
