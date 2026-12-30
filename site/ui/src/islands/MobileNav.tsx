import { useState } from "react";
import { Drawer } from "../../../../ui/src/components/Drawer";
import type { NavItem } from "../data/nav";
import { KitReady } from "./kit";

export interface MobileNavProps {
  title: string;
  menuLabel: string;
  items: readonly NavItem[];
  language: { label: string; href: string; lang: string };
  links: readonly { label: string; href: string }[];
  /** Said after each outside link: "(opens another site)". */
  external: string;
}

/**
 * The navigation where the header has no room for its links: the button "Menu" opens it in
 * the kit's drawer. Focus goes in and stays there; Escape and the X close it, and focus returns to
 * the menu button. The language is in here; the theme stays in the header.
 */
export function MobileNav({ title, menuLabel, items, language, links, external }: MobileNavProps) {
  const [open, setOpen] = useState(false);
  return (
    <KitReady>
      <button
        type="button"
        className="s-button s-button--quiet"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {menuLabel}
      </button>
      {open ? (
        <Drawer title={title} onClose={() => setOpen(false)} className="s-drawer">
          <nav className="s-sidenav" aria-label={menuLabel}>
            {items.map((item) => (
              <div key={item.href}>
                <a
                  className="s-nav-link"
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                >
                  {item.label}
                </a>
                {item.groups !== undefined && item.current ? (
                  <div className="s-sidenav__pages">
                    {item.groups.map((group) => (
                      <div key={group.title ?? item.href}>
                        {group.title !== null && (
                          <p className="s-sidenav__heading">{group.title}</p>
                        )}
                        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role of a list without markers. */}
                        <ul className="s-sidenav__list" role="list">
                          {group.entries.map((entry) => (
                            <li key={entry.label}>
                              <a
                                className="s-nav-link"
                                href={entry.href}
                                aria-current={entry.current ? "page" : undefined}
                              >
                                {entry.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            <div className="s-drawer__end">
              <a
                className="s-nav-link"
                href={language.href}
                hrefLang={language.lang}
                lang={language.lang}
              >
                {language.label}
              </a>
              {links.map((link) => (
                <a
                  key={link.href}
                  className="s-nav-link s-external"
                  href={link.href}
                  rel="noopener"
                >
                  {link.label}
                  <span className="s-sr-only"> {external}</span>
                </a>
              ))}
            </div>
          </nav>
        </Drawer>
      ) : null}
    </KitReady>
  );
}
