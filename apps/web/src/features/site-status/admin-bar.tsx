/*
 * The bar across the admin panel while the site isn't live (PRD 92), so
 * nobody forgets visitors can't see it: what they see instead, a look at it
 * as they do, and the switch. It says nothing when the status can't be read.
 */
import { siteModeCopy, siteTimeLabel } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Construction, Hourglass } from "lucide-react";
import { siteStatusOptions, visitorPath } from "./queries";

export function SiteStatusBar() {
  const status = useQuery({ ...siteStatusOptions, retry: false });
  const onSwitch = useRouterState({
    select: (state) => state.location.pathname === "/admin/site/status",
  });
  const data = status.data;
  if (!data || data.mode === "live") return null;
  const Icon = data.mode === "maintenance" ? Construction : Hourglass;
  return (
    <div
      role="status"
      data-site-status={data.mode}
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b bg-(--fr-warning)/12 px-3 py-1.5 text-center text-foreground"
    >
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden className="size-3.5 shrink-0 text-(--fr-warning)" />
        <span>
          {siteModeCopy[data.mode].bar}
          {data.mode === "coming-soon" && data.launchAt
            ? ` It goes live at ${siteTimeLabel(data.launchAt, data.timeZone)}.`
            : ""}
        </span>
      </span>
      <span className="flex items-center gap-3">
        <a
          href={visitorPath()}
          target="_blank"
          rel="noreferrer"
          className="font-[550] text-tint underline-offset-4 hover:underline"
        >
          See what visitors see
        </a>
        {!onSwitch && (
          <Link
            to="/admin/site/status"
            className="font-[550] text-tint underline-offset-4 hover:underline"
          >
            Change status
          </Link>
        )}
      </span>
    </div>
  );
}
