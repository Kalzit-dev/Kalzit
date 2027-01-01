import { Link } from "@tanstack/react-router";
import { type Translate, useI18n } from "../i18n/i18n";
import { withBase } from "../lib/basePath";
import { safeHref } from "./LimitedMarkdown";
import type { FooterLink } from "./signInDesign";
import "./appearance.css";

/** The path of an own text page (imprint, privacy), without the slug. */
const OWN_PAGE = "/seite/";

/** Where a link of the footer leads. */
export type LegalTarget =
  /** An own text page of this server (`/seite/<slug>`). */
  | { kind: "page"; slug: string }
  /** Another address on this server, with its sub-path. */
  | { kind: "path"; href: string }
  /** A website; it opens in a new window. */
  | { kind: "website"; href: string }
  | { kind: "mail"; href: string };

/** The target if it is safe to follow; the server refuses everything else already. */
export function legalTarget(raw: string): LegalTarget | null {
  if (raw.startsWith(OWN_PAGE)) {
    const slug = raw.slice(OWN_PAGE.length);
    return /^[a-z0-9-]{1,40}$/.test(slug) ? { kind: "page", slug } : null;
  }
  if (raw.startsWith("/")) {
    // "//host" and "/\host" are addresses of another server.
    return /^\/(?![/\\])/.test(raw) ? { kind: "path", href: withBase(raw) } : null;
  }
  const href = safeHref(raw);
  if (href === null) {
    return null;
  }
  return { kind: href.startsWith("mailto:") ? "mail" : "website", href };
}

export function legalLabel(t: Translate, link: FooterLink): string {
  return link.kind === "own" ? link.label : t(`access.legal.${link.kind}`);
}

/**
 * The links an admin put into the footer (imprint, privacy, support, own ones), on every page
 * before sign-in and on public links. Websites open in a new window that learns nothing about
 * this one.
 */
export function LegalLinks({
  links,
  className,
}: {
  links: readonly FooterLink[];
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const shown = links.flatMap((link) => {
    const target = legalTarget(link.target);
    return target === null ? [] : [{ key: `${link.kind} ${link.target}`, link, target }];
  });
  if (shown.length === 0) {
    return null;
  }
  return (
    <nav
      className={["legal-links", className].filter(Boolean).join(" ")}
      aria-label={t("access.legal.label")}
    >
      <ul>
        {shown.map(({ key, link, target }) => (
          <li key={key}>
            {target.kind === "page" ? (
              <Link to="/seite/$slug" params={{ slug: target.slug }}>
                {legalLabel(t, link)}
              </Link>
            ) : (
              <a
                href={target.href}
                {...(target.kind === "website"
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
              >
                {legalLabel(t, link)}
              </a>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
