import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Button, buttonClass, LinkButton } from "../../components/Button";
import { FieldHint } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Menu, type MenuEntry, MenuHeading, MenuItem, menuItemClass } from "../../components/Menu";
import { useI18n } from "../../i18n/i18n";
import { withBase } from "../../lib/basePath";
import { type LoadFailure, loadFailure } from "../../lib/loadFailure";
import { LoadFailedNotice } from "../../shell/LoadFailedNotice";
import { useFloatingMenu } from "../../shell/useFloatingMenu";
import { menuItems, useMenuButton } from "../../shell/useMenuButton";
import { DASHBOARDS_KEY, fetchDashboards } from "./api";
import { linkHref } from "./links";
import { type DashboardLinkModel, holdOf, type VariableValues } from "./model";
import "../../shell/shellUx.css";
import "./dashboardTools.css";
import "./toolbar.css";
import "./ui/shared.css";

/** The dashboards a "dashboards" link leads to: those with its tag. */
function tagQuery(orgId: string, tag: string | null, index: number) {
  return {
    queryKey: [DASHBOARDS_KEY, orgId, "menu-tag", index, tag],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchDashboards(orgId, { tag: tag ?? "" }, signal),
    enabled: tag !== null,
  };
}

const tagOf = (link: DashboardLinkModel) => (link.type === "dashboards" ? link.tag : null);

/**
 * The dashboard's links as entries of a menu, for the overflow menu of a phone's toolbar: the
 * same links the bar shows on a wide screen, a tag's dashboards under the tag's title.
 */
export function useLinkEntries({
  orgId,
  dashboardId,
  links,
  values,
  held,
}: {
  orgId: string;
  dashboardId: string;
  links: readonly DashboardLinkModel[];
  values: VariableValues;
  held?: Readonly<Record<string, string | null>> | undefined;
}): MenuEntry[] {
  const { t } = useI18n();
  const navigate = useNavigate();
  const tagLists = useQueries({
    queries: links.map((link, index) => tagQuery(orgId, tagOf(link), index)),
  });
  return links.flatMap((link, index): MenuEntry[] => {
    if (link.type === "url") {
      // As in the bar: a link that waits for a variable or whose address is not allowed is left out.
      const href = holdOf(link.url, held) === null ? linkHref(link.url, values) : null;
      return href === null
        ? []
        : [
            {
              kind: "link",
              key: `link-${index}`,
              label: link.title,
              href,
              newTab: link.newTab === true,
              icon: link.newTab === true ? undefined : "link",
            },
          ];
    }
    const list = tagLists[index];
    const others = (list?.data?.items ?? []).filter((d) => d.id !== dashboardId);
    const title =
      link.title === "" ? t("dashboardTools.links.tagTitle", { tag: link.tag }) : link.title;
    return [
      {
        kind: "group",
        key: `link-${index}`,
        label: title,
        entries:
          list?.isError === true && list.data === undefined
            ? [
                { kind: "heading", key: "failed", label: t("dashboardTools.links.loadFailed") },
                {
                  key: "retry",
                  label: t("common.retry"),
                  icon: "refresh",
                  onSelect: () => void list.refetch(),
                },
              ]
            : others.length === 0
              ? [
                  {
                    kind: "heading",
                    key: "none",
                    label:
                      list?.isPending === true
                        ? t("common.loading")
                        : t("dashboardTools.links.noTagged"),
                  },
                ]
              : others.map(
                  (d): MenuEntry =>
                    link.newTab === true
                      ? {
                          kind: "link",
                          key: d.id,
                          label: d.title,
                          href: withBase(`/dashboards/${encodeURIComponent(d.id)}`),
                          newTab: true,
                        }
                      : {
                          key: d.id,
                          label: d.title,
                          icon: "dashboards",
                          onSelect: () =>
                            void navigate({
                              to: "/dashboards/$dashboardId",
                              params: { dashboardId: d.id },
                            }),
                        },
                ),
      },
    ];
  });
}

/** Up to this many links sit in the bar as small buttons; more go into one "Links" menu. */
const INLINE_LINKS = 2;

