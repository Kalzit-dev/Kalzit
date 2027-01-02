import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useLocation, useParams } from "@tanstack/react-router";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { ORG_QUERY_KEY } from "../../api/orgs";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { type FileValue, FileValuesCard } from "../../components/FileValuesCard";
import { Hint } from "../../components/Hint";
import { LazyPiece, type PieceSource, pieceSource } from "../../components/LazyPiece";
import { Notice } from "../../components/Notice";
import { PageHeader } from "../../components/PageHeader";
import { SettingCard } from "../../components/SettingRow";
import { HandbookLink } from "../../help/handbook";
import { useI18n } from "../../i18n/i18n";
import { awaitsFirstAnswer } from "../../lib/firstAnswer";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { OwnPictureCard } from "../../people/OwnPictureCard";
import { PEOPLE_KEY } from "../../people/people";
import { LanguageRegionCard } from "../../preferences/PreferencesSection";
import { PREFERENCES_KEY } from "../../preferences/preferences";
import { ShortcutsList } from "../../shell/ShortcutsHelp";
import { AccountSections, ProfileCard } from "../admin/account/AccountPage";
import {
  adminKeys,
  listOrgSettings,
  listServerSettings,
  type Setting,
  updateOrgSetting,
  updateServerSetting,
} from "../admin/api";
import { OrgLimitsCards } from "../admin/components/OrgLimits";
import { LoadState } from "../admin/components/Section";
import { ConflictDialog, useSettingChanges } from "../admin/components/Settings";
import { settingText } from "../admin/settingTexts";
import { SignInSection } from "../admin/sso/SignInSection";
import { AiOrgSection } from "../ai/admin/AiOrgSection";
import { AiServerSection } from "../ai/admin/AiServerSection";
import { PresenceCard } from "../dashboards/presence/PresenceCard";
import { errorReason } from "../datasources/reasons";
import { OrgPluginsSection } from "../plugins/OrgPluginsSection";
import { PluginsSection } from "../plugins/PluginsSection";
import { useConfirmedCalls } from "../security/ConfirmFactorDialog";
import { PolicyOverview } from "../security/PolicyOverview";
import { SecuritySection } from "../security/SecuritySection";
import { AboutSection } from "./AboutSection";
import { AcmeSection } from "./AcmeSection";
import { AppearanceSection } from "./AppearanceSection";
import { resetSetting } from "./api";
import { environmentName } from "./environment";
import { findFrameSection, levelAt, mayOpen } from "./frame";
import { MailSection } from "./MailSection";
import { getMail, mailKey } from "./mailApi";
import { usePasswordOffWarning } from "./PasswordOffWarning";
import { QueryCacheCard } from "./QueryCacheCard";
import { type Changes, RegistrySettingRow, shownValue } from "./rows";
import { SectionActionsSlot } from "./SectionActions";
import { useSettingsAccess } from "./SettingsLayout";
import { findSection, rowId, type SectionDef, UPDATES_PAGE_KEYS } from "./sections";
import { TransferSection } from "./TransferSection";
import "./settings.css";

// The sections of 0.7.5 load with their texts when they are opened, so the settings pages and
// the language stay as light as before. Pieces (LazyPiece): drawn at once when their code is
// already there, and a chunk that does not arrive leaves the page with a way to try again.
type NoProps = Record<never, never>;
const CORS_SECTION = pieceSource<NoProps>(() =>
  import("./CorsSection").then((m) => ({ default: m.CorsSection })),
);
const REGISTRATION_SECTION = pieceSource<NoProps>(() =>
  import("./RegistrationSection").then((m) => ({ default: m.RegistrationSection })),
);
const ACCOUNT_RULES_SECTION = pieceSource<NoProps>(() =>
  import("./AccountRulesSection").then((m) => ({ default: m.AccountRulesSection })),
);
const OUTBOUND_SECTION = pieceSource<NoProps>(() =>
  import("./OutboundSection").then((m) => ({ default: m.OutboundSection })),
);
const MAP_SECTION = pieceSource<NoProps>(() =>
  import("./MapSection").then((m) => ({ default: m.MapSection })),
);
const BACKUPS_SECTION = pieceSource<NoProps>(() =>
  import("./BackupsSection").then((m) => ({ default: m.BackupsSection })),
);
// The Updates page: status, history and the settings with a cell there (board Updates.dc.html).
const UPDATES_PAGE = pieceSource<{ after: ReactNode }>(() =>
  import("../admin/server/UpdatesPage").then((m) => ({ default: m.UpdatesPage })),
);
// The sign-in page with its preview, which draws the pages before sign-in.
const SIGN_IN_PAGE_SECTION = pieceSource<{
  settings: readonly Setting[];
  changes: Changes;
  found: string | null;
}>(() => import("./signInPage/SignInPageSection").then((m) => ({ default: m.SignInPageSection })));
const ORG_APPS_SECTION = pieceSource<NoProps>(() =>
  import("../plugins/apps/OrgAppsSection").then((m) => ({ default: m.OrgAppsSection })),
);

