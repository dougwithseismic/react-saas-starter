/*
 * On the public site, for admins while it isn't live (PRD 92): a pill that
 * says visitors see the coming soon or maintenance page, not this, with a
 * look at it as they do and the switch. In visitor view it says so, with
 * the way back. Loaded only for admins.
 */
import { type SiteMode, siteModeCopy } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { publicSiteStatusOptions, visitorPath, visitorView } from "./queries";

// Bottom left on wide screens; on phones, centred just above the editing
// toolbar, so it never covers the site's header.
const pill =
  "fixed z-[60] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-full bg-panel py-1.5 pr-3 pl-2.5 text-foreground text-xs shadow-toolbar bottom-5 left-5 max-[1023px]:left-3 max-[1023px]:right-3 max-[1023px]:bottom-[76px] max-[1023px]:mx-auto max-[1023px]:w-fit max-[1023px]:justify-center";
const link = "font-[550] text-tint underline-offset-4 hover:underline";

function Dot({ mode }: { mode: SiteMode }) {
  return (
    <span
      aria-hidden
      className={
        mode === "live"
          ? "size-1.5 shrink-0 rounded-full bg-(--fr-success)"
          : "size-1.5 shrink-0 rounded-full bg-(--fr-warning)"
      }
    />
  );
}

export default function SiteStatusPill({
  pathname,
  showing,
}: {
  pathname: string;
  /** The system page on screen instead of the page, if any. */
  showing: SiteMode | null;
}) {
  const status = useQuery(publicSiteStatusOptions);
  if (showing && visitorView())
    return (
      <div role="status" data-site-pill="visitor" className={pill}>
        <Dot mode={showing} />
        <span>You're seeing what visitors see.</span>
        {/* A full load, so the tab leaves visitor view. */}
        <a href={pathname} className={link}>
          Back to your site
        </a>
      </div>
    );
  const mode = status.data?.mode;
  if (!mode || mode === "live" || status.data?.closed) return null;
  return (
    <div role="status" data-site-pill={mode} className={pill}>
      <Dot mode={mode} />
      <span>
        <span className="font-[550]">{siteModeCopy[mode].name} mode.</span>{" "}
        <span className="max-[479px]:hidden">
          Visitors see the {siteModeCopy[mode].name.toLowerCase()} page.
        </span>
      </span>
      <a href={visitorPath(pathname)} className={link}>
        See it
      </a>
      <Link to="/admin/site/status" className={link}>
        Change
      </Link>
    </div>
  );
}
