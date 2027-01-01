import { isRecord } from "../api/client";

/**
 * How an admin arranged the pages before sign-in (docs/api/sign-in-page.md, settings `signin.*`):
 * the form's place, the picture, the colors, the footer's links and the announcement. The server
 * checks every value; what this page does not know (a newer server) falls back to the standard.
 */

export type SignInLayout = "split" | "full" | "none";
export type FormSide = "left" | "center" | "right";
export type SignInScheme = "visitor" | "light" | "dark";
export type LogoSize = "small" | "medium" | "large";
export type LogoPosition = "form" | "corner" | "panel";

export const SIGN_IN_LAYOUTS: readonly SignInLayout[] = ["split", "full", "none"];
export const FORM_SIDES: readonly FormSide[] = ["left", "center", "right"];
export const SIGN_IN_SCHEMES: readonly SignInScheme[] = ["visitor", "light", "dark"];
export const LOGO_SIZES: readonly LogoSize[] = ["small", "medium", "large"];
export const LOGO_POSITIONS: readonly LogoPosition[] = ["form", "corner", "panel"];

export interface SignInPicture {
  /** The same-origin address, without the server's sub-path. */
  url: string;
  /** The point that stays visible however the picture is cropped, in percent. */
  x: number;
  y: number;
  /** How much of the page's surface color lies over the picture, in percent. */
  dim: number;
}

export interface FooterLink {
  kind: "imprint" | "privacy" | "support" | "own";
  /** Only links of the kind `own` have one; the others are named by the catalog. */
  label: string;
  target: string;
}

export interface Announcement {
  text: string;
  kind: "note" | "warning";
}

export interface SignInDesign {
  layout: SignInLayout;
  formSide: FormSide;
  picture: SignInPicture | null;
  scheme: SignInScheme;
  /** An accent for these pages only; null: the server's. */
  accent: string | null;
  logoSize: LogoSize;
  logoPosition: LogoPosition;
  links: FooterLink[];
  banner: Announcement | null;
}

/** The page as it is without a choice; `/anmelden/lokal` and setup always look like this. */
export const STANDARD_DESIGN: SignInDesign = {
  layout: "split",
  formSide: "left",
  picture: null,
  scheme: "visitor",
  accent: null,
  logoSize: "small",
  logoPosition: "form",
  links: [],
  banner: null,
};

function one<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

function percent(value: unknown, fallback: number): number {
  return typeof value === "number" && value >= 0 && value <= 100 ? value : fallback;
}

/** The picture's address for a hash: it changes with every new picture. */
export function signInPictureUrl(sha256: string): string {
  return `/api/branding/sign-in-picture?v=${encodeURIComponent(sha256.slice(0, 16))}`;
}

const LINK_KINDS = ["imprint", "privacy", "support", "own"] as const;

function linkFrom(value: unknown): FooterLink[] {
  if (!isRecord(value) || typeof value.target !== "string") {
    return [];
  }
  const kind = LINK_KINDS.find((known) => known === value.kind);
  const label = typeof value.label === "string" ? value.label : "";
  return kind === undefined || (kind === "own" && label === "")
    ? []
    : [{ kind, label, target: value.target }];
}

export function signInDesignFrom(value: Record<string, unknown>): SignInDesign {
  const layout = one(SIGN_IN_LAYOUTS, value.layout, "split");
  const side = one(FORM_SIDES, value.formSide, "left");
  const { picture, banner } = value;
  return {
    layout,
    // The middle of a split page is the seam between the form and the picture.
    formSide: layout === "split" && side === "center" ? "left" : side,
    picture:
      isRecord(picture) && typeof picture.sha256 === "string"
        ? {
            url: signInPictureUrl(picture.sha256),
            x: percent(picture.x, 50),
            y: percent(picture.y, 50),
            dim: percent(picture.dim, 30),
          }
        : null,
    scheme: one(SIGN_IN_SCHEMES, value.scheme, "visitor"),
    accent: typeof value.accent === "string" && value.accent !== "" ? value.accent : null,
    logoSize: one(LOGO_SIZES, value.logoSize, "small"),
    logoPosition: one(LOGO_POSITIONS, value.logoPosition, "form"),
    links: Array.isArray(value.links) ? value.links.flatMap(linkFrom) : [],
    banner:
      isRecord(banner) && typeof banner.text === "string" && banner.text.trim() !== ""
        ? { text: banner.text, kind: banner.kind === "warning" ? "warning" : "note" }
        : null,
  };
}
