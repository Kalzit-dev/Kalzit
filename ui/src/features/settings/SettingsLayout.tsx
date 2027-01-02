import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { BackLink } from "../../components/BackLink";
import { Breadcrumbs, type Crumb } from "../../components/Breadcrumbs";
import { Combobox, ComboboxField, ComboboxList, ComboboxPopup } from "../../components/Combobox";
import { CutText } from "../../components/CutText";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { LabelledSelect } from "../../components/ListToolbar";
import { type PageFrame, PageFrameContext } from "../../components/pageFrame";
import { ActionBar } from "../../components/SaveBar";
import { SegmentedControl } from "../../components/SegmentedControl";
import { useCombobox } from "../../components/useCombobox";
import {
  loadAllLanguages,
  type MessageKey,
  type Translate,
  useI18n,
  useLoadedCatalogs,
} from "../../i18n/i18n";
import { revealInside } from "../../lib/revealInside";
import { readPreference, writePreference } from "../../lib/storage";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import { OrgUnavailable } from "../../org/OrgUnavailable";
import { useCurrentOrg, useOrgLoadFailure, useOrgPermissions } from "../../org/useOrg";
import { useCrumbTitle } from "../../shell/crumbTitle";
import { usePhone } from "../../styles/breakpoints";
import { canOpenAdministration } from "../admin/visibility";
import {
  columnWidth,
  FRAME_SECTIONS,
  type FrameSection,
  framePath,
  frameSectionAt,
  type Level,
  levelAt,
  mayOpen,
  settingsSectionPath,
  standsAlone,
  visibleSections,
} from "./frame";
import { buildIndex, type SearchEntry, search } from "./search";
import { SECTIONS, type SectionDef, type SettingsAccess } from "./sections";
import "./settings.css";

export function useSettingsAccess(): SettingsAccess {
  const permissions = useOrgPermissions();
  const org = useCurrentOrg();
  return { permissions, orgId: org?.id };
}

/** A settings section's name as the search lists it: the organization's carries its name. */
export function sectionLabel(
  t: Translate,
  section: SectionDef,
  orgName: string | undefined,
): string {
  if (section.id === "organization" && orgName !== undefined) {
    return t("settings.section.organization.label", { name: orgName });
  }
  return t(section.label);
}

type AdminLevel = Exclude<Level, "account">;

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Opened from the phone's list of sections, which is the entry before in the history. */
    fromSettingsList?: boolean;
  }
}

/** The section of each level opened last, so the switch and "Verwaltung" return to it. */
const LAST_KEY = "kalzit.settings.last.";
const LAST_LEVEL_KEY = "kalzit.settings.lastLevel";

function remembered(level: AdminLevel, access: SettingsAccess): FrameSection | undefined {
  const slug = readPreference(`${LAST_KEY}${level}`);
  const sections = visibleSections(level, access);
  return sections.find((section) => section.slug === slug) ?? sections[0];
}

/** Where Verwaltung, or one of its levels, opens: the section used last, else the first. */
function startOf(level: AdminLevel | undefined, access: SettingsAccess): string | undefined {
  const last = readPreference(LAST_LEVEL_KEY);
  const order: AdminLevel[] =
    level !== undefined ? [level] : last === "server" ? ["server", "org"] : ["org", "server"];
  for (const candidate of order) {
    const section = remembered(candidate, access);
    if (section !== undefined) {
      return framePath(section);
    }
  }
  return undefined;
}

/** The place `/admin`, `/admin/org`, `/admin/server` or `/account` starts; none for a section. */
function startedPlace(pathname: string): "admin" | "account" | undefined {
  if (/^\/admin(\/(org|server))?\/?$/.test(pathname)) {
    return "admin";
  }
  return /^\/account\/?$/.test(pathname) ? "account" : undefined;
}

/** A place or a level of it, no section. */
function atStart(pathname: string): boolean {
  return startedPlace(pathname) !== undefined;
}

/** The level of Verwaltung used last, for `/admin` itself. */
function lastLevel(): AdminLevel {
  return readPreference(LAST_LEVEL_KEY) === "server" ? "server" : "org";
}