/**
 * The dashboard's links, below its title: addresses (variables filled in, then checked again)
 * and, per tag, the other dashboards with that tag.
 */
export function DashboardLinks({
  orgId,
  dashboardId,
  links,
  values,
  held,
}: {
  orgId: string;
  dashboardId: string;
  links: readonly DashboardLinkModel[];
  values: VariableValues;
  /** Query variables at "All" whose values are not there yet: a link using one waits. */
  held?: Readonly<Record<string, string | null>> | undefined;
}) {
  const { t } = useI18n();
  if (links.length === 0) {
    return null;
  }
  // A link whose filled-in address is not allowed is left out, so it does not count either; so
  // is one whose variables at "All" have no values yet.
  const ready = (link: DashboardLinkModel) =>
    link.type !== "url" || (holdOf(link.url, held) === null && linkHref(link.url, values) !== null);
  const visible = links.filter(ready);
  if (visible.length === 0) {
    return null;
  }
  if (visible.length > INLINE_LINKS) {
    return <LinksMenu orgId={orgId} dashboardId={dashboardId} links={visible} values={values} />;
  }
  return (
    <nav className="dash-links" aria-label={t("dashboardTools.links.title")}>
      <ul className="dash-links__list">
        {links.map((link, index) => {
          if (link.type === "url") {
            const href = ready(link) ? linkHref(link.url, values) : null;
            // A link whose filled-in address is not allowed is left out rather than shown dead.
            return href === null ? null : (
              // biome-ignore lint/suspicious/noArrayIndexKey: links keep their order; titles can repeat
              <li key={index}>
                <LinkButton
                  variant="ghost"
                  size="small"
                  href={href}
                  {...(link.newTab === true
                    ? { target: "_blank", rel: "noopener noreferrer" }
                    : {})}
                >
                  {link.title}
                </LinkButton>
              </li>
            );
          }
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: links keep their order; tags can repeat
            <li key={index}>
              <TagLinks orgId={orgId} dashboardId={dashboardId} link={link} />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function TagLinks({
  orgId,
  dashboardId,
  link,
}: {
  orgId: string;
  dashboardId: string;
  link: Extract<DashboardLinkModel, { type: "dashboards" }>;
}) {
  const { t } = useI18n();
  const list = useQuery({
    queryKey: [DASHBOARDS_KEY, orgId, "tag", link.tag],
    queryFn: ({ signal }) => fetchDashboards(orgId, { tag: link.tag }, signal),
  });
  const failure = loadFailure(list);
  const others = (list.data?.items ?? []).filter((d) => d.id !== dashboardId);
  const title =
    link.title === "" ? t("dashboardTools.links.tagTitle", { tag: link.tag }) : link.title;
  return (
    <details className="dash-links__menu">
      <summary className={buttonClass({ variant: "ghost", size: "small" })}>{title}</summary>
      <ul className="dash-links__dashboards">
        {failure !== null ? (
          <li className="dash-links__failed">
            <LoadFailedNotice text={t("dashboardTools.links.loadFailed")} failure={failure} />
          </li>
        ) : others.length === 0 ? (
          <li>
            <FieldHint>
              {list.isPending ? t("common.loading") : t("dashboardTools.links.noTagged")}
            </FieldHint>
          </li>
        ) : (
          others.map((d) => (
            <li key={d.id}>
              <Link
                to="/dashboards/$dashboardId"
                params={{ dashboardId: d.id }}
                {...(link.newTab === true ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              >
                {d.title}
              </Link>
            </li>
          ))
        )}
      </ul>
    </details>
  );
}

/** Many links in one menu: addresses as items, a tag's dashboards under the tag's title. */
function LinksMenu({
  orgId,
  dashboardId,
  links,
  values,
}: {
  orgId: string;
  dashboardId: string;
  links: readonly DashboardLinkModel[];
  values: VariableValues;
}) {
  const { t } = useI18n();
  const menu = useMenuButton();
  const { open, anchorRef, buttonRef, menuRef, menuId, closeMenu } = menu;

  // A click that opens the link elsewhere (Ctrl, Shift, Meta) leaves the menu open.
  function closeUnlessModified(event: MouseEvent) {
    if (!(event.ctrlKey || event.metaKey || event.shiftKey)) {
      closeMenu(false);
    }
  }

  const onMenuKeyDown = useFloatingMenu(menu);

  // The tag lists are read before the menu opens, so it opens with its entries.
  const tagLists = useQueries({
    queries: links.map((link, index) => tagQuery(orgId, tagOf(link), index)),
  });

  // The entry "Try again" goes once the dashboards are there: focus moves on into the menu.
  function askAgain(index: number) {
    void tagLists[index]?.refetch().then(() =>
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) menuItems(menuRef.current)[0]?.focus();
      }),
    );
  }

  return (
    <nav className="dash-links dash-links--menu" aria-label={t("dashboardTools.links.title")}>
      <div className="variables__anchor" ref={anchorRef}>
        <Button
          ref={buttonRef}
          variant="ghost"
          size="small"
          className="dash-links__button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={menu.toggle}
          onKeyDown={menu.onButtonKeyDown}
        >
          {t("dashboardTools.links.menu")}
          <Icon name="chevronDown" className="variables__chevron" />
        </Button>
        {open
          ? createPortal(
              <Menu
                ref={menuRef}
                id={menuId}
                label={t("dashboardTools.links.title")}
                className="variables__menu"
                onKeyDown={onMenuKeyDown}
                onPointerDown={(event) => event.stopPropagation()}
              >
                {links.map((link, index) => {
                  if (link.type === "url") {
                    const href = linkHref(link.url, values);
                    return href === null ? null : (
                      <a
                        // biome-ignore lint/suspicious/noArrayIndexKey: links keep their order; titles can repeat
                        key={index}
                        role="menuitem"
                        className={menuItemClass()}
                        href={href}
                        onClick={(event) => closeUnlessModified(event)}
                        {...(link.newTab === true
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : {})}
                      >
                        {link.title}
                      </a>
                    );
                  }
                  const list = tagLists[index];
                  const failure = list === undefined ? null : loadFailure(list);
                  return (
                    <TagMenuItems
                      // biome-ignore lint/suspicious/noArrayIndexKey: links keep their order; tags can repeat
                      key={index}
                      link={link}
                      others={(list?.data?.items ?? []).filter((d) => d.id !== dashboardId)}
                      pending={list?.isPending ?? false}
                      failure={
                        failure === null ? null : { ...failure, retry: () => askAgain(index) }
                      }
                      onPick={closeUnlessModified}
                    />
                  );
                })}
              </Menu>,
              document.body,
            )
          : null}
      </div>
    </nav>
  );
}

function TagMenuItems({
  link,
  others,
  pending,
  failure,
  onPick,
}: {
  link: Extract<DashboardLinkModel, { type: "dashboards" }>;
  others: readonly { id: string; title: string }[];
  pending: boolean;
  /** Why the tag's dashboards are not there, with the way to ask again. */
  failure: LoadFailure | null;
  onPick: (event: MouseEvent) => void;
}) {
  const { t } = useI18n();
  const title =
    link.title === "" ? t("dashboardTools.links.tagTitle", { tag: link.tag }) : link.title;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of menu items, not a field set
    <div role="group" aria-label={title}>
      <MenuHeading>{title}</MenuHeading>
      {failure !== null ? (
        <>
          <MenuHeading>
            {failure.error === null ? t("common.loading") : t("dashboardTools.links.loadFailed")}
          </MenuHeading>
          <MenuItem
            icon="refresh"
            label={t("common.retry")}
            disabled={failure.error === null}
            onSelect={failure.retry}
          />
        </>
      ) : others.length === 0 ? (
        <MenuHeading>
          {pending ? t("common.loading") : t("dashboardTools.links.noTagged")}
        </MenuHeading>
      ) : (
        others.map((d) => (
          <Link
            key={d.id}
            role="menuitem"
            className={menuItemClass()}
            to="/dashboards/$dashboardId"
            params={{ dashboardId: d.id }}
            onClick={onPick}
            {...(link.newTab === true ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {d.title}
          </Link>
        ))
      )}
    </div>
  );
}
