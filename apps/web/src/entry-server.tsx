/*
 * The server render (PRD 33). The server imports this bundle and calls
 * `render` for a public address. It runs this app's own router and blocks
 * with a memory history and a fresh query client, serves `/api/...` through
 * the fetch it is given (in-process; with a visitor's cookie only for a
 * members-only page rendered for them alone, PRD 94), and returns the HTML,
 * the head, the layer styles and the query cache for the browser to pick
 * up.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  type Head,
  type HeadMeta,
  languageTag,
  notFoundSlug,
} from "@repo/contracts";
import {
  dehydrate,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { createAppRouter } from "./app/router";
import { LessonPlayer } from "./features/courses/lesson-player";
import { loadAllBlocks } from "./features/site/block-files";
import type { SiteResult } from "./features/site/queries";
import { siteSheetKey } from "./features/site-styles/sheet";
import { type SsrContext, setSsrContextGetter } from "./lib/ssr";

const store = new AsyncLocalStorage<SsrContext>();
setSsrContextGetter(() => store.getStore());

export type RenderResult = {
  status: number;
  html: string;
  head: Head;
  /** Layer styles the page used, as one stylesheet. */
  css: string;
  /** The site's published styles (PRD 77), as their own stylesheet. */
  siteCss?: string;
  /** The query cache, for the browser to hydrate before its first render. */
  state: unknown;
  /** The page runs an experiment, so its main content waits for the client. */
  holdMain: boolean;
  /** The page's BCP 47 language tag for `<html lang>` (PRD 54). */
  lang?: string;
  /** A site page's own head code (PRD 80); the server adds the site's. */
  pageHead?: string;
  /**
   * The system page drawn instead of the site (PRD 92), else "live", so
   * the server keeps a render only when it shows what was asked for.
   */
  siteMode: "live" | "coming-soon" | "maintenance";
  /**
   * What it drew depends on who's looking (PRD 94): the site page locks
   * something, or a coded page asked about a `<Locked>` (`loadLock`). The
   * server renders it again for a signed-in visitor, with their cookie.
   */
  locks: boolean;
};

type RenderInput = {
  /** Path and query, e.g. `/pricing?ref=x`. */
  url: string;
  origin: string;
  fetch: SsrContext["fetch"];
};

function headOf(router: ReturnType<typeof createAppRouter>): Head {
  // Deepest route wins, as TanStack's HeadContent does.
  const matches = router.state.matches;
  const meta: HeadMeta[] = [];
  const seen = new Set<string>();
  let title = false;
  for (const match of [...matches].reverse()) {
    for (const entry of (match.meta ?? []) as (HeadMeta | undefined)[]) {
      if (!entry) continue;
      if ("title" in entry) {
        if (title) continue;
        title = true;
      } else if ("name" in entry || "property" in entry) {
        const key = "name" in entry ? entry.name : entry.property;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      meta.push(entry);
    }
  }
  const links = matches.flatMap(
    (match) => (match.links ?? []) as Head["links"],
  );
  return { meta, links };
}

// Every block's file and the lesson player, loaded once for all renders: a
// page's loader preloads only what its own content holds, and a part whose
// file isn't in suspends, which renderToString can't wait for: the section
// draws nothing in the HTML (a tool page's Book a call, say) and the browser
// drops the server's HTML there. A file that fails is asked for again by the
// next render.
let parts: Promise<void> | undefined;
function allParts() {
  parts ??= Promise.all([loadAllBlocks(), LessonPlayer.preload?.()])
    .then(() => {})
    .catch(() => {
      parts = undefined;
    });
  return parts;
}

export async function render(input: RenderInput): Promise<RenderResult> {
  await allParts();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: false } },
  });
  const context: SsrContext = {
    queryClient,
    fetch: input.fetch,
    origin: input.origin,
    styles: new Map(),
  };
  return store.run(context, async () => {
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: [input.url] }),
    });
    await router.load();
    const html = renderToString(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const pathname = router.state.location.pathname;
    const site = queryClient.getQueryData<SiteResult>(["site-page", pathname]);
    const notFound =
      router.state.matches.some((match) => match.status === "notFound") ||
      Boolean(site?.missing) ||
      (site !== undefined && site?.page.slug === notFoundSlug);
    // A site page's language, or a translated answer or doc's (PRD 60), read
    // from the page that rendered: the last match, only once it loaded. A
    // 404 under /fr/ keeps the template's language.
    const last = router.state.matches.at(-1);
    const language =
      site?.language ??
      (!notFound && last?.status === "success"
        ? (last.params as { lang?: string }).lang
        : undefined);
    return {
      status: notFound ? 404 : 200,
      html,
      head: headOf(router),
      css: [...context.styles]
        .filter(([key]) => key !== siteSheetKey)
        .map(([, css]) => css)
        .join(""),
      siteCss: context.styles.get(siteSheetKey),
      state: dehydrate(queryClient),
      holdMain:
        (site?.experiments?.length ?? 0) > 0 || Boolean(site?.personalised),
      lang: language ? languageTag(language) : undefined,
      pageHead: site?.code?.pageHead,
      siteMode: site?.siteStatus?.mode ?? "live",
      locks:
        Boolean(site?.paywalled) ||
        queryClient
          .getQueryCache()
          .findAll({ queryKey: ["site", "lock-check"] }).length > 0 ||
        // A locked answer (PRD 94, part B).
        queryClient
          .getQueryCache()
          .findAll({ queryKey: ["answers", "answer"] })
          .some(
            (query) =>
              (query.state.data as { paywalled?: boolean } | undefined)
                ?.paywalled === true,
          ) ||
        // Members' home (PRD 101) is each member's own.
        queryClient.getQueryCache().findAll({ queryKey: ["members-home"] })
          .length > 0,
    };
  });
}
