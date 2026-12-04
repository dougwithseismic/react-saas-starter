/*
 * The installed app's tab bar on phones (PRD 102, part D): Home (members'
 * home), Community, Courses, Notifications (the community's notifications
 * page, with the bell's unread count) and Profile. Community and
 * Notifications only for a member who can read a space; Profile is their
 * page once they've saved one, else where they make it.
 */
import { communityHref, coursesPath, profilePath } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import {
  Bell,
  GraduationCap,
  House,
  type LucideIcon,
  MessagesSquare,
  UserRound,
} from "lucide-react";
import { useEffect } from "react";
import { notificationCountOptions } from "../community/queries";
import { membersLandingOptions, myProfileOptions } from "../members/queries";
import { CartLink } from "../store/cart/link";
import "./install.css";

type Tab = {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: number;
};

/** The tab whose address the page is at or under; the longest wins. */
export function activeTab(tabs: Pick<Tab, "href">[], pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  let found = -1;
  tabs.forEach((tab, index) => {
    const href = tab.href.replace(/\/+$/, "") || "/";
    const under =
      path === href || (href !== "/" && path.startsWith(`${href}/`));
    if (under && (found < 0 || href.length > (tabs[found]?.href.length ?? 0)))
      found = index;
  });
  return found;
}

export default function TabBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const landing = useQuery(membersLandingOptions);
  const profile = useQuery(myProfileOptions);
  const count = useQuery(notificationCountOptions);
  // The page keeps room for the bar while it shows.
  useEffect(() => {
    document.documentElement.dataset.tabBar = "";
    return () => {
      delete document.documentElement.dataset.tabBar;
    };
  }, []);
  const home = landing.data?.ready ? landing.data.path : "/dashboard";
  const community = count.data?.active ? count.data.path : undefined;
  const tabs: Tab[] = [
    { label: "Home", href: home, icon: House },
    ...(community
      ? [{ label: "Community", href: community, icon: MessagesSquare }]
      : []),
    { label: "Courses", href: coursesPath, icon: GraduationCap },
    ...(community
      ? [
          {
            label: "Notifications",
            href: communityHref.settings(community),
            icon: Bell,
            // Notifications and unread messages (PRD 118, part A).
            badge: (count.data?.unread ?? 0) + (count.data?.messages ?? 0),
          },
        ]
      : []),
    {
      label: "Profile",
      href:
        profile.data?.saved && profile.data.handle
          ? profilePath(profile.data.handle)
          : landing.data?.ready
            ? landing.data.path
            : "/account",
      icon: UserRound,
    },
  ];
  const current = activeTab(tabs, pathname);
  return (
    <nav className="site tab-bar" aria-label="App">
      {tabs.map((tab, index) => {
        const Icon = tab.icon;
        const unread = tab.badge ?? 0;
        return (
          <CartLink
            key={tab.label}
            href={tab.href}
            className="tab-bar-tab"
            aria-current={index === current ? "page" : undefined}
            // The count is read with the label; the badge is hidden.
            aria-label={
              unread > 0 ? `${tab.label}, ${unread} unread` : undefined
            }
          >
            <span className="tab-bar-icon">
              <Icon size={22} aria-hidden="true" />
              {unread > 0 && (
                <span className="tab-bar-badge" aria-hidden="true">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </span>
            <span className="tab-bar-label">{tab.label}</span>
          </CartLink>
        );
      })}
    </nav>
  );
}