/** A settings section that loads on first use; exported for its test. */
export function LazySection({ source }: { source: PieceSource<NoProps> }) {
  const { t } = useI18n();
  return (
    <LazyPiece
      source={source}
      props={{}}
      pending={
        <p className="loading" role="status">
          {t("common.loading")}
        </p>
      }
      failed={(retry) => (
        <LoadState error={new ApiError("network", 0, "chunk failed to load")} onRetry={retry} />
      )}
    />
  );
}

/** The second factor's policy, on the local tab of the sign-in section. */
const TWO_FACTOR_KEYS = ["security.two_factor_required", "security.two_factor_methods"] as const;

/** The row the address names (`#appearance.accent`), marked for a moment after a jump. */
export function useFoundRow(): string | null {
  const { hash } = useLocation();
  const [found, setFound] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (hash === "") {
      return;
    }
    const id = decodeURIComponent(hash.replace(/^#/, ""));
    setFound(id);
  }, [hash]);
  useEffect(() => {
    if (found === null) {
      return;
    }
    const element = document.getElementById(found);
    if (element !== null) {
      element.scrollIntoView?.({ block: "center" });
      // A locked value's control is turned off and cannot take the focus: then the row takes it
      // (rows have tabIndex -1), so the jump still ends where the value is.
      const control = element.querySelector<HTMLElement>(
        [
          ".setting-row__control input:not(:disabled)",
          ".setting-row__control select:not(:disabled)",
          ".setting-row__control textarea:not(:disabled)",
          ".setting-row__control button:not(:disabled)",
          ".setting-row__control output",
          "[data-found-control]:not(:disabled)",
        ].join(", "),
      );
      (control ?? element).focus({ preventScroll: true });
    }
    const timer = window.setTimeout(() => setFound(null), 2400);
    return () => window.clearTimeout(timer);
  }, [found]);
  return found;
}

/** A settings section at its address in Konto or Verwaltung (`/admin/server/network`). */
export function SectionPage() {
  const { t } = useI18n();
  const { section: slug = "" } = useParams({ strict: false });
  const { pathname } = useLocation();
  const access = useSettingsAccess();
  const level = levelAt(pathname);
  const place = level === undefined ? undefined : findFrameSection(level, slug);
  const section = place?.settings === undefined ? undefined : findSection(place.settings);
  useDocumentTitle(place?.label ?? "admin.title");
  const [actions, setActions] = useState<HTMLElement | null>(null);
  if (
    place === undefined ||
    section === undefined ||
    (access.permissions.loaded && !mayOpen(place, access))
  ) {
    return (
      <EmptyState icon="lock" title={t("admin.forbidden.title")}>
        {t("settings.noAccess")}
      </EmptyState>
    );
  }
  if (!access.permissions.loaded) {
    return null;
  }
  return (
    <section className="settings-section" aria-labelledby="settings-section-title">
      <PageHeader
        title={t(place.label)}
        titleId="settings-section-title"
        lead={t(section.lead)}
        help={
          section.help === undefined ? undefined : (
            <HandbookLink target={section.help.target}>{t(section.help.label)}</HandbookLink>
          )
        }
        actionsRef={setActions}
      />
      <SectionActionsSlot value={actions}>
        {/* Keyed: a section starts afresh, and one that was left knows that it is gone. */}
        <SectionBody key={section.id} section={section} />
      </SectionActionsSlot>
    </section>
  );
}

/**
 * Verwaltung > Server > Updates: one page (board #441, frame 2), the Updates page with the
 * update settings that have no cell in its status strip below it.
 */
export function UpdatesSectionPage() {
  const { t } = useI18n();
  const section = findSection("updates");
  return (
    <LazyPiece
      source={UPDATES_PAGE}
      props={{ after: section === undefined ? null : <SectionBody section={section} /> }}
      pending={
        <p className="loading" role="status">
          {t("common.loading")}
        </p>
      }
      failed={(retry) => (
        <LoadState error={new ApiError("network", 0, "chunk failed to load")} onRetry={retry} />
      )}
    />
  );
}