/** The levels of Verwaltung the person sees, in the switch's order. */
function adminLevels(access: SettingsAccess): AdminLevel[] {
  if (!canOpenAdministration(access.permissions)) {
    return [];
  }
  return (["org", "server"] as const).filter((level) => visibleSections(level, access).length > 0);
}

/** Verwaltung: the organization and the server, one level at a time. */
export function AdminFrame() {
  return <SettingsFrame place="admin" />;
}

/** Konto: the person's own settings. */
export function AccountFrame() {
  return <SettingsFrame place="account" />;
}

/**
 * The frame of both places (board SettingsRedesign2, frames 3 and 5): the section list with its
 * groups next to the main navigation, the level switch and the search above it, and the section
 * in one column that grows with the room up to the width of a list page (owner decision of
 * 2026-12-15, in place of D10's fixed 44rem). Each section has its own address; the list shows
 * only what the person may open.
 *
 * On a phone the two are pages of their own (frame 13): the list at the address of the place or
 * its level, and the section alone, with a bar that leads back to the list. The shell's top bar
 * names the section, and its actions stand in a bar at the window's lower edge.
 */
function SettingsFrame({ place }: { place: "admin" | "account" }) {
  const { t } = useI18n();
  const access = useSettingsAccess();
  const { permissions } = access;
  const org = useCurrentOrg();
  const router = useRouter();
  const { pathname, state } = useLocation();
  const current = frameSectionAt(pathname);
  const administrator = canOpenAdministration(permissions);
  // The organization's record did not load: its permissions count as none, which would send an
  // org admin to a read page or show "No access" until a retry answers. A server admin keeps the
  // administration either way.
  const orgLoad = useOrgLoadFailure();
  const orgFailed = place === "admin" && orgLoad.failed && !permissions.isServerAdmin;
  const levelsShown = (place === "account" ? ["account"] : adminLevels(access)).join(" ");
  const wanted = place === "account" ? "account" : (levelAt(pathname) ?? lastLevel());
  const levels = useMemo(
    () => (levelsShown === "" ? [] : (levelsShown.split(" ") as Level[])),
    [levelsShown],
  );
  const level = wanted !== undefined && levels.includes(wanted) ? wanted : levels[0];
  // A page open to more people than see it listed stands alone for them (About from Help).
  const alone = permissions.loaded && standsAlone(current, access);
  // Kept as the same arrays while the same sections show: the shell draws the page again for
  // reasons of its own, and the list need not follow when nothing in it changed.
  const sectionsShown =
    level === undefined || alone
      ? ""
      : visibleSections(level, access)
          .map((section) => section.slug)
          .join(" ");
  const sections = useMemo(() => {
    const slugs = new Set(sectionsShown.split(" "));
    return FRAME_SECTIONS.filter((section) => section.level === level && slugs.has(section.slug));
  }, [level, sectionsShown]);

  const phone = usePhone();
  const listPage = phone && atStart(pathname) && sections.length > 0;
  // A page below a section (one team) brings its own way back to it.
  const backTo =
    phone &&
    !atStart(pathname) &&
    sections.length > 0 &&
    (current === undefined || pathname === framePath(current))
      ? level
      : undefined;
  const focusAfterOpening = useFocusAfterOpening(phone);

  /** Back in the history where the list is the entry before, so it is not in there twice. */
  function onBack(event: MouseEvent<HTMLAnchorElement>) {
    const elsewhere = event.metaKey || event.altKey || event.ctrlKey || event.shiftKey;
    if (state.fromSettingsList === true && !elsewhere) {
      event.preventDefault();
      router.history.back();
    }
  }

  // The place of the page's actions on a phone. Outside the frame: in older browsers a size
  // container is what a fixed bar inside it would be placed in.
  const [actionsPlace, setActionsPlace] = useState<HTMLElement | null>(null);
  const pageFrame = useMemo<PageFrame | null>(
    () =>
      phone
        ? {
            placeActions: (actions) =>
              actionsPlace === null
                ? null
                : createPortal(
                    <ActionBar label={t("settings.frame.actions")}>{actions}</ActionBar>,
                    actionsPlace,
                  ),
          }
        : null,
    [phone, actionsPlace, t],
  );

  // The section opened last on each level, for the switch and the next visit.
  const opened = current !== undefined && permissions.loaded && current.visible(access);
  useEffect(() => {
    if (!opened || current === undefined || current.level === "account") {
      return;
    }
    writePreference(`${LAST_KEY}${current.level}`, current.slug);
    writePreference(LAST_LEVEL_KEY, current.level);
  }, [opened, current]);

  // Members and Teams have read pages outside the administration for everyone else (board
  // Access084, D6): a link into the administration leads there instead of to "No access".
  if (place === "admin" && permissions.loaded && !administrator && !orgFailed) {
    const read = readPageOf(pathname);
    if (read !== null) {
      return read;
    }
  }

  let body: ReactNode = null;
  if (!permissions.loaded) {
    // Nothing until the permissions are known, so a permitted person never sees "No access".
  } else if (orgFailed) {
    body = <OrgUnavailable onRetry={orgLoad.retry} />;
  } else if (
    place === "admin" &&
    !administrator &&
    !(current !== undefined && mayOpen(current, access))
  ) {
    body = (
      <EmptyState icon="lock" title={t("admin.forbidden.title")}>
        {t("admin.forbidden.text")}
      </EmptyState>
    );
  } else if (!listPage) {
    body = <Outlet />;
  }
  const list = permissions.loaded && !orgFailed && listPage;

  return (
    <PageFrameContext value={pageFrame}>
      <FrameCrumbs
        place={place}
        level={level}
        current={current}
        orgName={org?.name}
        alone={alone}
      />
      <div className="settings-frame">
        {backTo === undefined ? null : (
          <div className="settings-back">
            <BackLink
              link={{ to: (backTo === "account" ? "/account" : `/admin/${backTo}`) as "/" }}
              label={t("settings.frame.back", { name: levelName(t, backTo, org?.name) })}
              onClick={onBack}
            >
              <CutText className="truncate" text={levelName(t, backTo, org?.name)} />
            </BackLink>
          </div>
        )}
        <div className="settings" data-nav={sections.length === 0 || phone ? "none" : undefined}>
          {list ? <StartHeading place={place} /> : null}
          {sections.length === 0 || level === undefined || (phone && !list) ? null : (
            <SectionList
              place={place}
              level={level}
              levels={levels}
              sections={sections}
              current={current}
              orgName={org?.name}
              asPage={phone}
              onOpened={focusAfterOpening}
            />
          )}
          {body === null ? null : (
            <div className="settings-main">
              <div className="settings-column" data-width={columnWidth(pathname)}>
                {body}
              </div>
            </div>
          )}
        </div>
      </div>
      {phone ? <div ref={setActionsPlace} className="settings-actions-place" /> : null}
    </PageFrameContext>
  );
}

