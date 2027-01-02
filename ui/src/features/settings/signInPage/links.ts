import { isRecord } from "../../../api/client";
import type { Texts } from "./api";
import { textsFrom } from "./api";

/** The links of the footer (`signin.links`, docs/api/sign-in-page.md). */
export interface PageLink {
  target: string;
  shown: boolean;
}
export interface OwnLink extends PageLink {
  label: Texts;
}

export const FIXED_LINKS = ["imprint", "privacy", "support"] as const;
export type FixedLink = (typeof FIXED_LINKS)[number];
export const MAX_OWN_LINKS = 2;

export interface Links extends Record<FixedLink, PageLink> {
  own: OwnLink[];
  /** The word about a missing imprint was put away. */
  hintHidden: boolean;
}

function linkFrom(value: unknown): PageLink {
  const link = isRecord(value) ? value : {};
  return {
    target: typeof link.target === "string" ? link.target : "",
    shown: link.shown !== false,
  };
}

export function linksFrom(value: unknown): Links {
  const links = isRecord(value) ? value : {};
  return {
    imprint: linkFrom(links.imprint),
    privacy: linkFrom(links.privacy),
    support: linkFrom(links.support),
    own: Array.isArray(links.own)
      ? links.own.map((own) => ({
          ...linkFrom(own),
          label: textsFrom(isRecord(own) ? own.label : undefined),
        }))
      : [],
    hintHidden: links.hintHidden === true,
  };
}

const OWN_PAGE = "/seite/";

/** The slug of the own page a target names, or null for another target. */
export function pageOfTarget(target: string): string | null {
  return target.startsWith(OWN_PAGE) ? target.slice(OWN_PAGE.length) : null;
}

export const targetOfPage = (slug: string) => `${OWN_PAGE}${slug}`;

/**
 * Whether a typed target is one the server takes: an http(s) address with a host, a mailto
 * address, or a path on this server. The server checks it again, and more strictly.
 */
export function targetReads(target: string): boolean {
  if (/[\s\\]/.test(target)) {
    return false;
  }
  if (target.startsWith("/")) {
    return !target.startsWith("//");
  }
  try {
    const url = new URL(target);
    return url.protocol === "mailto:"
      ? /^[^@]+@[^@]+$/.test(url.pathname)
      : /^https?:\/\//i.test(target) && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}