const appRoute = getRouteApi("/_app");

// Loaded with its texts when the section is opened: most people never share in public.
const MY_SHARES = pieceSource<Record<never, never>>(() =>
  import("../sharing/SharesPage").then((module) => ({ default: module.MySharesSection })),
);

/** The organization's quotas and, for its owners, its deletion (board Access084). */
function OrgLimitsSection() {
  const access = useSettingsAccess();
  if (access.orgId === undefined) {
    return null;
  }
  return (
    <OrgLimitsCards
      orgId={access.orgId}
      canRead={access.permissions.has("settings:read")}
      canDelete={access.permissions.has("org:delete")}
    />
  );
}

function SectionBody({ section }: { section: SectionDef }) {
  const { me } = appRoute.useRouteContext();
  switch (section.kind) {
    case "appearance":
    case "signInPage":
      return <ServerSettings section={section} />;
    case "settings":
      return section.group === "org" ? (
        section.id === "organization" ? (
          <OrgSettings section={section} after={<OrgLimitsSection />} />
        ) : (
          <OrgSettings section={section} />
        )
      ) : section.id === "datasources" ? (
        <ServerSettings section={section} between={<QueryCacheCard />} />
      ) : (
        <ServerSettings section={section} />
      );
    case "network":
      return (
        <ServerSettings
          section={section}
          between={(fileValues) => (
            <>
              <OutboundLink />
              <AcmeSection after={fileValues} />
            </>
          )}
        />
      );
    case "outbound":
      return <LazySection source={OUTBOUND_SECTION} />;
    case "signin":
      return (
        <SignInSection
          twoFactor={
            <ServerSettings
              section={{ ...section, keys: TWO_FACTOR_KEYS }}
              after={<PolicyOverview />}
            />
          }
        />
      );
    case "mail":
      return (
        <>
          <MailSection />
          <AfterMail>
            <ServerSettings section={section} />
          </AfterMail>
        </>
      );
    case "accountSecurity":
      return <SecuritySection email={me.email} />;
    case "cors":
      return <LazySection source={CORS_SECTION} />;
    case "registration":
      return <LazySection source={REGISTRATION_SECTION} />;
    case "accountRules":
      return <LazySection source={ACCOUNT_RULES_SECTION} />;
    case "backups":
      return <LazySection source={BACKUPS_SECTION} />;
    case "map":
      return <LazySection source={MAP_SECTION} />;
    case "appsOrg":
      return <LazySection source={ORG_APPS_SECTION} />;
    case "ai":
      return <AiServerSection section={section} />;
    case "aiOrg":
      return <AiOrgSection section={section} />;
    case "plugins":
      return <PluginsSection />;
    case "pluginsOrg":
      return <OrgPluginsSection />;
    case "updates":
      return (
        <ServerSettings
          section={{
            ...section,
            keys: (section.keys ?? []).filter((key) => !UPDATES_PAGE_KEYS.includes(key)),
          }}
        />
      );
    case "profile":
      return (
        <div className="settings-profile">
          <OwnPictureCard me={me} />
          <ProfileCard />
          <PresenceCard />
          <LanguageRegionCard />
          <AccountSections />
        </div>
      );
    case "shortcuts":
      return (
        <Card padded>
          <ShortcutsList />
        </Card>
      );
    case "myShares":
      return (
        <LazyPiece
          source={MY_SHARES}
          props={{}}
          pending={<LoadState error={null} onRetry={() => undefined} />}
          // The section's code or texts did not arrive: said here, with a way to try again.
          failed={(retry) => (
            <LoadState error={new ApiError("network", 0, "chunk failed to load")} onRetry={retry} />
          )}
        />
      );
    case "transfer":
      return <TransferSection />;
    case "about":
      return <AboutSection />;
  }
}

/**
 * The way from Netzwerk und HTTPS to Ausgehende Verbindungen, where the outbound proxy now lives
 * as network profiles (board Network086, D1).
 */
function OutboundLink() {
  const { t } = useI18n();
  return (
    <Notice icon="network">
      <p>
        {t("settings.outbound.text")}{" "}
        <Link to="/admin/server/$section" params={{ section: "outbound" }}>
          {t("settings.outbound.open")}
        </Link>
      </p>
    </Notice>
  );
}