/** The list as a page: its name for screen readers and the window; the top bar shows it. */
function StartHeading({ place }: { place: "admin" | "account" }) {
  const { t } = useI18n();
  const title = place === "account" ? "settings.frame.account" : "admin.title";
  useDocumentTitle(title);
  return <h1 className="visually-hidden">{t(title)}</h1>;
}

/** The entry of a section in the list; compared, as an address may hold quotes. */
function sectionLink(root: ParentNode, path: string): HTMLElement | null {
  return (
    [...root.querySelectorAll<HTMLElement>(".settings-nav__link[data-section]")].find(
      (entry) => entry.dataset.section === path,
    ) ?? null
  );
}

/** The heading of the section that is open. */
function sectionTitle(): HTMLElement | null {
  const title = document.querySelector<HTMLElement>(".settings-column h1");
  if (title !== null && !title.hasAttribute("tabindex")) {
    title.tabIndex = -1;
  }
  return title;
}

/** The name of a level: the organization's own name, or Server. */
function levelName(t: Translate, level: Level, orgName: string | undefined): string {
  if (level === "org") {
    return orgName ?? t("settings.frame.level.org");
  }
  return level === "server" ? t("settings.frame.level.server") : t("settings.frame.account");
}

function SectionList({
  place,
  level,
  levels,
  sections,
  current,
  orgName,
  asPage,
  onOpened,
}: {
  place: "admin" | "account";
  level: Level;
  levels: readonly Level[];
  sections: readonly FrameSection[];
  current: FrameSection | undefined;
  orgName: string | undefined;
  /** The list is a page of its own (a phone) instead of standing beside the section. */
  asPage: boolean;
  onOpened: OnOpened;
}) {
  const { t } = useI18n();
  const access = useSettingsAccess();
  const navigate = useNavigate();
  const listRef = useRef<HTMLUListElement>(null);
  const currentPath = current === undefined ? undefined : framePath(current);
  const shown = sections.map((section) => section.slug).join(" ");

  // The list scrolls on its own below the switch and the search (D4); the current entry stays in
  // view. Again once the permissions have arrived, since they add the sections above it.
  useEffect(() => {
    if (shown === "" || currentPath === undefined) return;
    // The list is what scrolls, not the navigation around it (final UI run FR-6).
    const list = listRef.current;
    if (list === null) return;
    const link = sectionLink(list, currentPath);
    if (link !== null) {
      revealInside(list, link);
    }
  }, [currentPath, shown]);

  function onListKey(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    const links = [...(listRef.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (index === -1) {
      return;
    }
    event.preventDefault();
    const next =
      links[(index + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length];
    next?.focus();
  }

  function switchTo(next: AdminLevel) {
    if (asPage) {
      // The other level's list; the way back from it leaves the place, not the switch.
      writePreference(LAST_LEVEL_KEY, next);
      void navigate({ to: `/admin/${next}` as "/", replace: true });
      return;
    }
    const target = startOf(next, access);
    if (target !== undefined) {
      void navigate({ to: target as "/" });
    }
  }

  /**
   * A section opened with the mouse or a tap takes the focus to its title: the entry keeps none,
   * so the browser draws no focus ring around it at the next key press (scrolling with the arrow
   * keys, say), the arrow keys scroll the section instead of moving through the list, and Tab
   * goes on from the section's top. A click from the keyboard (Enter) keeps the focus on the
   * entry; `detail` counts pointer clicks. A list that is a page of its own leaves with its
   * entries, so there the title always takes it.
   */
  function onOpen(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.detail === 0 && !asPage) {
      return;
    }
    event.currentTarget.blur();
    onOpened(path, sectionTitle);
  }

  // Consecutive sections of one group under its small heading; the account has no groups.
  const groups: { group: MessageKey | undefined; sections: FrameSection[] }[] = [];
  for (const section of sections) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.group === section.group) {
      last.sections.push(section);
    } else {
      groups.push({ group: section.group, sections: [section] });
    }
  }

  return (
    <nav
      className={asPage ? "settings-nav settings-nav--page" : "settings-nav"}
      aria-label={t(place === "account" ? "settings.frame.accountNav" : "settings.frame.adminNav")}
    >
      <div className="settings-nav__top">
        {place === "admin" ? (
          levels.length > 1 ? (
            <div className="settings-nav__levels">
              <SegmentedControl<AdminLevel>
                label={t("settings.frame.level.label")}
                value={level as AdminLevel}
                options={[
                  { value: "org", label: t("settings.frame.level.org") },
                  { value: "server", label: t("settings.frame.level.server") },
                ]}
                onChange={switchTo}
              />
            </div>
          ) : (
            // Who sees one level only sees its name, not a switch (board #441, frame 7).
            <p className="settings-nav__level truncate" title={levelName(t, level, orgName)}>
              {levelName(t, level, orgName)}
            </p>
          )
        ) : null}
        <SettingsSearch
          access={access}
          orgName={orgName}
          listLevel={asPage ? level : undefined}
          onOpened={onOpened}
        />
        {asPage ? null : (
          <div className="settings-nav__pick">
            <LabelledSelect
              label={t("settings.sectionSelect")}
              long
              className="settings-nav__select"
              value={currentPath ?? ""}
              onChange={(next) => void navigate({ to: next as "/" })}
            >
              {currentPath === undefined ? <option value="" /> : null}
              {groups.map(({ group, sections: inGroup }) => {
                const options = inGroup.map((section) => (
                  <option key={section.slug} value={framePath(section)}>
                    {t(section.label)}
                  </option>
                ));
                return group === undefined ? (
                  options
                ) : (
                  <optgroup key={group} label={t(group)}>
                    {options}
                  </optgroup>
                );
              })}
            </LabelledSelect>
          </div>
        )}
      </div>
      <ul
        className="settings-nav__list"
        ref={listRef}
        onKeyDown={onListKey}
        data-scroll-nested={
          asPage
            ? undefined
            : "the section list stays beside the section and scrolls its groups on its own (D4); the page scrolls the section"
        }
      >
        {groups.map(({ group, sections: inGroup }, index) => {
          const headingId = `settings-group-${level}-${index}`;
          const links = inGroup.map((section) => {
            const path = framePath(section);
            return (
              <li key={section.slug}>
                <Link
                  to={path as "/"}
                  state={asPage ? { fromSettingsList: true } : {}}
                  className="settings-nav__link"
                  data-section={path}
                  aria-current={path === currentPath ? "page" : undefined}
                  onClick={(event) => onOpen(event, path)}
                >
                  <span className="truncate" title={t(section.label)}>
                    {t(section.label)}
                  </span>
                  {asPage ? <Icon name="chevron" /> : null}
                </Link>
              </li>
            );
          });
          return group === undefined ? (
            <li key="sections" className="settings-nav__group">
              <ul>{links}</ul>
            </li>
          ) : (
            <li key={group} className="settings-nav__group">
              <span className="settings-nav__heading" id={headingId}>
                {t(group)}
              </span>
              <ul aria-labelledby={headingId}>{links}</ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** How long a page may take to show what the focus goes to, in frames. */
const FOCUS_WAIT_FRAMES = 120;

/** Told which section is being opened and what takes the focus there. */
type OnOpened = (path: string, find: () => HTMLElement | null) => void;

/**
 * Moves the focus once the next page has drawn (a page of its own, such as Members, loads
 * first): in a section that was opened, to what `find` returns there (its title); in the phone's
 * list, to the entry of the section one came from, by the line at the section's top as by the
 * browser's Back. A focus that went somewhere on purpose meanwhile stays there. A section that
 * did not open, because its page asked about unsaved changes and was kept, takes no focus later:
 * only the next page that draws counts, and only when it is that section.
 */
function useFocusAfterOpening(phone: boolean): OnOpened {
  const router = useRouter();
  const opening = useRef<{ path: string; find: () => HTMLElement | null }>(undefined);
  useEffect(() => {
    let gone = false;
    let frame = 0;
    function moveTo(find: () => HTMLElement | null, left: number) {
      frame = requestAnimationFrame(() => {
        const target = find();
        const free = document.activeElement === document.body || document.activeElement === null;
        if (target !== null && free) {
          target.focus({ preventScroll: target.tagName === "H1" });
        } else if (target === null && free && left > 0) {
          moveTo(find, left - 1);
        }
      });
    }
    const stop = router.subscribe("onRendered", ({ fromLocation, toLocation }) => {
      if (gone) {
        stop();
      }
      const next = opening.current;
      opening.current = undefined;
      // The page itself changed its address (a tab in the hash): nothing was opened or left.
      if (next === undefined && fromLocation?.pathname === toLocation.pathname) {
        return;
      }
      cancelAnimationFrame(frame);
      // Back before the section had drawn: the router then names the list as the page left.
      const left = next?.path ?? fromLocation?.pathname;
      const from = left === undefined ? undefined : frameSectionAt(left);
      if (next?.path === toLocation.pathname) {
        moveTo(next.find, FOCUS_WAIT_FRAMES);
      } else if (phone && from !== undefined && atStart(toLocation.pathname)) {
        moveTo(() => sectionLink(document, framePath(from)), FOCUS_WAIT_FRAMES);
      }
    });
    return () => {
      gone = true;
      // The search of Verwaltung also opens sections of Konto: this frame leaves before that
      // page has drawn, and still sees it through.
      if (opening.current === undefined) {
        stop();
      }
    };
  }, [phone, router]);
  return (path, find) => {
    opening.current = { path, find };
  };
}

/** The read page in place of an administration page for Members or Teams, else null. */
function readPageOf(pathname: string) {
  if (pathname === "/admin/org/members") {
    return <Navigate to="/members" replace />;
  }
  if (pathname === "/admin/org/teams") {
    return <Navigate to="/teams" replace />;
  }
  const team = /^\/admin\/org\/teams\/([^/]+)$/.exec(pathname)?.[1];
  return team === undefined ? null : (
    <Navigate to="/teams/$teamId" params={{ teamId: decodeURIComponent(team) }} replace />
  );
}

/**
 * Where the page lies: Verwaltung, the level (the organization's name or Server), the section and
 * a page below it (one team); Konto and the section. A section the person may not open is not
 * named.
 */
function FrameCrumbs({
  place,
  level,
  current,
  orgName,
  alone,
}: {
  place: "admin" | "account";
  level: Level | undefined;
  current: FrameSection | undefined;
  orgName: string | undefined;
  /** The page stands alone: the path is its name only. */
  alone: boolean;
}) {
  const { t } = useI18n();
  const access = useSettingsAccess();
  const { pathname } = useLocation();
  const page = useCrumbTitle();
  const phone = usePhone();
  if (alone && current !== undefined) {
    return <Breadcrumbs crumbs={[{ label: t(current.label) }]} />;
  }
  // Who may not open Verwaltung (an editor on a page a permission of its own opens, or anyone
  // on "No access") gets no crumb that leads there or to a level of it: both would show "No
  // access". Until the permissions are known, Verwaltung stands as for those who may.
  const outsider =
    place === "admin" && access.permissions.loaded && !canOpenAdministration(access.permissions);
  const crumbs: Crumb[] = outsider
    ? []
    : [
        place === "account"
          ? { label: t("settings.frame.account"), link: { to: "/account" } }
          : { label: t("admin.title"), link: { to: "/admin" } },
      ];
  const named =
    current !== undefined && access.permissions.loaded && mayOpen(current, access)
      ? current
      : undefined;
  if (place === "admin" && !outsider && named !== undefined && level === named.level) {
    // A phone shows only the level above the page's name, so it carries the place too.
    const name = levelName(t, named.level, orgName);
    crumbs.push({
      label: phone ? `${t("admin.title")} · ${name}` : name,
      link: { to: `/admin/${named.level}` as "/" },
    });
  }
  if (named !== undefined) {
    const path = framePath(named);
    if (pathname === path) {
      crumbs.push({ label: t(named.label) });
    } else {
      crumbs.push(
        { label: t(named.label), link: { to: path as "/" } },
        { label: page ?? t("shell.breadcrumbs.detail") },
      );
    }
  }
  // The place alone is the current page when nothing else is named; for who may not open the
  // place, the page's own heading says where they are ("No access").
  if (crumbs.length === 1) {
    const [only] = crumbs;
    return <Breadcrumbs crumbs={only === undefined ? [] : [{ label: only.label }]} />;
  }
  return <Breadcrumbs crumbs={crumbs} />;
}

/**
 * `/admin`, `/admin/org` and `/admin/server`: the section used last on the level, else its first
 * (board #441, decision 2). Someone who may open the administration but none of its sections
 * is told so.
 */
export function AdminStart() {
  const { t } = useI18n();
  const access = useSettingsAccess();
  const { pathname } = useLocation();
  // The address changes before the page does: on a phone the list gives way to this page while the
  // section it opens still loads. Then someone is on the way already, there or to Konto, and must
  // not be sent back.
  if (!access.permissions.loaded || startedPlace(pathname) !== "admin") {
    return null;
  }
  const level = levelAt(pathname);
  const target = startOf(level === "account" ? undefined : level, access);
  if (target === undefined) {
    return (
      <EmptyState icon="lock" title={t("admin.overview.emptyTitle")}>
        {t("admin.overview.emptyText")}
      </EmptyState>
    );
  }
  return <Navigate to={target as "/"} replace />;
}

/** `/account`: Profile and language. */
export function AccountStart() {
  const { pathname } = useLocation();
  // As in AdminStart: not while someone is on the way to a section or to Verwaltung.
  return startedPlace(pathname) === "account" ? (
    <Navigate to="/account/$section" params={{ section: "profile" }} replace />
  ) : null;
}

/**
 * `/settings`, the start of the earlier settings page: Verwaltung for who may open it, else the
 * account.
 */
export function LegacySettingsStart() {
  const permissions = useOrgPermissions();
  const orgLoad = useOrgLoadFailure();
  if (!permissions.loaded) {
    return null;
  }
  // Without the organization's answer the choice would be a guess that a retry could undo.
  if (orgLoad.failed && !permissions.isServerAdmin) {
    return <OrgUnavailable onRetry={orgLoad.retry} />;
  }
  return canOpenAdministration(permissions) ? (
    <Navigate to="/admin" replace />
  ) : (
    <Navigate to="/account/$section" params={{ section: "profile" }} replace />
  );
}

/**
 * The most results the search shows. The list does not scroll inside the scrolling page: as many
 * as fit under the field in a window of laptop height, the best first; a line under them says
 * how many matched in all, and more words narrow it.
 */
const SEARCH_SHOWN = 8;

/**
 * The search field with its results as a list box: arrows move, Enter opens the setting (its
 * section, scrolled to the row, which is marked for a moment), Escape clears. It finds settings
 * of the account, the organization and the server, as far as the person may open them.
 */
function SettingsSearch({
  access,
  orgName,
  listLevel,
  onOpened,
}: {
  access: SettingsAccess;
  orgName: string | undefined;
  /** The level whose list this stands on as a page of its own (a phone). */
  listLevel: Level | undefined;
  onOpened: OnOpened;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  // The search finds a setting by its words in both languages; the one not shown loads here,
  // and the index is built again once it arrives.
  const texts = useLoadedCatalogs();
  useEffect(() => {
    loadAllLanguages().catch(() => undefined);
  }, []);
  const open = query.trim() !== "";
  // Built only while something is typed: the list sits next to every section, also the long
  // lists, and a render of the frame should not pay for the index of all settings.
  const found = open
    ? search(buildIndex(SECTIONS, access, texts), query, Number.POSITIVE_INFINITY)
    : [];
  const results = found.slice(0, SEARCH_SHOWN);

  function go(entry: SearchEntry) {
    const path = entry.page ?? settingsSectionPath(entry.sectionId, access);
    setQuery("");
    if (path === undefined) {
      return;
    }
    // The list leaves with its search field. A setting's row takes the focus itself; a section
    // found by its name gives it to its title, as when it is opened from the list.
    if (listLevel !== undefined && entry.rowId === "") {
      onOpened(path, sectionTitle);
    }
    void navigate({
      to: path as "/",
      ...(entry.rowId === "" ? {} : { hash: entry.rowId }),
      state:
        listLevel !== undefined && frameSectionAt(path)?.level === listLevel
          ? { fromSettingsList: true }
          : {},
    });
  }

  function label(entry: SearchEntry): string {
    if (entry.title === "settings.section.organization.labelPlain" && orgName !== undefined) {
      return t("settings.section.organization.label", { name: orgName });
    }
    return t(entry.title);
  }

  function section(entry: SearchEntry): string {
    return entry.section === "settings.section.organization.labelPlain" && orgName !== undefined
      ? t("settings.section.organization.label", { name: orgName })
      : t(entry.section);
  }

  const combobox = useCombobox({
    groups: [
      {
        key: "results",
        options: results.map((entry) => ({ key: `${entry.sectionId}#${entry.rowId}`, entry })),
      },
    ],
    onChoose: ({ entry }) => go(entry),
    search: query,
    open,
    onEscape: query === "" ? undefined : () => setQuery(""),
  });

  return (
    <Combobox className="settings-search">
      <ComboboxField
        combobox={combobox}
        label={t("settings.search.label")}
        placeholder={t("settings.search.placeholder")}
        value={query}
        onValueChange={setQuery}
        // A field half under the top bar stays where it is on focus; this brings it clear, ring
        // included (the page's scroll padding).
        onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: "nearest" })}
        clearable
      />
      <ComboboxPopup open={open}>
        <ComboboxList
          combobox={combobox}
          label={t("settings.search.results")}
          renderOption={({ entry }) => (
            <>
              <span className="settings-search__title">{label(entry)}</span>
              {entry.rowId === "" ? null : (
                <span className="settings-search__section">{section(entry)}</span>
              )}
            </>
          )}
        />
        <div className="live-region" role="status">
          {found.length > results.length ? (
            <p className="settings-search__more">
              {t("settings.search.more", { shown: results.length, count: found.length })}
            </p>
          ) : null}
          {open && results.length === 0 ? (
            <p className="settings-search__none">
              {t("settings.search.none", { query: query.trim() })}
            </p>
          ) : null}
        </div>
      </ComboboxPopup>
    </Combobox>
  );
}
