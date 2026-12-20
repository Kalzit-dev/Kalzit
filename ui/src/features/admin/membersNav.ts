import type { NavItem } from "../../shell/navItem";
import { canOpenAdministration } from "./visibility";

/**
 * Members to read, for who may read them without managing the organization: editors with
 * `users:read` (owner decision of 2026-12-19, review of #618 L6). The page lists the members and,
 * with `teams:read`, the teams as a second tab; it has no invite, edit or remove actions, and the
 * server refuses those writes either way. Who manages the organization finds Members in
 * Verwaltung instead, so the entry is not there twice.
 */
export const membersNav: NavItem = {
  to: "/members",
  label: "nav.members",
  icon: "members",
  visible: (permissions) => permissions.has("users:read") && !canOpenAdministration(permissions),
};
