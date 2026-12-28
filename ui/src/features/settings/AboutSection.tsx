import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, type RefObject, useDeferredValue, useId, useRef, useState } from "react";
import { Badge } from "../../components/Badge";
import { Button, buttonClass } from "../../components/Button";
import { Card, CardBody } from "../../components/Card";
import { Disclosure } from "../../components/Disclosure";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { LazyPiece, pieceSource, usePieceSettled } from "../../components/LazyPiece";
import { List, Row } from "../../components/List";
import { ListSearch, ListToolbar, ListToolbarEnd } from "../../components/ListToolbar";
import { Notice } from "../../components/Notice";
import { Pagination } from "../../components/Pagination";
import { Skeleton } from "../../components/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/Table";
import { HANDBOOK_START, HandbookLink, useHandbookEnabled } from "../../help/handbook";
import { type Language, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { withBase } from "../../lib/basePath";
import { showToast } from "../../lib/toasts";
import { Held } from "../../shell/Held";
import {
  type DarkVariant,
  type LightVariant,
  type Theme,
  useDarkVariant,
  useLightVariant,
  useTheme,
} from "../../theme/theme";
import { formatDateTime } from "../admin/components/format";
import { getUpdates, updateKeys } from "../admin/server/updatesApi";
import { reasonText } from "../datasources/reasons";
import {
  browserLine,
  browserOf,
  databaseName,
  reportText,
  serverLine,
  type UpdateState,
  updateState,
} from "./aboutReport";
import { type About, getAbout, getLicenses, type LicenseEntry } from "./api";
import { CalciteCrystal } from "./CalciteCrystal";
import { SectionActions } from "./SectionActions";
import { useSettingsAccess } from "./SettingsLayout";
import { normalize } from "./search";
import "./settings.css";

export const REPOSITORY_URL = "https://github.com/Kalzit-dev/Kalzit";
export const WEBSITE_URL = "https://kalzit.dev";
export const SECURITY_URL = `${REPOSITORY_URL}/blob/main/SECURITY.md`;
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

/**
 * The release notes of this version and the earlier ones, part of the bundle and shown offline
 * (src/features/settings/releaseNotes). Their texts are the handbook's: they load together.
 */
const RELEASE_NOTES = pieceSource<object>(async () => {
  const notes = await import("./releaseNotes/ReleaseNotes");
  // This version's notes are open from the start: they belong to the piece, so it has its height
  // when it shows. Without them it says so itself and offers to ask again.
  await notes.preloadCurrentNotes();
  return notes;
});
// Asked for with the settings, not on the first look at About: the notes card is then usually
// drawn with the page. The cards below it wait for it (`notesSettled`).
void RELEASE_NOTES.load().catch(() => undefined);

/** The website in the shown language: English at the root, German under /de/. */
export function websiteUrl(language: Language, path = ""): string {
  return `${WEBSITE_URL}${language === "de" ? "/de" : ""}/${path}`;
}
/** The license text shipped with Kalzit (ui/public/LICENSE.txt), so it opens without internet. */
export const LICENSE_TEXT_URL = "/LICENSE.txt";
/** The license texts of the shipped packages, written into the bundle by the build. */
export const NOTICES_URL = "/THIRD-PARTY-NOTICES.txt";
/** What the license list says for a package that has a license file instead of an expression. */
const SEE_FILE = "SEE LICENSE FILE";
/** Packages per page of the third-party list (D7). */
export const LICENSES_PER_PAGE = 25;

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="about-link">
      {children}
      <Icon name="external" />
      <span className="visually-hidden"> ({t("settings.about.newTab")})</span>
    </a>
  );
}

/** The theme the page shows, by the English name of its variant, and its name in the UI. */
function useShownTheme(): { id: string; label: MessageKey } {
  const theme: Theme = useTheme();
  const light: LightVariant = useLightVariant();
  const dark: DarkVariant = useDarkVariant();
  if (theme === "contrast") {
    return { id: "contrast", label: "theme.contrast" };
  }
  const isDark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true);
  const variant = isDark ? dark : light;
  return { id: variant, label: `theme.variant.${variant}` as MessageKey };
}