function SettingsCard({
  settings,
  section,
  changes,
  canWrite,
  inheritable,
  before,
  after,
}: {
  settings: readonly Setting[];
  section: SectionDef;
  changes: Changes;
  canWrite: boolean;
  inheritable: boolean;
  before?: ReactNode;
  /** More of the same card under the rows (the second factor per organization). */
  after?: ReactNode;
}) {
  const { t } = useI18n();
  const found = useFoundRow();
  const byKey = new Map(settings.map((setting) => [setting.key, setting]));
  const hint = section.hint === undefined ? undefined : t(section.hint);
  const readOnly = canWrite ? null : t("settings.readOnly");
  const rows = (keys: readonly string[]) =>
    (section.keys ?? [])
      .filter((key) => keys.includes(key))
      .map((key) => {
        const setting = byKey.get(key);
        if (setting === undefined) {
          return null;
        }
        const id = rowId(section, key);
        return (
          <RegistrySettingRow
            key={key}
            setting={setting}
            rowId={id}
            changes={changes}
            canWrite={canWrite}
            inheritable={
              inheritable &&
              (key.startsWith("appearance.") || key === "security.two_factor_required")
            }
            found={found === id}
          />
        );
      });
  const dialogs = (
    <ConflictDialog
      conflict={changes.conflict}
      onKeepStored={changes.keepStored}
      onOverwrite={changes.overwrite}
    />
  );
  if (section.cards !== undefined) {
    return (
      <>
        {before}
        {readOnly === null ? null : <Hint>{readOnly}</Hint>}
        {section.cards.map((card) => (
          <SettingCard
            key={card.title}
            title={t(card.title)}
            lead={card.lead === undefined ? undefined : t(card.lead)}
          >
            {rows(card.keys)}
          </SettingCard>
        ))}
        {after}
        {dialogs}
      </>
    );
  }
  return (
    <SettingCard
      lead={
        readOnly === null ? (
          hint
        ) : (
          <>
            {readOnly}
            {hint === undefined ? null : ` ${hint}`}
          </>
        )
      }
    >
      {before}
      {rows(section.keys ?? [])}
      {after}
      {dialogs}
    </SettingCard>
  );
}

/** After a change, the brand, the look and the switches the app applies are read again, so the change shows at once. */
export function refreshLook<T>(queryClient: QueryClient, saved: T): T {
  void queryClient.invalidateQueries({ queryKey: ["branding"] });
  void queryClient.invalidateQueries({ queryKey: ["appearance"] });
  // Users without a theme of their own get the default through their preferences.
  void queryClient.invalidateQueries({ queryKey: [PREFERENCES_KEY] });
  // What of working together is on comes with the organization (`useTogether`).
  void queryClient.invalidateQueries({ queryKey: [ORG_QUERY_KEY] });
  void queryClient.invalidateQueries({ queryKey: [PEOPLE_KEY] });
  return saved;
}

/** The card below the mail server's: it comes once that is there, not to be pushed down. */
function AfterMail({ children }: { children: ReactNode }) {
  const mail = useQuery({ queryKey: mailKey, queryFn: getMail });
  return awaitsFirstAnswer(mail) ? null : children;
}

/**
 * The server's settings of a section: one card, `after` still inside it, then `between` (the
 * section's further cards), and last the values that only the file sets (board
 * SettingsRedesign2, D5). Cards in `between` that wait for an answer of their own take those
 * values as an argument and show them once they are there, so nothing is pushed down.
 */
function ServerSettings({
  section,
  after,
  between,
}: {
  section: SectionDef;
  after?: ReactNode;
  between?: ReactNode | ((fileValues: ReactNode) => ReactNode);
}) {
  const queryKey = adminKeys.serverSettings;
  const settings = useQuery({ queryKey, queryFn: listServerSettings });
  const found = useFoundRow();
  const queryClient = useQueryClient();
  // Changing the second factor's rule asks for a fresh confirmation first.
  const confirmed = useConfirmedCalls();
  const changes = useSettingChanges({
    queryKey,
    patch: async (key, value, version) =>
      refreshLook(queryClient, await confirmed.run(() => updateServerSetting(key, value, version))),
    reset: async (key, version) =>
      refreshLook(
        queryClient,
        await confirmed.run(() => resetSetting({ kind: "server" }, key, version)),
      ),
  });
  if (settings.data === undefined) {
    return (
      <>
        <LoadState error={settings.error} onRetry={() => void settings.refetch()} />
        {/* The further cards do not depend on these settings: a refusal here leaves them. */}
        {awaitsFirstAnswer(settings)
          ? null
          : typeof between === "function"
            ? between(null)
            : between}
      </>
    );
  }
  if (section.kind === "appearance") {
    return <AppearanceSection settings={settings.data} changes={changes} />;
  }
  if (section.kind === "signInPage") {
    return (
      <LazyPiece
        source={SIGN_IN_PAGE_SECTION}
        props={{ settings: settings.data, changes, found }}
        pending={<LoadState error={null} onRetry={() => undefined} />}
        failed={(retry) => (
          <LoadState error={new ApiError("network", 0, "chunk failed to load")} onRetry={retry} />
        )}
      />
    );
  }
  const fileValues = <FileValues section={section} settings={settings.data} />;
  const fileKeys = section.fileKeys ?? [];
  const keys = (section.keys ?? []).filter((key) => !fileKeys.includes(key));
  return (
    <>
      {/* A section whose values all stand in the file has no card of rows. */}
      {keys.length === 0 && after === undefined ? null : (
        <SettingsCard
          settings={settings.data}
          section={{ ...section, keys }}
          changes={changes}
          canWrite
          inheritable={false}
          before={confirmed.dialog}
          after={after}
        />
      )}
      {typeof between === "function" ? (
        between(fileValues)
      ) : (
        <>
          {between}
          {fileValues}
        </>
      )}
    </>
  );
}

