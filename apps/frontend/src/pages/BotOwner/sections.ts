import type { Section } from "../../components/layout/SectionNav.jsx";

export const BOT_CONFIG: Section = { path: "/owner", label: "Bot config" };
export const CURRENCY_CONFIG: Section = {
  path: "/owner/currency",
  label: "Currency config",
};
export const TRANSACTIONS: Section = {
  path: "/owner/transactions",
  label: "Transactions",
};
export const BLACKLIST: Section = {
  path: "/owner/blacklist",
  label: "Blacklist",
};

export const OWNER_SECTIONS = [
  BOT_CONFIG,
  CURRENCY_CONFIG,
  TRANSACTIONS,
  BLACKLIST,
];