/**
 * Über Kalzit (board About088): which version runs and its update state, what it brought, this
 * installation for a bug report, help and links, and the license. Every signed-in person may read
 * it; the server leaves out what only server administrators see, and the update state is asked
 * only for them. The page changes nothing on the server and sends nothing anywhere.
 */
export function AboutSection() {
  const { t, language } = useI18n();
  const { pathname } = useLocation();
  const access = useSettingsAccess();
  const serverAdmin = access.permissions.isServerAdmin;
  const about = useQuery({ queryKey: ["about"], queryFn: getAbout, staleTime: Infinity });
  const updates = useQuery({
    queryKey: updateKeys.status,
    queryFn: getUpdates,
    enabled: serverAdmin,
    retry: false,
  });
  const theme = useShownTheme();
  const notesSettled = usePieceSettled(RELEASE_NOTES);
  const previewRef = useRef<HTMLDivElement>(null);
  const [refused, setRefused] = useState(false);
  const update = serverAdmin && updates.data !== undefined ? updateState(updates.data) : null;
  const text = reportText({
    about: about.data ?? null,
    update,
    userAgent: navigator.userAgent,
    language,
    theme: theme.id,
    width: window.innerWidth,
    height: window.innerHeight,
    path: pathname,
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setRefused(false);
      showToast({ message: t("settings.about.copied") });
    } catch {
      // The browser did not allow it: the text opens, selected, for the keyboard (frame 9).
      setRefused(true);
      const box = previewRef.current;
      const details = box?.querySelector("details");
      const pre = box?.querySelector("pre");
      if (details != null) details.open = true;
      if (pre != null) {
        pre.scrollIntoView?.({ block: "center" });
        window.getSelection()?.selectAllChildren(pre);
      }
    }
  }

  return (
    <div className="about">
      <SectionActions>
        <Button icon="copy" onClick={() => void copy()}>
          {t("settings.about.copy")}
        </Button>
      </SectionActions>
      <IdentityCard
        about={about.data}
        failed={about.isError}
        onRetry={() => void about.refetch()}
        serverAdmin={serverAdmin}
        update={update}
        updateFailed={updates.isError}
        onRetryUpdate={() => void updates.refetch()}
      />
      <Card title={t("settings.about.releaseNotes")} titleAs="h2">
        <CardBody>
          {notesSettled ? (
            <LazyPiece
              source={RELEASE_NOTES}
              props={{}}
              pending={
                <div aria-busy="true">
                  <Skeleton lines={8} />
                </div>
              }
              failed={(retry) => (
                <Notice
                  tone="info"
                  role="alert"
                  actions={
                    <Button size="small" onClick={retry}>
                      {t("common.retry")}
                    </Button>
                  }
                >
                  {t("settings.about.releaseNotesFailed")}
                </Notice>
              )}
            />
          ) : (
            <div aria-busy="true">
              <Skeleton lines={8} />
            </div>
          )}
        </CardBody>
      </Card>
      <Held until={notesSettled}>
        <InstallationCard
          about={about.data}
          failed={about.isError}
          serverAdmin={serverAdmin}
          themeLabel={t(theme.label)}
          text={text}
          refused={refused}
          previewRef={previewRef}
        />
        <LinksCard />
        <LicenseCard />
        <footer className="about-foot">
          <Hint>
            <strong>{t("settings.about.nameTitle")}</strong> {t("settings.about.meaning")}
          </Hint>
          <Hint>{t("settings.about.companyText")}</Hint>
        </footer>
      </Held>
    </div>
  );
}

