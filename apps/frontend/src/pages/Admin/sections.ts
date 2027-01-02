import type { Section } from "../../components/layout/SectionNav.jsx";

export const BOTS: Section = { path: "/admin", label: "Bots" };
export const BLACKLIST: Section = {
  path: "/admin/blacklist",
  label: "Blacklist",
};
export const LOGS: Section = { path: "/admin/logs", label: "Logs" };
export const ADMINS: Section = { path: "/admin/admins", label: "Admins" };

export const ADMIN_SECTIONS = [BOTS, BLACKLIST, LOGS, ADMINS];
