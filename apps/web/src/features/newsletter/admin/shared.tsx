/*
 * What Admin → Newsletter's screens share (PRD 100, part A): the tabs
 * between posts and sending, a post's status badge, the note that adds the
 * post and archive pages, and the note that says sending is blocked or
 * paused, with where to fix it.
 */
import {
  formatPrice,
  type MoneyTotals,
  newsletterPageSlugList,
  newsletterPageSlugs,
  type PostStatus,
  postStatusLabels,
} from "@repo/contracts";
import { Alert, Badge, Button, cn, tabTriggerClass, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { pagesKey, pagesOptions } from "../../admin/queries";
import {
  finalSlug,
  GroupField,
  typedSlug,
  useReadOnly,
} from "../../store/admin/shared";
import { refreshNewsletter, sendingOptions } from "../queries";

const tabs = [
  { to: "/admin/newsletter", label: "Posts" },
  { to: "/admin/newsletter/sending", label: "Sending" },
  // Welcome emails and referrals (part B).
  { to: "/admin/newsletter/grow", label: "Grow" },
  // Posts and subscribers from Substack, beehiiv, Ghost and Kit (part C1).
  { to: "/admin/newsletter/import", label: "Import" },
  // The show episodes' feeds describe (PRD 122, part A).
  { to: "/admin/newsletter/podcast", label: "Podcast" },
] as const;
export type NewsletterTab = (typeof tabs)[number]["to"];

/** Posts, Sending, Grow, Import and Podcast, as links (each has its own address). */
export function NewsletterTabs({ current }: { current: NewsletterTab }) {
  return (
    // Five tabs don't fit beside a phone's toolbar buttons: they scroll.
    <nav
      aria-label="Newsletter"
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={tab.to === current ? "page" : undefined}
          activeOptions={{ exact: true, includeSearch: false }}
          className={cn(tabTriggerClass, "shrink-0")}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

// The store admin's (courses use them too).
export { finalSlug, GroupField, typedSlug, useReadOnly };

export function PostStatusBadge({ status }: { status: PostStatus }) {
  return (
    <Badge
      variant={
        status === "published"
          ? "success"
          : status === "scheduled"
            ? "tint"
            : status === "archived"
              ? "outline"
              : "neutral"
      }
    >
      {postStatusLabels[status]}
    </Badge>
  );
}

/** A count as people read it: "1,204". */
export const count = (value: number) => value.toLocaleString("en-GB");

/** A field's length against its limit: "42 / 120". */
export const counter = (text: string, max: number) => `${text.length} / ${max}`;

/** "1 person", "1,204 people". */
export const people = (value: number) =>
  `${count(value)} ${value === 1 ? "person" : "people"}`;

/** Money totals as people read them: "£19.00", or "£19.00 + $5.00". */
export const money = (totals: MoneyTotals) =>
  totals.length === 0
    ? "—"
    : totals.map((sum) => formatPrice(sum.amount, sum.currency)).join(" + ");

/** A rate as a percentage, to two places: "0.12%". */
export const percent = (rate: number) => `${(rate * 100).toFixed(2)}%`;

const dateTime = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
/** A moment as the editor shows it: "Tue 2 Dec, 09:00". */
export const when = (iso: string) => dateTime.format(new Date(iso));

/** A value once it has stopped changing for `delay` ms. */
export function useSettled<T>(value: T, delay = 400): T {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  // biome-ignore lint/correctness/useExhaustiveDependencies: compared by value
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [key, delay]);
  return settled;
}

/** A small button that copies a value, saying so for a moment. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
      title={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard
          .writeText(value)
          .then(() => setCopied(true))
          .catch(() => toast.error("Couldn't copy. Select it and copy it."))
      }
    >
      {copied ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

const addedSchema = z.object({ added: z.array(z.string()) });

const pageNames: Record<string, string> = {
  [newsletterPageSlugs.post]: "post",
  [newsletterPageSlugs.archive]: "archive",
};

/**
 * Adds the post and archive pages when either is missing, and says when
 * one isn't published yet: without them posts have no page on the site.
 * Read from the pages list, by their slugs.
 */
export function NewsletterPagesAlert() {
  const pages = useQuery(pagesOptions);
  const readOnly = useReadOnly();
  const add = useMutation({
    mutationFn: () => post(`/api/admin/newsletter/pages`, addedSchema),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: pagesKey });
      refreshNewsletter();
      toast.success(
        added.length
          ? "Added the newsletter's post and archive pages"
          : "The newsletter's pages were already there",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  if (!pages.data) return null;
  const found = newsletterPageSlugList.map((slug) => ({
    slug,
    name: pageNames[slug] ?? slug,
    page: pages.data.pages.find((page) => page.slug === slug) ?? null,
  }));
  const missing = found.filter((each) => !each.page);
  const unpublished = found.filter(
    (each) => each.page && each.page.status !== "published",
  );
  if (missing.length)
    return (
      <Alert
        tone="warning"
        title={
          missing.length === found.length
            ? "Your site has no newsletter post or archive page yet"
            : `Your site has no newsletter ${missing[0]?.name} page yet`
        }
        action={
          !readOnly && (
            <Button
              size="sm"
              loading={add.isPending}
              onClick={() => add.mutate()}
            >
              Add {missing.length === 1 ? "it" : "them"}
            </Button>
          )
        }
      >
        Every post and the archive at /newsletter are shown through pages you
        design once in the editor. Until they're there, those addresses answer
        “not found”. Emails still send.
      </Alert>
    );
  if (unpublished.length)
    return (
      <Alert
        tone="info"
        title="Publish the newsletter's pages to show posts on the site"
        action={unpublished.map((each) =>
          each.page ? (
            <Button key={each.slug} size="sm" variant="secondary" asChild>
              <Link
                to="/admin/pages/$pageId/edit"
                params={{ pageId: each.page.id }}
              >
                Open the {each.name} page
              </Link>
            </Button>
          ) : null,
        )}
      >
        Design how every {unpublished.map((each) => each.name).join(" and ")}{" "}
        looks in the editor, then publish. Until then visitors get “not found”.
      </Alert>
    );
  return null;
}

/**
 * Why a send past the test list would be refused now, or that sending is
 * paused for complaints, with a link to the Sending tab. Nothing while
 * sending may go.
 */
export function SendingAlert({
  linked = true,
  what = "Emails",
}: {
  linked?: boolean;
  /** What's held to the test list, where it isn't every email shown. */
  what?: string;
}) {
  const sending = useQuery(sendingOptions);
  const data = sending.data;
  if (!data) return null;
  const open = linked ? (
    <Button size="sm" variant="secondary" asChild>
      <Link to="/admin/newsletter/sending">Open Sending</Link>
    </Button>
  ) : undefined;
  if (data.health.paused)
    return (
      <Alert tone="danger" title="Sending is paused" action={open}>
        {data.health.paused.reason} Nothing goes out until you resume it.
      </Alert>
    );
  if (data.blocked)
    return (
      <Alert
        tone="warning"
        title={`${what} can only go to your test list`}
        action={open}
      >
        {data.blocked}
      </Alert>
    );
  return null;
}