/** The section's values that only the file or the environment sets, as text at its end. */
function FileValues({ section, settings }: { section: SectionDef; settings: readonly Setting[] }) {
  const { t, language, timeZone } = useI18n();
  const found = useFoundRow();
  const values = (section.fileKeys ?? []).flatMap((key): FileValue[] => {
    const setting = settings.find((one) => one.key === key);
    if (setting === undefined) {
      return [];
    }
    const { label, description } = settingText(t, setting);
    const { value } = setting;
    const unset = value === null || value === "" || (Array.isArray(value) && value.length === 0);
    const shown = shownValue(t, key, value, { language, timeZone });
    const id = rowId(section, key);
    return [
      {
        id,
        label: label ?? key,
        help: description,
        value: unset ? null : shown,
        // Words and numbers ("On", "365 days", "720") share the text font.
        mono: Array.isArray(value) || (typeof value === "string" && shown === value),
        source: setting.source === "env" ? environmentName(key) : key,
        isDefault: setting.source === "default",
        found: found === id,
      },
    ];
  });
  return <FileValuesCard values={values} />;
}

/**
 * An organization's settings as one card. `after` follows it once the card is there: cards that
 * show at once would stand where the settings card then comes in above them and push them down.
 */
function OrgSettings({ section, after }: { section: SectionDef; after?: ReactNode }) {
  const { t } = useI18n();
  const access = useSettingsAccess();
  const orgId = access.orgId ?? "";
  const queryKey = adminKeys.orgSettings(orgId);
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey,
    queryFn: () => listOrgSettings(orgId),
    enabled: orgId !== "",
  });
  const confirmed = useConfirmedCalls();
  // Turning password sign-in off names the owners and admins it would shut out, first.
  const passwordOff = usePasswordOffWarning(orgId);
  const changes = useSettingChanges({
    queryKey,
    patch: async (key, value, version) => {
      await passwordOff.check(key, value);
      return refreshLook(
        queryClient,
        await confirmed.run(() => updateOrgSetting(orgId, key, value, version)),
      );
    },
    reset: async (key, version) =>
      refreshLook(
        queryClient,
        await confirmed.run(() => resetSetting({ kind: "org", orgId }, key, version)),
      ),
    reasonText: (error) => orgRuleRefusal(t, error),
  });
  if (settings.data === undefined) {
    return <LoadState error={settings.error} onRetry={() => void settings.refetch()} />;
  }
  return (
    <>
      <SettingsCard
        settings={settings.data}
        section={section}
        changes={changes}
        canWrite={access.permissions.has("settings:write")}
        inheritable
        before={
          <>
            {confirmed.dialog}
            {passwordOff.dialog}
          </>
        }
      />
      {after}
    </>
  );
}

/**
 * Why an organization's sign-in rule was not saved: it would lock people, or the admin saving it,
 * out of the organization (docs/api/access.md, "Organization sign-in rules").
 */
function orgRuleRefusal(t: ReturnType<typeof useI18n>["t"], error: unknown): string | undefined {
  const reason = errorReason(error);
  if (reason?.reason === "sso.org_local_off_blocked") {
    return t(
      reason.params?.check === "selfViaProvider"
        ? "settings.orgRules.signInFirst"
        : "settings.orgRules.noProvider",
    );
  }
  if (reason?.reason === "second_factor.setup_first") {
    return t("settings.orgRules.setupFirst");
  }
  return undefined;
}
