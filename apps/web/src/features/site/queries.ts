import {
  appAliases,
  contentLinksTo,
  notFoundSlug,
  pageMovedSchema,
  pagePersonaliseSchema,
  type SitePage,
  siteOverlaySchema,
  sitePageSchema,
  statusPagePath,
  withQuery,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { z } from "zod";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { ssrContext } from "../../lib/ssr";
import { billingPlansOptions } from "../billing/queries";
import { changelogOptions } from "../changelog/queries";
import { LessonPlayer } from "../courses/lesson-player";
import { prefetchEvents } from "../events/prefetch";
import {
  assignOptions,
  experimentIdsFor,
  previewFromSearch,
  referrerHost,
  takeLinkToken,
} from "../experiments/runtime";
import { formIdsIn, publicFormOptions } from "../forms/api";
import {
  glossaryIndexOptions,
  glossaryTodayOptions,
  todayTopicsIn,
} from "../glossary/queries";
import { prefetchMembersHome } from "../members/queries";
import { addressLanguage, prefetchNewsletter } from "../newsletter/blocks/data";
import {
  hasMeteredSeal,
  preloadUncounted,
  uncountedAddress,
} from "../paywalls/preload";
import { prefetchReviews } from "../reviews/queries";
import { visitorQuery } from "../site-status/queries";
import { socialProofOptions } from "../social-proof/queries";
import { statusOptions, statusSummaryOptions } from "../status/queries";
import { prefetchStore } from "../store/queries";
import { preloadBlocks } from "./block-files";

/** Whether a page's content has a block of this kind. */
function hasBlock(content: unknown, block: string) {
  if (!content || typeof content !== "object") return false;
  return Object.values(content as Record<string, unknown>).some(
    (node) =>
      (node as { type?: { resolvedName?: string } } | null)?.type
        ?.resolvedName === block,
  );
}

/**
 * The status page's board, and the footer's dot beside its link (PRD 72).
 * On /status the board's read gives the dot its line, so it isn't asked
 * for twice.
 */
function prefetchStatus(content: unknown, footer: unknown) {
  if (hasBlock(content, "StatusBoard"))
    return queryClient.ensureQueryData(statusOptions).then(
      (status) => {
        queryClient.setQueryData(statusSummaryOptions.queryKey, status.overall);
      },
      () => undefined,
    );
  if (contentLinksTo(footer, statusPagePath))
    return queryClient
      .ensureQueryData(statusSummaryOptions)
      .catch(() => undefined);
}

export type SiteResult = (SitePage & { missing: boolean }) | null;

/**
 * Leaves out an overlay this build can't read (one saved by a newer build,
 * before this tab reloads onto it), so the page itself still shows.
 */
export function withReadableOverlays(data: unknown) {
  if (!data || typeof data !== "object" || !("overlays" in data)) return data;
  const { overlays } = data as { overlays: unknown };
  if (!Array.isArray(overlays)) return data;
  return {
    ...data,
    overlays: overlays.filter(
      (overlay) => siteOverlaySchema.safeParse(overlay).success,
    ),
  };
}
const sitePage = z.preprocess(withReadableOverlays, sitePageSchema);

async function fetchSite(
  path: string,
  signal?: AbortSignal,
  uncounted = false,
  /** Null where no page answers, without the not-found page's fetch. */
  orNull = false,
) {
  // An admin looking at the site as visitors do (PRD 92) asks for it so.
  const url = (address: string) =>
    `/api/pages?path=${encodeURIComponent(address)}${visitorQuery()}`;
  try {
    return {
      ...(await api(
        uncounted ? uncountedAddress(url(path)) : url(path),
        sitePage,
        signal,
      )),
      missing: false,
    };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    if (orNull) return null;
  }
  try {
    const fallback = await api(url(`/${notFoundSlug}`), sitePage, signal);
    return { ...fallback, missing: true };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

const movedOptions = (path: string) =>
  queryOptions({
    queryKey: ["site-page-moved", path],
    queryFn: ({ signal }) =>
      api(
        `/api/pages/moved?path=${encodeURIComponent(path)}`,
        pageMovedSchema,
        signal,
      ),
    staleTime: 60_000,
  });

export const siteOptions = (path: string) =>
  queryOptions<SiteResult>({
    queryKey: ["site-page", path],
    queryFn: ({ signal }) => fetchSite(path, signal),
    staleTime: 60_000,
  });

/**
 * A page another borrows its header and footer from (answers, tools):
 * fetched without the meter, so reading one page never uses a free read on
 * another. If that page is opened later, it asks the meter then.
 */
export const ensureSiteChrome = (
  path: string,
  /** `retry: false` for a page that would rather draw than wait. */
  { retry }: { retry?: false } = {},
) =>
  queryClient.ensureQueryData({
    ...siteOptions(path),
    queryFn: ({ signal }) => fetchSite(path, signal, true),
    ...(retry === false ? { retry } : {}),
  });

/**
 * For a page drawn inside another's header and footer (tools, answers, the
 * cart): their blocks' files, so they draw at once.
 */
export const preloadParts = (data: SiteResult | undefined) =>
  preloadBlocks([data?.header?.content, data?.footer?.content]);

/** A copy of a page sealed for a lock a free read could open, unasked. */
const uncountedPage = (data: SiteResult) =>
  !!data &&
  !data.meter &&
  (hasMeteredSeal(data.page.content) || !!data.answer?.sealed?.meter);

/**
 * The page at an address, or null where none answers, with no not-found
 * page fetched in its place: for an address the app draws its own page at
 * when the site has none (a booking type's, PRD 156). A preload asks
 * uncounted, as loadSite's does. An answer is loadSite's to finish.
 */
export function ensureSiteOrNull(path: string, preload = false) {
  const { queryKey } = siteOptions(path);
  return preload
    ? preloadUncounted({
        queryKey,
        fetch: (signal) => fetchSite(path, signal, true, true),
        uncounted: uncountedPage,
        staleTime: 60_000,
      })
    : queryClient.ensureQueryData({
        ...siteOptions(path),
        queryFn: ({ signal }) => fetchSite(path, signal, false, true),
      });
}

/**
 * What this visitor's audience is shown on a page instead of the published
 * content (PRD 49), or null. The server decides; bots and admins get null.
 */
export const personaliseOptions = (slug: string) =>
  queryOptions({
    queryKey: ["site-personalise", slug],
    queryFn: () =>
      post("/api/site/personalise", pagePersonaliseSchema, {
        slug,
        referrer: referrerHost(),
      }),
    staleTime: 60_000,
    retry: false,
  });

/**
 * Loads the page, then the visitor's variants for any experiment running on
 * it, so the page renders once, already in its variant. If assignment fails
 * the visitor sees the control. A preload (hovering a link) fetches only the
 * page: assigning would count a visitor who never opened it. Nor does it
 * use a free read (see features/paywalls/preload.ts).
 */
export async function loadSite(
  pathname: string,
  search: string,
  preload = false,
) {
  const options = siteOptions(pathname);
  const data = preload
    ? await preloadUncounted({
        queryKey: options.queryKey,
        fetch: (signal) => fetchSite(pathname, signal, true),
        uncounted: uncountedPage,
        staleTime: 60_000,
      })
    : await queryClient.ensureQueryData(options);
  // An old address (a renamed page's, or a redirect an admin added),
  // reached by a link inside the app: follow it like the server's 301. The
  // server answers full loads itself. An https address loads that site.
  if (data?.missing && !preload && !ssrContext()) {
    const moved = await queryClient
      .ensureQueryData(movedOptions(pathname))
      .catch(() => null);
    if (moved?.to)
      throw redirect({ href: withQuery(moved.to, search), replace: true });
  }
  // /login and /signup (`appAliases`) where no page answers: on to sign-in
  // and sign-up, as the server's 301 does for a full load. A page an owner
  // published there before keeps the address.
  const alias = appAliases[pathname.replace(/\/+$/, "").toLowerCase()];
  if (alias && (!data || data.missing) && !preload && !ssrContext())
    throw redirect({ href: withQuery(alias, search), replace: true });
  const ids = experimentIdsFor(data?.experiments ?? [], search);
  // A server render shows the control: bots get it, and the browser swaps in
  // the visitor's arm before showing the test (see SplitTest).
  if (ids.length > 0 && !preload && !ssrContext())
    await queryClient
      .ensureQueryData(assignOptions(ids, previewFromSearch(search)))
      .then(preloadBlocks)
      .catch(() => undefined);
  // A short link's token is for the page it opened: one without a test
  // drops it, so a later page's test isn't credited to the link (PRD 149).
  else if (!preload && !ssrContext()) takeLinkToken();
  // Likewise an audience's content: the server render holds the page until
  // it's drawn, and a failure shows the page as published.
  if (data?.personalised && !preload && !ssrContext())
    await queryClient
      .ensureQueryData(personaliseOptions(data.page.slug))
      .then(preloadBlocks)
      .catch(() => undefined);
  // An overlay's form is ready before it opens (PRD 79, part C), without
  // holding the page for it, as are the counts and the news its growth
  // blocks show (PRD 95, part B).
  if (!preload && !ssrContext())
    for (const overlay of data?.overlays ?? []) {
      for (const id of formIdsIn(overlay.content))
        void queryClient
          .ensureQueryData(publicFormOptions(id))
          .then(preloadBlocks)
          .catch(() => undefined);
      if (hasBlock(overlay.content, "SocialProof"))
        void queryClient.prefetchQuery(socialProofOptions);
      if (hasBlock(overlay.content, "LatestChange"))
        void queryClient.prefetchQuery(changelogOptions);
    }
  // The page's forms render with it, as do those in its in-place overlays
  // (PRD 95), drawn in the page's flow; a missing one leaves its block
  // empty.
  // So does the changelog's feed, so crawlers and link previews read what
  // has shipped; if it fails, the browser asks again. And the products and
  // categories the store's blocks show (PRD 93), and a searched or filtered
  // newsletter archive (PRD 100).
  const content = data?.page?.content;
  const shown = [
    content,
    ...(data?.inPlace ?? []).map((overlay) => overlay.content),
  ];
  // The growth blocks (PRD 95, part B) can sit in the header or footer too.
  const drawn = [...shown, data?.header?.content, data?.footer?.content];
  // The code of the blocks it draws, in its header, footer, overlays and
  // paywalls too (see visitor-resolver.ts), but not for a link's hover: a
  // tab opened before a deploy reloads when a file it asks for is gone
  // (main.tsx), which mustn't happen under someone filling in a form. The
  // visit itself runs this loader again and waits for them.
  const blocks = preload ? () => undefined : preloadBlocks;
  await Promise.all([
    blocks(data),
    data?.course?.kind === "lesson" && !preload
      ? LessonPlayer.preload?.()
      : undefined,
    ...prefetchStore(content, data?.store, search),
    // A filtered events list, or a featured event (PRD 147).
    ...prefetchEvents(content, data?.events, search),
    ...prefetchNewsletter(
      content,
      data?.newsletter,
      search,
      addressLanguage(pathname, data?.language),
    ),
    // The member's own home (PRD 101), drawn for them.
    ...prefetchMembersHome(data?.page?.slug, content, preload),
    // The Reviews blocks' ratings and lists (PRD 129) render with the page.
    ...prefetchReviews(drawn, data ?? undefined, preload),
    ...shown
      .flatMap((part) => formIdsIn(part))
      .map((id) =>
        queryClient
          .ensureQueryData(publicFormOptions(id))
          .then(blocks)
          .catch(() => undefined),
      ),
    // What's new and Social proof (PRD 95, part B) render with the page
    // too, on it, in its in-place overlays or in its header and footer.
    drawn.some(
      (part) =>
        hasBlock(part, "ChangelogFeed") || hasBlock(part, "LatestChange"),
    )
      ? queryClient.ensureQueryData(changelogOptions).catch(() => undefined)
      : undefined,
    prefetchStatus(content, data?.footer?.content),
    // Pricing cards and paywalls offer Yearly only on the plans checkout
    // sells yearly (PRD 125), so their switch is in the first render.
    (data?.paywalls?.length ?? 0) > 0 ||
    drawn.some((part) => hasBlock(part, "PricingPlans"))
      ? queryClient.ensureQueryData(billingPlansOptions).catch(() => undefined)
      : undefined,
    drawn.some((part) => hasBlock(part, "SocialProof"))
      ? queryClient.ensureQueryData(socialProofOptions).catch(() => undefined)
      : undefined,
    // A Glossary block lists the glossary's terms (PRD 96).
    hasBlock(content, "Glossary")
      ? queryClient
          .ensureQueryData(glossaryIndexOptions())
          .catch(() => undefined)
      : undefined,
    // A Term of the day block shows the day's term (part B): one read per
    // topic the page's blocks ask for, none without one.
    ...todayTopicsIn(content).map((topic) =>
      queryClient
        .ensureQueryData(glossaryTodayOptions(topic))
        .catch(() => undefined),
    ),
  ]);
  return data;
}
