/*
 * The site's own brand on the app's sign-in pages (sign-in, sign-up, the
 * password pages, the two-factor step) and onboarding: the mark and name
 * the visitor saw in the site's header a click ago, not the starter's.
 *
 * It's read the way the header reads it: the published `site-header`
 * page's `SiteNav` block holds the name (`brand`), and the mark is the
 * header's own (`SiteMark`). The header comes with the home page, as it
 * does for the cart and the answers pages (`ensureSiteChrome`), asked for
 * without the paywall meter. Site settings' name stands in when the header
 * has none. These pages are the app's (the server sends them the plain
 * shell, never a render), so each route's loader waits for the brand
 * before the page first draws: there's no other logo to flash. If it can't
 * be read, the mark shows alone.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { chromePath } from "../answers/queries";
import { SiteMark } from "../site/kit/mark";
import {
  ensureSiteChrome,
  type SiteResult,
  siteOptions,
} from "../site/queries";

export type SiteBrand = {
  /** The header's name, else Site settings'; null when neither is known. */
  name: string | null;
  /** The home page's description, for the panel beside the form. */
  summary: string | null;
};

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** The brand in a page's response: its header's, then the site's name. */
export function siteBrandOf(site: SiteResult | undefined): SiteBrand {
  if (!site) return { name: null, summary: null };
  const nav = Object.values(site.header?.content ?? {}).find(
    (node) => node.type.resolvedName === "SiteNav",
  );
  return {
    name: text(nav?.props.brand) ?? text(site.site?.name),
    // Only the home page's own words: not the not-found page's, nor a
    // page behind a password.
    summary: site.missing || site.locked ? null : text(site.page.description),
  };
}

// The brand as last read. Signing in or up clears the query cache
// (`useResetAuthState`) a moment before the page moves on, and the name
// mustn't drop out of the logo meanwhile, or be missing on the next screen.
let lastBrand: SiteBrand = { name: null, summary: null };

// How long a page waits for the brand before it draws without the name
// (which then arrives in place): a slow API mustn't hold the form back.
const patienceMs = 3_000;

/**
 * For a route's loader: resolves once the brand is known or can't be
 * (asked once, with no second try), or after a few seconds at most.
 */
export function loadSiteBrand() {
  const read = ensureSiteChrome(chromePath(), { retry: false }).then(
    (site) => {
      lastBrand = siteBrandOf(site);
    },
    () => undefined,
  );
  return Promise.race([
    read,
    new Promise<void>((resolve) => setTimeout(resolve, patienceMs)),
  ]);
}

/**
 * Reads what the loader fetched and asks for nothing itself: the page it
 * comes with is the home page, and only a visit there may use a free read.
 */
export function useSiteBrand(): SiteBrand {
  const site = useQuery({
    ...siteOptions(chromePath()),
    enabled: false,
  }).data;
  return site === undefined ? lastBrand : siteBrandOf(site);
}

/** The site's mark and name, linking home. */
export function Logo({ className }: { className?: string }) {
  const { name } = useSiteBrand();
  return (
    <Link
      to="/"
      aria-label={name ? `${name}, home` : "Home"}
      data-site-brand=""
      className={`inline-flex items-center gap-2 font-[600] text-[15px] text-foreground tracking-[-0.02em] no-underline hover:no-underline ${className ?? ""}`}
    >
      <SiteMark hole="size-2 rounded-[2px] bg-background" />
      {name}
    </Link>
  );
}
