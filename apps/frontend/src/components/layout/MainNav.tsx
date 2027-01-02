import type { ComponentChildren } from "preact";
import { useLocation } from "preact-iso";
import type { CurrentUser } from "../../api/types.js";
import { useCurrentUser } from "../session/SessionProvider.jsx";

interface NavLink {
  href: string;
  label: string;
  hasSections?: boolean;
  shownTo: (user: CurrentUser | null) => boolean;
}

const LINKS: NavLink[] = [
  { href: "/", label: "Dashboard", shownTo: () => true },
  {
    href: "/transactions",
    label: "My transactions",
    shownTo: (user) => user !== null,
  },
  {
    href: "/owner",
    label: "Bot owner",
    hasSections: true,
    shownTo: (user) => user !== null && user.ownedBots.length > 0,
  },
  {
    href: "/admin",
    label: "Admin",
    hasSections: true,
    shownTo: (user) => user?.isAdmin === true,
  },
];

function isCurrent(link: NavLink, path: string): boolean {
  if (path === link.href) return true;

  return link.hasSections === true && path.startsWith(`${link.href}/`);
}

interface MainNavProps {
  class: string;
  children?: ComponentChildren;
}

export function MainNav({ class: className, children }: MainNavProps) {
  const { path } = useLocation();
  const user = useCurrentUser();

  return (
    <nav class={className} aria-label="Main">
      {LINKS.filter((link) => link.shownTo(user)).map((link) => (
        <a
          key={link.href}
          href={link.href}
          aria-current={isCurrent(link, path) ? "page" : undefined}
        >
          {link.label}
        </a>
      ))}
      {children}
    </nav>
  );
}
