/*
 * What a paywall does (PRD 94): its events, the checkout a plan's button
 * starts, and the sign-up and sign-in round trips that come back to the
 * page. A visitor who isn't signed in signs up first and comes back to
 * `?paywall-plan=<plan>`, which picks the checkout up where it left off
 * (with `&paywall-interval=year` for the yearly price, PRD 125).
 */
import {
  type AccessRule,
  type BillingInterval,
  lockCheckSchema,
  overlaySourceOf,
  type PaidPlanId,
  type PaywallClickTarget,
  type PaywallSale,
  pageAccessCheckSchema,
  paywallIntervalParam,
  paywallPayerSchema,
  paywallResumeParam,
  paywallReturnParam,
} from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { analytics } from "../../../lib/analytics";
import { api, post } from "../../../lib/api";
import { visitFacts } from "../../../lib/visit";
import { sessionOptions } from "../../auth/queries";
import { browserDevice } from "../overlays/facts";
import type { LockInfo } from "./context";
import { firstShowing } from "./shown";

/** The visitor's device and where their visit came from, for events and checkout. */
function reach() {
  const visit = visitFacts();
  return {
    device: browserDevice(),
    source: overlaySourceOf(visit.referrer, visit.utm),
  };
}

/**
 * The paywall a store sale starts from (PRD 94, part C): checkout keeps it
 * with the order, so once paid the products count as its conversion.
 */
export const paywallSaleOf = (
  lock: LockInfo,
  products: string[],
): PaywallSale => ({
  paywall: lock.paywall || null,
  path: pageAddress(),
  ...reach(),
  products,
});

/** The address without a paywall's own params: where checkout comes back to. */
export function pageAddress(href = window.location.href) {
  const url = new URL(href, window.location.origin);
  url.searchParams.delete(paywallReturnParam);
  url.searchParams.delete(paywallResumeParam);
  url.searchParams.delete(paywallIntervalParam);
  return `${url.pathname}${url.search}`;
}

/** The page, to pick the plan's checkout up at, yearly when it says so. */
const resumeAt = (
  path: string,
  plan: PaidPlanId,
  interval?: BillingInterval,
) => {
  const url = new URL(path, "http://site.invalid");
  url.searchParams.set(paywallResumeParam, plan);
  if (interval === "year") url.searchParams.set(paywallIntervalParam, interval);
  else url.searchParams.delete(paywallIntervalParam);
  return `${url.pathname}${url.search}`;
};

/** Sign up, then back to the page; with a plan, its checkout picks up there. */
export function signUpHref(
  path: string,
  plan?: PaidPlanId,
  interval?: BillingInterval,
) {
  const back = plan ? resumeAt(path, plan, interval) : path;
  return `/sign-up?redirect=${encodeURIComponent(back)}`;
}
export const signInHref = (path: string) =>
  `/sign-in?redirect=${encodeURIComponent(path)}`;
/**
 * Someone signed in with no workspace to bill: they name one in
 * onboarding, which comes straight back to the plan's checkout.
 */
export const workspaceHref = (
  path: string,
  plan: PaidPlanId,
  interval?: BillingInterval,
) =>
  `/onboarding?step=workspace&redirect=${encodeURIComponent(resumeAt(path, plan, interval))}`;

/** Which workspace a paywall's checkout would bill, for a signed-in visitor. */
export const paywallPayerOptions = queryOptions({
  queryKey: ["site", "paywall-payer"],
  queryFn: ({ signal }) =>
    api("/api/site/paywall-payer", paywallPayerSchema, signal),
  staleTime: 30_000,
  retry: false,
});

/** Shown once per paywall and page view, however many locks show it. */
export function trackShown(lock: LockInfo) {
  if (lock.preview || !firstShowing(lock.paywall || "default")) return;
  analytics.track("paywall_shown", {
    paywall: lock.paywall,
    lock: lock.lock,
    path: window.location.pathname,
    ...reach(),
  });
}

const placeKey = "paywall-place";
/** How much of the text above stays in view when the page opens. */
const lead = 120;
/**
 * Where the reader was when they chose a plan or Sign in, and where the
 * paywall they chose it on starts, so the page opens there when they're
 * back from signing up or Stripe's checkout.
 */
