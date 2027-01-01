import { queryOptions, type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useContext, useEffect } from "react";
import { expectShape, isRecord, request } from "../api/client";
import { type Language, useI18n } from "../i18n/i18n";
import {
  type RegionalFormat,
  regionalFormatOf,
  setDefaultRegionalFormat,
} from "../lib/regionalFormat";
import { writePreference } from "../lib/storage";
import { setDefaultTimeSettings, WEEK_STARTS, type WeekStart } from "../lib/timeSettings";
import { applyDefaultTheme, showSignInScheme } from "../theme/theme";
import { DEFAULT_PRODUCT_NAME, logoUrlFor, setBrand } from "./brand";
import { START_PAGES, type StartPage } from "./contrast";
import { lookFrom, setLook, showLook } from "./look";
import { type SignInDesign, STANDARD_DESIGN, signInDesignFrom } from "./signInDesign";
import { SignInPreviewContext } from "./signInPreview";

/**
 * The brand and look from the server (docs/api/settings-dashboards.md, "Appearance and brand"):
 * `GET /api/branding` before and after sign-in, `GET /api/orgs/{orgId}/appearance` for the
 * organization the user works in, whose own values win over the server's.
 */

export interface Branding {
  productName: string;
  logo: { contentType: string; sha256: string } | null;
  signIn: SignInTexts;
  defaultTheme: string;
  /** The default light and dark variant of the theme (tokens.css, data-light and data-dark). */
  defaultThemeLight: string;
  defaultThemeDark: string;
  accent: unknown;
  density: unknown;
  fontSize: unknown;
  /** Whether the app shows the built-in handbook (`appearance.handbook`); on for older servers. */
  handbook: boolean;
}

export interface SignInTexts {
  welcome: string;
  notice: string;
  /** The line above the form: organization and server name, empty unless an admin set them. */
  organization: string;
  serverName: string;
  /** Whether the pages before sign-in say one line about the product while no notice is set. */
  productLine: boolean;
  /** Whether the panel next to the form shows its picture (`signin.backdrop`); on for older servers. */
  backdrop: boolean;
  /** Failed sign-ins before a lockout, and the minutes it lasts; null from older servers. */
  maxFailures: number | null;
  lockMinutes: number | null;
  /** Layout, picture, colors, footer and announcement (docs/api/sign-in-page.md). */
  design: SignInDesign;
}

