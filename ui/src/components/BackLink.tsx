import { Link, type LinkProps } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";
import { Icon } from "./Icon";

export interface BackLinkProps {
  /** The page one level up, the same one the breadcrumbs name before this page. */
  link: LinkProps;
  /** "Back to dashboards", "Back to “Sales”": names where it leads. */
  children: ReactNode;
  /** The link's whole name where what shows is only where it leads. */
  label?: string | undefined;
  /** What else following it does (the settings remember where to put the focus). */
  onClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;
}

/**
 * The one way back to the page above: a quiet link with a back mark over the title (`back` of
 * `Page` and `PageHeader`), never a button beside it. On touch it is as high as a target must be.
 */
export function BackLink({ link, children, label, onClick }: BackLinkProps) {
  return (
    // The router marks a link to a parent path as the current page, which only the page itself
    // is, so only an exact match counts.
    <Link
      {...link}
      activeOptions={{ exact: true, includeSearch: true }}
      className="back-link"
      aria-label={label}
      onClick={onClick}
    >
      <Icon name="back" />
      {children}
    </Link>
  );
}
