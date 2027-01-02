import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/i18n";
import { useCrumbSlot } from "../shell/shellContext";
import "./breadcrumbs.css";

export interface Crumb {
  label: string;
  /** Where the crumb leads; the last crumb is the current page and has none. */
  link?: LinkProps | undefined;
  /**
   * A short mark after the crumb's name, a kit `Tag` as a rule ("Changed"). A trail with a mark
   * stays on one line: where it is too long the levels in the middle are cut first.
   */
  mark?: ReactNode;
  /**
   * A level in the middle that is cut only after the others, as the first and the last are (the
   * list a saved query is in, before its folders). It keeps the trail on one line as well.
   */
  keep?: boolean | undefined;
}

/**
 * Where the page lies: a trail of links up to the current page, which is named last and marked
 * with `aria-current`. The page's own heading stays the h1. Inside the app shell the trail sits
 * in the content header, right after the sidebar toggle; elsewhere where it is rendered.
 */
export function Breadcrumbs({
  crumbs,
  label,
  extra,
}: {
  crumbs: readonly Crumb[];
  /** Names the landmark; only for a second trail on one page, which needs a name of its own. */
  label?: string | undefined;
  /** A control right after the current page's name (the dashboard's star). */
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  const slot = useCrumbSlot();
  if (crumbs.length === 0) {
    return null;
  }
  const marked = crumbs.some((crumb) => crumb.mark !== undefined || crumb.keep === true);
  const nav = (
    <nav
      className={marked ? "breadcrumbs breadcrumbs--marked" : "breadcrumbs"}
      aria-label={label ?? t("shell.breadcrumbs")}
    >
      <ol className="breadcrumbs__list">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            // Labels repeat (two folders of one name), positions do not.
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the trail is rebuilt as a whole.
              key={index}
              className={
                crumb.keep === true
                  ? "breadcrumbs__item breadcrumbs__item--keep"
                  : "breadcrumbs__item"
              }
            >
              {crumb.link === undefined || last ? (
                <span
                  className="breadcrumbs__current truncate"
                  title={crumb.label}
                  aria-current={last ? "page" : undefined}
                >
                  {crumb.label}
                </span>
              ) : (
                // A level above the page: the router marks a link to a parent path as current
                // ("aria-current"), which only the page itself is, so only an exact match counts.
                <Link
                  {...crumb.link}
                  activeOptions={{ exact: true, includeSearch: true }}
                  className="breadcrumbs__link truncate"
                  title={crumb.label}
                >
                  {crumb.label}
                </Link>
              )}
              {crumb.mark === undefined ? null : (
                <span className="breadcrumbs__mark">{crumb.mark}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
  // A control after the trail stays outside the navigation landmark, which holds links only.
  const trail =
    extra === undefined ? (
      nav
    ) : (
      <div className="breadcrumbs-row">
        {nav}
        {extra}
      </div>
    );
  return slot === null ? trail : createPortal(trail, slot);
}

/** Folder names from the top down to `folderId`, from a flat folder list. */
export function folderTrail<T extends { id: string; parentId: string | null; name: string }>(
  folders: readonly T[],
  folderId: string | null | undefined,
): T[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const trail: T[] = [];
  let next = folderId == null ? undefined : byId.get(folderId);
  while (next !== undefined && !trail.includes(next) && trail.length < 64) {
    trail.unshift(next);
    next = next.parentId === null ? undefined : byId.get(next.parentId);
  }
  return trail;
}
