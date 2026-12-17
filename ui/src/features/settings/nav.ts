import type { NavItem } from "../../shell/navItem";

/**
 * Konto: the person's own settings (language, theme, sign-in and security, regional format), for
 * everyone signed in, viewers included. An entry of its own in the navigation, so it is found
 * without knowing that the name at the foot of the sidebar opens a menu (owner decision of
 * 2026-12-15).
 */
export const accountNav: NavItem = {
  to: "/account",
  label: "settings.navAccount",
  icon: "user",
};