export interface OrgAppearance {
  accent: unknown;
  density: unknown;
  fontSize: unknown;
  startPage: StartPage;
  /** An IANA zone, or null for the browser's. */
  timeZone: string | null;
  weekStart: WeekStart;
  /** How dates and times are written for members without their own choice; null: the browser's. */
  regionalFormat: RegionalFormat | null;
  /** The start dashboard of the member's team (RG-42), for members without their own. */
  teamStartDashboardId?: string | null | undefined;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** The brand, with the texts of the sign-in page in one language. */
export async function fetchBranding(language: Language): Promise<Branding> {
  // Sessionless: the sign-in page shows it, also while a session ends.
  const value = expectShape(
    await request("GET", `/api/branding?lang=${language}`, undefined, { sessionless: true }),
    isRecord,
    "branding",
  );
  const logo = value.logo;
  const signIn = isRecord(value.signIn) ? value.signIn : {};
  const name = text(value.productName).trim();
  return {
    productName: name === "" ? DEFAULT_PRODUCT_NAME : name,
    logo:
      isRecord(logo) && typeof logo.sha256 === "string"
        ? { contentType: text(logo.contentType), sha256: logo.sha256 }
        : null,
    signIn: {
      welcome: text(signIn.welcome),
      notice: text(signIn.notice),
      organization: text(signIn.organization).trim(),
      serverName: text(signIn.serverName).trim(),
      productLine: signIn.productLine === true,
      backdrop: signIn.backdrop !== false,
      maxFailures: count(signIn.maxFailures),
      lockMinutes: count(signIn.lockMinutes),
      design: signInDesignFrom(signIn),
    },
    defaultTheme: text(value.defaultTheme, "system"),
    defaultThemeLight: text(value.defaultThemeLight, "light"),
    defaultThemeDark: text(value.defaultThemeDark, "dark"),
    accent: value.accent,
    density: value.density,
    fontSize: value.fontSize,
    handbook: value.handbook !== false,
  };
}

export async function fetchOrgAppearance(
  orgId: string,
  signal?: AbortSignal,
): Promise<OrgAppearance> {
  const value = expectShape(
    await request("GET", `/api/orgs/${encodeURIComponent(orgId)}/appearance`, undefined, {
      signal,
    }),
    isRecord,
    "appearance",
  );
  const zone = text(value.timeZone, "browser");
  return {
    accent: value.accent,
    density: value.density,
    fontSize: value.fontSize,
    startPage: START_PAGES.find((page) => page === value.startPage) ?? "home",
    timeZone: zone === "browser" ? null : zone,
    weekStart: WEEK_STARTS.find((start) => start === value.weekStart) ?? "monday",
    regionalFormat: regionalFormatOf(value.regionalFormat),
    teamStartDashboardId:
      typeof value.teamStartDashboardId === "string" ? value.teamStartDashboardId : null,
  };
}

/**
 * The browser's note of whether the server shows Kalzit's picture next to the sign-in form ("on"),
 * none ("off") or an own one or no panel ("own"), for the first paint of the next visit: a copy of
 * the last answer, never a preference.
 */
export const SIGN_IN_PICTURE_KEY = "kalzit.signInPicture";

/** The brand in every language, for a change that makes the answers old. */
export const BRANDING_KEY = ["branding"] as const;

export function brandingIn(language: Language) {
  return queryOptions({
    queryKey: [...BRANDING_KEY, language],
    queryFn: () => fetchBranding(language),
    staleTime: 60_000,
  });
}

/** The brand in the language the page shows; while another language loads, the one before. */
export function useBranding(): UseQueryResult<Branding> {
  const { language } = useI18n();
  return useQuery({ ...brandingIn(language), placeholderData: (before) => before });
}

export function orgAppearanceQuery(orgId: string) {
  return queryOptions({
    queryKey: ["appearance", orgId],
    // With the signal, signing out (which cancels every query) stops the request itself, so it
    // is not answered with 401 once the session has ended.
    queryFn: ({ signal }) => fetchOrgAppearance(orgId, signal),
    staleTime: 60_000,
  });
}

function applyBranding(branding: Branding): void {
  setBrand({
    productName: branding.productName,
    logoUrl: branding.logo === null ? null : logoUrlFor(branding.logo.sha256),
  });
}

/** The design of a page before sign-in: the admin's, or the standard one with the same links. */
export function designOf(branding: Branding | undefined, standard: boolean): SignInDesign {
  if (branding === undefined) {
    return STANDARD_DESIGN;
  }
  const { design } = branding.signIn;
  return standard ? { ...STANDARD_DESIGN, links: design.links } : design;
}

/**
 * For the pages before sign-in: the server's brand and look, with the accent and the light or
 * dark an admin chose for these pages alone. `standard` leaves both out (`/anmelden/lokal`,
 * setup, errors). The preview in the settings reads the brand and changes nothing around it.
 */
export function useBrandingSync(standard = false): Branding | undefined {
  const branding = useBranding();
  const previewed = useContext(SignInPreviewContext) !== null;
  useEffect(() => {
    if (branding.data !== undefined && !previewed) {
      applyBranding(branding.data);
      const { accent, scheme } = designOf(branding.data, standard);
      if (accent === null) {
        setLook(lookFrom(branding.data));
      } else {
        // Not remembered: after sign-in the app has the server's accent from its first frame.
        showLook(lookFrom({ ...branding.data, accent }), scheme === "visitor" ? undefined : scheme);
      }
      showSignInScheme(scheme === "visitor" ? null : scheme, !standard);
      // A cached server fact, not a choice of the person: the storage helper only keeps it safe.
      const { backdrop, design } = branding.data.signIn;
      writePreference(
        SIGN_IN_PICTURE_KEY,
        design.picture !== null || design.layout === "none" ? "own" : backdrop ? "on" : "off",
      );
      // Before sign-in there are no account preferences: the server's default theme and its
      // variants stand in for a visitor who chose none in this browser. The language stays the
      // browser's own, which says more about an unknown visitor; after sign-in the server's
      // default applies to accounts without a language of their own.
      applyDefaultTheme(
        branding.data.defaultTheme,
        branding.data.defaultThemeLight,
        branding.data.defaultThemeDark,
      );
    }
  }, [branding.data, standard, previewed]);
  // The app and the other pages follow the visitor's own choice again.
  useEffect(() => (previewed ? undefined : () => showSignInScheme(null, false)), [previewed]);
  return branding.data;
}

/**
 * For the signed-in app: the brand, and the look and time defaults of the organization the user
 * works in (the server's where they belong to none).
 */
export function useAppearanceSync(orgId: string | undefined): void {
  const branding = useBranding();
  const org = useQuery({ ...orgAppearanceQuery(orgId ?? ""), enabled: orgId !== undefined });
  useEffect(() => {
    if (branding.data !== undefined) {
      applyBranding(branding.data);
    }
    const source = org.data ?? branding.data;
    if (source !== undefined) {
      setLook(lookFrom(source));
    }
    if (org.data !== undefined) {
      setDefaultTimeSettings({ timeZone: org.data.timeZone, weekStart: org.data.weekStart });
      setDefaultRegionalFormat(org.data.regionalFormat);
    }
  }, [branding.data, org.data]);
}
