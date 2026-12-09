/*
 * A preview link (PRD 81, part B): a page's draft, between the header's and
 * footer's drafts, for anyone who has the link, signed out. It renders as
 * the site does, in the draft site styles (PRD 77), marked "Preview — not
 * live", and records nothing: no analytics, no test assignment, no
 * overlays, no cookie banner, no custom code, and forms send nothing. An
 * expired, revoked or wrong link says so.
 */
import {
  type NavMode,
  pagePath,
  previewExpiryCopy,
  type ViewingAs,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { Button, EmptyState, toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Clock, Eye, EyeOff, Link2Off, TriangleAlert } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { PageLoading } from "../../components/query-state";
import { ApiError } from "../../lib/auth-client";
import { ExperimentContext } from "../experiments/split-test";
import { GlossaryTerms } from "../glossary/links";
import { SiteStylesContext, SiteStylesSheet } from "../site-styles/sheet";
import { SiteContext } from "./kit/editable";
import { MediaContext } from "./kit/media";
import { Content } from "./page";
import { PagePaywallsContext } from "./paywall/context";
import { previewOptions } from "./preview-query";

const noTests = {};

const failures: Record<
  string,
  { icon: typeof Clock; title: string; description: string }
> = {
  PREVIEW_EXPIRED: {
    icon: Clock,
    title: "This preview has expired",
    description:
      "Preview links last a day, a week or a month. Ask whoever shared it for a new one.",
  },
  PREVIEW_REVOKED: {
    icon: Link2Off,
    title: "This preview link was turned off",
    description:
      "Whoever shared it revoked it. Ask them for a new one if you still need it.",
  },
  PREVIEW_NOT_FOUND: {
    icon: Link2Off,
    title: "This preview link doesn't work",
    description:
      "Check that you have the whole link, or ask whoever shared it for a new one.",
  },
};

/** Why a link doesn't open. A shared compare (PRD 110) says it the same way. */
export function PreviewFailed({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  const code = error instanceof ApiError ? error.code : undefined;
  const known =
    (code && failures[code]) ||
    (error instanceof ApiError && error.status === 404
      ? failures.PREVIEW_NOT_FOUND
      : undefined);
  const Icon = known?.icon ?? TriangleAlert;
  return (
    <main id="main-content" className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        icon={<Icon />}
        title={known?.title ?? "The preview couldn't load"}
        description={
          known?.description ?? "Check your connection, then try again."
        }
        action={
          known ? (
            <Button asChild>
              <Link to="/">Go to the site</Link>
            </Button>
          ) : (
            <Button onClick={retry}>Try again</Button>
          )
        }
      />
    </main>
  );
}

/** "Preview — not live", bottom left; folds to a dot, never goes. */
function PreviewMark({ expiresAt }: { expiresAt: string }) {
  const [folded, setFolded] = useState(false);
  const base =
    "fixed bottom-3 left-3 z-[2147483000] flex items-center rounded-full bg-[#111]/90 text-[12px] text-white leading-none shadow-[0_4px_16px_rgb(0_0_0/0.25)] backdrop-blur-sm sm:bottom-4 sm:left-4";
  if (folded)
    return (
      <button
        type="button"
        data-preview-mark
        aria-label="Show the preview note"
        onClick={() => setFolded(false)}
        className={`${base} size-8 justify-center outline-none focus-visible:ring-2 focus-visible:ring-white/70`}
      >
        <Eye aria-hidden className="size-3.5" />
      </button>
    );
  return (
    <aside
      data-preview-mark
      aria-label="Preview"
      className={`${base} max-w-[calc(100%-24px)] gap-2 py-1.5 pr-1.5 pl-3`}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full bg-[#f5a524]"
      />
      <span className="truncate font-[550]">Preview — not live</span>
      <span className="shrink-0 text-white/60 max-[380px]:hidden">
        {previewExpiryCopy(expiresAt)}
      </span>
      <button
        type="button"
        aria-label="Hide the preview note"
        onClick={() => setFolded(true)}
        className="grid size-6 shrink-0 place-items-center rounded-full text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <EyeOff aria-hidden className="size-3" />
      </button>
    </aside>
  );
}

// Forms other than the Form block (an email signup) don't send from a
// preview; the Form block runs its own preview, which sends nothing.
function holdSubmit(event: FormEvent) {
  const form = event.target as Element;
  if (form.closest("[data-preview-safe]")) return;
  event.preventDefault();
  event.stopPropagation();
  toast("This is a preview, so forms don't send anything.");
}

export default function PreviewView({
  token,
  viewing,
}: {
  token: string;
  viewing?: ViewingAs;
}) {
  const preview = useQuery(previewOptions(token, viewing));
  const data = preview.data;
  const media = useMemo(() => ({ entries: data?.media ?? {} }), [data?.media]);
  // A locked page's paywalls (PRD 94), shown as the site shows them.
  const paywalls = useMemo(
    () =>
      data
        ? {
            paywalls: data.paywalls ?? [],
            pageTitle: data.page.title,
            path: pagePath(data.page.slug),
            // A preview draws every paywall in place, so none goes over
            // the page.
            dialog: null,
            home: null,
          }
        : null,
    [data],
  );
  if (preview.isPending) return <PageLoading />;
  if (preview.isError || !data)
    return (
      <PreviewFailed
        error={preview.error ?? new Error("The preview couldn't load")}
        retry={() => void preview.refetch()}
      />
    );
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  return (
    <MediaContext.Provider value={media}>
      {/* The draft site styles (PRD 77): the preview shows the draft's
          look, and the template's while the styles are untouched. */}
      <SiteStylesSheet styles={data.styles} />
      <SiteStylesContext.Provider value={data.styles ?? null}>
        <PagePaywallsContext.Provider value={paywalls}>
          {/* Split tests show their first variant; no one is assigned. */}
          <ExperimentContext.Provider value={noTests}>
            {/* The terms the draft mentions (PRD 96). */}
            <GlossaryTerms terms={data.terms}>
              <div onSubmitCapture={holdSubmit} className="contents">
                {data.header && (
                  <SiteContext.Provider
                    value={{ nav, part: true, preview: true }}
                  >
                    <Content
                      key={`header-${data.header.publishedAt}`}
                      content={data.header.content}
                    />
                  </SiteContext.Provider>
                )}
                <SiteContext.Provider
                  value={{ nav, part: false, preview: true }}
                >
                  <main id="main-content">
                    <Content
                      key={`${data.page.slug}-${data.page.publishedAt}`}
                      content={withoutSitePartBlocks(data.page.content)}
                    />
                  </main>
                </SiteContext.Provider>
                {data.footer && (
                  <SiteContext.Provider
                    value={{ nav, part: true, preview: true }}
                  >
                    <Content
                      key={`footer-${data.footer.publishedAt}`}
                      content={data.footer.content}
                    />
                  </SiteContext.Provider>
                )}
              </div>
            </GlossaryTerms>
          </ExperimentContext.Provider>
        </PagePaywallsContext.Provider>
      </SiteStylesContext.Provider>
      <PreviewMark expiresAt={data.expiresAt} />
    </MediaContext.Provider>
  );
}