function IdentityCard({
  about,
  failed,
  onRetry,
  serverAdmin,
  update,
  updateFailed,
  onRetryUpdate,
}: {
  about: About | undefined;
  failed: boolean;
  onRetry: () => void;
  serverAdmin: boolean;
  update: UpdateState | null;
  updateFailed: boolean;
  onRetryUpdate: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const unknown = t("settings.about.unknown");
  // The line under the name: undefined while it loads, null when it failed.
  let version: ReactNode | undefined;
  if (about !== undefined) {
    version =
      about.commit === undefined
        ? t("settings.about.versionLine", { version: about.version, date: about.buildDate })
        : t("settings.about.versionLineBuild", {
            version: about.version,
            commit: about.commit === "unknown" ? unknown : about.commit,
            date: about.buildDate,
          });
  } else if (failed) {
    version = null;
  } else {
    version = undefined;
  }
  return (
    <Card aria-labelledby={id}>
      <CardBody>
        <div className="about-id">
          <div className="about-id__crystal">
            <CalciteCrystal />
          </div>
          <div className="about-id__text">
            <h2 id={id} className="about-id__name">
              {t("app.name")}
            </h2>
            {version === undefined ? (
              <div className="about-value--wait" aria-busy="true">
                <Skeleton lines={1} />
              </div>
            ) : version === null ? null : (
              <p className="about-id__version">{version}</p>
            )}
            <Hint>{t("settings.about.tagline")}</Hint>
          </div>
        </div>
        {failed ? (
          <Notice
            role="alert"
            actions={
              <Button size="small" onClick={onRetry}>
                {t("common.retry")}
              </Button>
            }
          >
            {t("settings.about.infoFailed")}
          </Notice>
        ) : null}
      </CardBody>
      {serverAdmin ? (
        <List flush label={t("settings.about.update.label")}>
          <UpdateRow state={update} failed={updateFailed} onRetry={onRetryUpdate} />
        </List>
      ) : null}
    </Card>
  );
}

type Tone = "ok" | "neutral" | "warning";

const UPDATE_TONE: Record<UpdateState["kind"], Tone> = {
  current: "ok",
  available: "neutral",
  off: "neutral",
  offline: "neutral",
  failed: "warning",
  untrusted: "neutral",
  running: "neutral",
  never: "neutral",
};

/** The words of the update line, from the state (frame 4). */
function updateTexts(
  t: Translate,
  state: UpdateState,
  date: (ms: number) => string,
): { badge: string; title: string; text: string } {
  const badge = t(`settings.about.update.badge.${state.kind}` as MessageKey);
  switch (state.kind) {
    case "current":
      return {
        badge,
        title: t("settings.about.update.current.title"),
        text: t("settings.about.update.current.text", {
          version: state.version,
          date: date(state.at),
        }),
      };
    case "available": {
      const parts = [
        state.releasedAt === null
          ? null
          : t("settings.about.update.available.released", {
              date: date(Date.parse(state.releasedAt)),
            }),
        state.scheduledAt !== null
          ? t("settings.about.update.available.scheduled", { date: date(state.scheduledAt) })
          : state.staged
            ? t("settings.about.update.available.staged")
            : t("settings.about.update.available.text"),
      ];
      return {
        badge,
        title: t("settings.about.update.available.title", { version: state.version }),
        text: parts.filter((part) => part !== null).join(" "),
      };
    }
    case "off":
      return {
        badge,
        title: t("settings.about.update.off.title"),
        text:
          state.at === null
            ? t("settings.about.update.off.never")
            : t("settings.about.update.off.text", { date: date(state.at) }),
      };
    case "offline":
      return {
        badge,
        title: t("settings.about.update.offline.title"),
        text: t("settings.about.update.offline.text", { date: date(state.at) }),
      };
    case "failed": {
      const reason =
        reasonText(t, { reason: state.reason, params: state.params, fallback: state.message }) ??
        state.message;
      return {
        badge,
        title: t("settings.about.update.failed.title"),
        text: t("settings.about.update.failed.text", { reason }),
      };
    }
    case "untrusted":
      return {
        badge,
        title: t("settings.about.update.untrusted.title"),
        text: t("settings.about.update.untrusted.text"),
      };
    case "running":
      return {
        badge,
        title: t("settings.about.update.running.title"),
        text: t("settings.about.update.running.text"),
      };
    case "never":
      return {
        badge,
        title: t("settings.about.update.never.title"),
        text: t("settings.about.update.never.text"),
      };
  }
}

/** The update state in one row with the way to the Updates page; it starts no check (D3). */
function UpdateRow({
  state,
  failed,
  onRetry,
}: {
  state: UpdateState | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const { t, dateLocale, timeZone } = useI18n();
  const link = (
    <Link
      to="/admin/server/updates"
      className={buttonClass({ variant: "secondary", size: "small" })}
    >
      {t("settings.about.update.open")}
    </Link>
  );
  if (failed) {
    return (
      <Row
        density="comfortable"
        title={t("settings.about.update.loadFailed")}
        actions={
          <Button size="small" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }
  if (state === null) {
    return (
      <Row density="comfortable" aria-busy="true">
        <div className="about-update__wait">
          <Skeleton lines={2} />
        </div>
      </Row>
    );
  }
  const texts = updateTexts(t, state, (ms) => formatDateTime(ms, dateLocale, timeZone));
  return (
    <Row
      density="comfortable"
      className="about-update"
      data-state={state.kind}
      leading={
        <Badge tone="quiet">
          <span className="about-update__dot" data-tone={UPDATE_TONE[state.kind]} />
          {texts.badge}
        </Badge>
      }
      title={texts.title}
      meta={texts.text}
      actions={link}
    />
  );
}

/**
 * Diese Installation (frame 6): server, database and where the data directory is set for server
 * administrators; the browser and the interface for everyone; and the text the bug report gets.
 */
function InstallationCard({
  about,
  failed,
  serverAdmin,
  themeLabel,
  text,
  refused,
  previewRef,
}: {
  about: About | undefined;
  failed: boolean;
  serverAdmin: boolean;
  themeLabel: string;
  text: string;
  refused: boolean;
  previewRef: RefObject<HTMLDivElement | null>;
}) {
  const { t, language } = useI18n();
  const warnings = (about?.configWarnings ?? []).filter((code) => code in CONFIG_WARNING);
  const server = about === undefined ? null : serverLine(about);
  // While they load, a server admin's lines stand in their place, so nothing below moves.
  const wait = about === undefined && serverAdmin && !failed;
  const browser = browserLine(browserOf(navigator.userAgent));
  return (
    <Card title={t("settings.about.installation")} titleAs="h2" className="about-install">
      {warnings.length === 0 ? null : (
        <CardBody>
          {warnings.map((code) => (
            <Notice key={code} tone="warning" role="note">
              {t(CONFIG_WARNING[code] as MessageKey)}
            </Notice>
          ))}
        </CardBody>
      )}
      <List flush>
        {server === null && !wait ? null : (
          <Fact
            title={t("settings.about.server")}
            meta={t("settings.about.serverHint")}
            value={server}
          />
        )}
        {about?.database === undefined && !wait ? null : (
          <Fact
            title={t("settings.about.database")}
            meta={t("settings.about.databaseHint")}
            value={about?.database === undefined ? null : databaseName(about.database)}
          />
        )}
        {about?.dataDir === undefined && !wait ? null : (
          <Fact
            title={t("settings.about.dataDir")}
            meta={t("settings.about.dataDirHint")}
            value={
              about?.dataDir === undefined
                ? null
                : t(`settings.about.dataDir.${about.dataDir}` as MessageKey)
            }
          />
        )}
        <Fact
          title={t("settings.about.browser")}
          meta={t("settings.about.browserHint")}
          value={browser ?? t("settings.about.unknown")}
        />
        <Fact
          title={t("settings.about.interface")}
          value={t("settings.about.interfaceValue", {
            language: t(`language.${language}` as MessageKey),
            theme: themeLabel,
          })}
        />
      </List>
      <CardBody>
        <div ref={previewRef} className="about-preview">
          <Disclosure summary={t("settings.about.preview")}>
            <div className="about-preview__body">
              {refused ? <Notice role="status">{t("settings.about.copyRefused")}</Notice> : null}
              <pre className="about-preview__text" lang="en">
                {text}
              </pre>
            </div>
          </Disclosure>
        </div>
        {serverAdmin ? null : <Hint>{t("settings.about.adminsOnly")}</Hint>}
      </CardBody>
    </Card>
  );
}

/** The texts of the configuration warnings the server reports (docs/api/shell.md, "About"). */
const CONFIG_WARNING: Record<string, MessageKey> = {
  "config.database_password_in_file": "settings.about.warning.databasePasswordInFile",
};

/** One line of the installation; `null` as the value while it loads. */
function Fact({ title, meta, value }: { title: string; meta?: string; value: string | null }) {
  return (
    <Row density="comfortable" title={title} titleAs="h3" meta={meta}>
      {value === null ? (
        <div className="about-value about-value--wait" aria-busy="true">
          <Skeleton lines={1} />
        </div>
      ) : (
        <span className="about-value">{value}</span>
      )}
    </Row>
  );
}

/** Hilfe und Links (frame 2): the handbook inside Kalzit, then the places outside it. */
function LinksCard() {
  const { t, language } = useI18n();
  const handbook = useHandbookEnabled();
  return (
    <Card title={t("settings.about.links")} titleAs="h2">
      <List flush>
        {handbook ? (
          <Row
            density="comfortable"
            title={
              <HandbookLink target={HANDBOOK_START} className="about-link">
                {t("settings.about.handbook")}
              </HandbookLink>
            }
            meta={t("settings.about.handbookHint")}
          />
        ) : null}
        <Row
          density="comfortable"
          title={
            <ExternalLink href={websiteUrl(language)}>{t("settings.about.website")}</ExternalLink>
          }
          meta="kalzit.dev"
        />
        <Row
          density="comfortable"
          title={
            <ExternalLink href={REPOSITORY_URL}>{t("settings.about.sourceCode")}</ExternalLink>
          }
          meta="github.com/Kalzit-dev/Kalzit"
        />
        <Row
          density="comfortable"
          title={<ExternalLink href={ISSUES_URL}>{t("settings.about.issues")}</ExternalLink>}
          meta={t("settings.about.issuesHint")}
        />
        <Row
          density="comfortable"
          title={<ExternalLink href={SECURITY_URL}>{t("settings.about.security")}</ExternalLink>}
          meta={t("settings.about.securityHint")}
        />
      </List>
    </Card>
  );
}

/** Lizenz (frame 7): the license in two sentences, what it asks, and the shipped packages. */
function LicenseCard() {
  const { t } = useI18n();
  return (
    <Card title={t("settings.about.license")} titleAs="h2">
      <CardBody>
        <p className="about-license__name">{t("settings.about.licenseName")}</p>
        <Hint>
          {t("settings.about.licenseShort")} {t("settings.about.cleanRoomText")}
        </Hint>
        <ul className="about-links">
          <li>
            <ExternalLink href={withBase(LICENSE_TEXT_URL)}>
              {t("settings.about.licenseText")}
            </ExternalLink>
          </li>
          <li>
            <ExternalLink href={REPOSITORY_URL}>{t("settings.about.sourceCode")}</ExternalLink>
          </li>
        </ul>
        <Disclosure summary={t("settings.about.licenseAsks")}>
          <Hint className="about-disclosed">{t("settings.about.licenseNote")}</Hint>
        </Disclosure>
        <ThirdParty />
      </CardBody>
    </Card>
  );
}

/** Entries whose name, version or license contains every word of the query. */
export function filterLicenses(
  entries: readonly LicenseEntry[],
  query: string,
): readonly LicenseEntry[] {
  const words = normalize(query)
    .split(/\s+/)
    .filter((word) => word !== "");
  if (words.length === 0) {
    return entries;
  }
  return entries.filter((entry) => {
    const text = normalize(`${entry.name} ${entry.license} ${entry.version}`);
    return words.every((word) => text.includes(word));
  });
}

/** The third-party packages: closed with their count; open with search and 25 per page (D7). */
function ThirdParty() {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(query);
  const licenses = useQuery({
    queryKey: ["third-party-licenses"],
    queryFn: getLicenses,
    staleTime: Infinity,
    retry: false,
  });
  const all = licenses.data;
  const shown = all === undefined ? [] : filterLicenses(all, deferred);
  const pageCount = Math.max(1, Math.ceil(shown.length / LICENSES_PER_PAGE));
  const current = Math.min(page, pageCount);
  const rows = shown.slice((current - 1) * LICENSES_PER_PAGE, current * LICENSES_PER_PAGE);
  return (
    <Disclosure
      summary={
        <>
          {t("settings.about.thirdParty")}{" "}
          {all === undefined ? null : (
            <Badge tone="quiet">
              {t(all.length === 1 ? "settings.about.packagesOne" : "settings.about.packages", {
                count: all.length,
              })}
            </Badge>
          )}
        </>
      }
    >
      <div className="about-disclosed about-third-party">
        <Hint>{t("settings.about.thirdPartyLead")}</Hint>
        <p className="about-third-party__notices">
          <ExternalLink href={withBase(NOTICES_URL)}>{t("settings.about.notices")}</ExternalLink>
        </p>
        {licenses.isError ? (
          <Hint role="status">{t("settings.about.licensesMissing")}</Hint>
        ) : all === undefined ? (
          <Skeleton lines={3} />
        ) : (
          <>
            <ListToolbar>
              <ListSearch
                label={t("settings.about.licenseSearch")}
                placeholder={t("settings.about.licenseSearchPlaceholder")}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(1);
                }}
              />
              <ListToolbarEnd>
                <span className="about-third-party__count" role="status">
                  {t("settings.about.licenseCount", { shown: shown.length, total: all.length })}
                </span>
              </ListToolbarEnd>
            </ListToolbar>
            {shown.length === 0 ? (
              <Hint>{t("settings.about.licenseNone", { query: deferred.trim() })}</Hint>
            ) : (
              <>
                <Table stack aria-label={t("settings.about.licenseList")}>
                  <TableHead>
                    <TableRow>
                      <TableHeader>{t("settings.about.colName")}</TableHeader>
                      <TableHeader>{t("settings.about.colVersion")}</TableHeader>
                      <TableHeader>{t("settings.about.colLicense")}</TableHeader>
                      <TableHeader>{t("settings.about.colSource")}</TableHeader>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((entry) => (
                      <TableRow key={`${entry.source}:${entry.name}@${entry.version}`}>
                        <TableCell>{entry.name}</TableCell>
                        <TableCell label={t("settings.about.colVersion")}>
                          {entry.version}
                        </TableCell>
                        <TableCell label={t("settings.about.colLicense")}>
                          {entry.license === SEE_FILE
                            ? t("settings.about.licenseFile")
                            : entry.license}
                        </TableCell>
                        <TableCell label={t("settings.about.colSource")} muted>
                          {entry.source === "rust"
                            ? t("settings.about.sourceRust")
                            : t("settings.about.sourceNpm")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {pageCount > 1 ? (
                  <Pagination
                    page={current}
                    pageCount={pageCount}
                    label={t("settings.about.licenseList")}
                    onPrevious={() => setPage(current - 1)}
                    onNext={() => setPage(current + 1)}
                  />
                ) : null}
              </>
            )}
          </>
        )}
      </div>
    </Disclosure>
  );
}