export function rememberPlace(from?: Element | null) {
  try {
    const wall = from?.closest(".site-locked");
    sessionStorage.setItem(
      placeKey,
      JSON.stringify({
        path: window.location.pathname,
        top: Math.round(window.scrollY),
        start: wall
          ? Math.round(wall.getBoundingClientRect().top + window.scrollY)
          : null,
        at: Date.now(),
      }),
    );
  } catch {
    // Storage switched off: they start at the top.
  }
}
/**
 * Where to put the reader back on this page, from the last hour, or null.
 * Still locked, exactly where they were. Opened, where the members' part
 * now starts if they'd scrolled into the paywall: it's usually shorter
 * than the paywall was, so their old offset can be past the end.
 */
export function rememberedPlace(opened: boolean): number | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(placeKey) ?? "null") as {
      path?: unknown;
      top?: unknown;
      start?: unknown;
      at?: unknown;
    } | null;
    if (
      saved?.path !== window.location.pathname ||
      typeof saved.top !== "number" ||
      typeof saved.at !== "number" ||
      Date.now() - saved.at > 3_600_000
    )
      return null;
    if (!opened || typeof saved.start !== "number") return saved.top;
    return Math.min(saved.top, Math.max(0, saved.start - lead));
  } catch {
    // Unreadable: the top.
  }
  return null;
}
export function forgetPlace() {
  try {
    sessionStorage.removeItem(placeKey);
  } catch {
    // Nothing kept.
  }
}

export function trackClicked(
  lock: LockInfo,
  target: PaywallClickTarget,
  { plan, from }: { plan?: string; from?: Element | null } = {},
) {
  if (lock.preview) return;
  rememberPlace(from);
  analytics.track("paywall_clicked", {
    paywall: lock.paywall,
    target,
    ...(plan ? { plan } : {}),
    path: window.location.pathname,
    ...reach(),
  });
}

/**
 * Starts the plan's checkout for the signed-in visitor's workspace, and
 * goes to Stripe. It comes back to the page with `?paywall=done`. A lock
 * showing no published paywall (the plain message) sends none: the
 * subscription is credited to the default.
 */
export async function startPaywallCheckout(
  lock: { paywall: string | null },
  plan: PaidPlanId,
  language: string | null,
  // Monthly unless it says yearly (PRD 125).
  interval?: BillingInterval,
) {
  const { url } = await post(
    "/api/site/paywall-checkout",
    z.object({ url: z.string() }),
    {
      plan,
      ...(interval ? { interval } : {}),
      paywall: lock.paywall || null,
      path: pageAddress(),
      ...reach(),
      ...(language ? { language } : {}),
    },
  );
  window.location.assign(url);
}

/**
 * Whether a lock sealed on this page has opened for the visitor. The
 * server checks what it seals at the address now (the page in its
 * language, the header and the footer). A lock it no longer closes, or
 * one it doesn't cover (in a test's variant or an audience's content), is
 * asked by its rule: open when the visitor passes it now.
 */
export async function pageOpened(
  path: string,
  sealed: readonly { id: string; rule: AccessRule }[],
) {
  const check = await api(
    `/api/site/page-access?path=${encodeURIComponent(path)}`,
    pageAccessCheckSchema,
  );
  if (check.open) return true;
  const rules = new Map(
    sealed
      .filter((lock) => !check.closed.includes(lock.id))
      .map((lock) => [JSON.stringify(lock.rule), lock.rule]),
  );
  const answers = await Promise.all(
    [...rules.values()].map((rule) =>
      post("/api/site/lock-check", lockCheckSchema, { rule, paywall: null }),
    ),
  );
  return answers.some((answer) => answer.open);
}

/**
 * Whether the visitor is signed in, as far as the browser knows yet, and
 * whether it doesn't know yet (the server's HTML never does).
 */
export function useSignedIn(preview: boolean) {
  const session = useQuery({ ...sessionOptions, enabled: !preview });
  return { signedIn: !!session.data?.user, pending: session.isPending };
}
