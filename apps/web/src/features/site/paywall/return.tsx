/*
 * Back on a members-only page (PRD 94): a page of the site, or a coded page
 * with `<Locked>`. After checkout (`?paywall=done`) it asks the server,
 * every second or so, whether a lock on the page has opened for this
 * visitor: only Stripe's webhook writes the subscription, so it never
 * unlocks from the browser alone. Once one has, what's on the page is
 * fetched again and opens where the reader was, with "You're in". A slow
 * webhook gets a note and a Refresh. After sign-up (`?paywall-plan=pro`)
 * it picks the plan's checkout up again: someone with no workspace to bill
 * names one first, and one whose workspace already pays gets its billing.
 *
 * Part B: a copy sealed without asking the meter (the server's shared
 * render, which counts nobody's free reads) is asked for once more, and
 * "Free with your email" says here that the page opened.
 */
import {
  type AccessRule,
  billingIntervalSchema,
  type PageContent,
  type PaidPlanId,
  paidPlanIdSchema,
  paywallIntervalParam,
  paywallPayerCodes,
  paywallResumeParam,
  paywallReturnParam,
  readAccessRule,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { useUiStore } from "../../../stores/ui-store";
import { sessionOptions } from "../../auth/queries";
import {
  forgetPlace,
  pageAddress,
  paywallPayerOptions,
  rememberedPlace,
  startPaywallCheckout,
  workspaceHref,
} from "./actions";
import { type PaywallOpened, paywallOpenedEvent } from "./email";

/** How long it waits for the webhook before saying so. */
const waitMs = 20_000;
const everyMs = 1_200;

/** A sealed Locked node: a lock this visitor doesn't pass. */
export type SealedLock = {
  id: string;
  rule: AccessRule;
  /** The paywall the server chose for it; null for the plain message. */
  paywall: string | null;
  /** The page's own lock. */
  page: boolean;
  /** Free reads apply to it (part B). */
  meter?: boolean;
};

/** The sealed Locked nodes in a tree, in the order the page draws them. */
export function sealedLocks(content: PageContent | undefined): SealedLock[] {
  if (!content) return [];
  const found: SealedLock[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = content[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    const props = node.props as {
      sealed?: boolean;
      rule?: unknown;
      paywall?: string | null;
      page?: boolean;
      meter?: boolean;
    };
    if (node.type.resolvedName === "Locked" && props.sealed === true)
      found.push({
        id,
        rule: readAccessRule(props.rule) ?? { paid: true },
        paywall: props.paywall || null,
        page: props.page === true,
        ...(props.meter === true ? { meter: true } : {}),
      });
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      visit(child);
  };
  visit("ROOT");
  return found;
}

type State = "idle" | "waiting" | "in" | "slow" | "opened";
type Problem = { text: string; link?: { href: string; label: string } };

export function PaywallReturn({
  sealed,
  paywall,
  check,
  reopen,
  signedOutCopy = false,
  uncounted = false,
}: {
  /** Whether anything on the page is still locked for this visitor. */
  sealed: boolean;
  /** The paywall a resumed checkout is credited to; null for the default. */
  paywall: string | null;
  /** Whether a lock on the page has opened for the visitor now. */
  check: () => Promise<boolean>;
  /** Fetches what's on the page again, as it is for them now. */
  reopen: () => Promise<unknown>;
  /**
   * What's on screen was sealed for someone signed out: the server's
   * shared render (past a visitor's limit of personal ones), or a page
   * from before they signed in in another tab.
   */
  signedOutCopy?: boolean;
  /**
   * A lock on the page allows free reads, and what's on screen was sealed
   * without asking the meter (part B): asked for once more.
   */
  uncounted?: boolean;
}) {
  const search: string = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const navigate = useNavigate();
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  const signedIn = !!session.data?.user;
  const language = useUiStore((state) => state.siteLanguage);
  const params = new URLSearchParams(search);
  const returned = params.get(paywallReturnParam);
  const resume = paidPlanIdSchema.safeParse(params.get(paywallResumeParam));
  // The yearly price, when that's what they chose (PRD 125).
  const interval = billingIntervalSchema.safeParse(
    params.get(paywallIntervalParam),
  ).data;
  const [state, setState] = useState<State>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [opened, setOpened] = useState("");
  const handled = useRef("");
  /** Whether it has asked the server already on this page. */
  const asked = useRef(false);
  // Its waits stop when it goes: the reader left the page.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /**
   * The address without the paywall's own params. Every other param, the
   * hash and the reader's place stay.
   */
  const tidy = () => {
    void navigate({
      to: ".",
      search: (previous: Record<string, unknown>) => {
        const {
          [paywallReturnParam]: _returned,
          [paywallResumeParam]: _resume,
          [paywallIntervalParam]: _interval,
          ...rest
        } = previous;
        return rest;
      },
      hash: true,
      replace: true,
      resetScroll: false,
    });
  };

  /** Back where they chose a plan, or where they are now. */
  const goBack = (top: number | null) => {
    forgetPlace();
    if (top === null) return;
    // After the page has drawn what it fetched.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        window.scrollTo({ top, behavior: "instant" }),
      ),
    );
  };

  /** Fetches the page again, as it is for them now, where they were. */
  const open = async () => {
    const top = rememberedPlace(true) ?? window.scrollY;
    await reopen();
    if (alive.current) goBack(top);
  };

  /** Asks until a lock opens, the wait runs out, or the reader leaves. */
  const wait = async (until: number) => {
    setState("waiting");
    while (alive.current && Date.now() < until) {
      const opened = await check().catch(() => false);
      if (!alive.current) return;
      if (opened) {
        await open();
        if (alive.current) setState("in");
        return;
      }
      await new Promise((done) => setTimeout(done, everyMs));
    }
    if (alive.current) setState("slow");
  };

  /** On to the plan's checkout, or what stands in its way. */
  const resumeCheckout = async (plan: PaidPlanId) => {
    try {
      await startPaywallCheckout({ paywall }, plan, language, interval);
    } catch (error) {
      if (!alive.current) return;
      const code = error instanceof ApiError ? error.code : undefined;
      // No workspace to bill: they name one, and come straight back.
      if (code === paywallPayerCodes["no-workspace"]) {
        window.location.assign(workspaceHref(pageAddress(), plan, interval));
        return;
      }
      if (code === paywallPayerCodes["already-subscribed"]) {
        const payer = await client
          .fetchQuery(paywallPayerOptions)
          .catch(() => null);
        setProblem({
          text: (error as Error).message,
          link: payer?.billing
            ? { href: payer.billing, label: "Open billing" }
            : undefined,
        });
        return;
      }
      setProblem({
        text:
          error instanceof Error
            ? error.message
            : "Checkout didn't open. Choose your plan again.",
      });
    }
  };

  // Back from checkout, or from signing up on the way to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per arrival
  useEffect(() => {
    const key = `${returned ?? ""}|${resume.success ? resume.data : ""}|${signedIn}`;
    if (handled.current === key) return;
    if (returned === "done") {
      handled.current = key;
      asked.current = true;
      tidy();
      if (sealed) void wait(Date.now() + waitMs);
      else {
        goBack(rememberedPlace(true));
        setState("in");
      }
      return;
    }
    if (returned === "cancelled") {
      handled.current = key;
      asked.current = true;
      tidy();
      goBack(rememberedPlace(false));
      return;
    }
    if (resume.success && session.isFetched) {
      handled.current = key;
      asked.current = true;
      tidy();
      // Signed in and still locked out: on to the plan's checkout.
      if (signedIn && sealed) void resumeCheckout(resume.data);
    }
  }, [returned, resume.success, signedIn, session.isFetched]);

  // Signed in, with a copy sealed for someone signed out: fetched again
  // once, as it is for them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per page
  useEffect(() => {
    if (
      !signedIn ||
      !signedOutCopy ||
      returned ||
      resume.success ||
      asked.current
    )
      return;
    asked.current = true;
    void reopen().catch(() => undefined);
  }, [signedIn, signedOutCopy]);

  // A copy sealed without counting free reads: fetched again once, so the
  // server counts one for this browser (setting its reader) if any are
  // left. A page read already this month opens for nothing. After the
  // commit, so a remount straight after (React's dev checks) doesn't
  // cancel the fetch it started.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per page
  useEffect(() => {
    if (!uncounted || returned || resume.success || asked.current) return;
    const timer = setTimeout(() => {
      if (asked.current) return;
      asked.current = true;
      void reopen().catch(() => undefined);
    });
    return () => clearTimeout(timer);
  }, [uncounted]);

  // "Free with your email" opened the page (part B).
  useEffect(() => {
    const onOpened = (event: Event) => {
      setOpened((event as CustomEvent<PaywallOpened>).detail.text);
      setState("opened");
    };
    window.addEventListener(paywallOpenedEvent, onOpened);
    return () => window.removeEventListener(paywallOpenedEvent, onOpened);
  }, []);

  // "You're in" goes after a few seconds.
  useEffect(() => {
    if (state !== "in" && state !== "opened") return;
    const timer = setTimeout(() => setState("idle"), 6000);
    return () => clearTimeout(timer);
  }, [state]);

  if (problem)
    return (
      <div role="alert" className="site-paywall-notice">
        <span>
          {problem.text}
          {problem.link && (
            <>
              {" "}
              <a href={problem.link.href}>{problem.link.label}</a>
            </>
          )}
        </span>
        <button type="button" onClick={() => setProblem(null)}>
          OK
        </button>
      </div>
    );
  // A trial takes no payment, so neither note says there was one.
  if (state === "waiting")
    return (
      <div role="status" className="site-paywall-notice">
        Subscription started. Opening the page…
      </div>
    );
  if (state === "in")
    return (
      <div role="status" className="site-paywall-notice">
        You're in. Enjoy the rest.
      </div>
    );
  if (state === "opened")
    return (
      <div role="status" className="site-paywall-notice">
        {opened}
      </div>
    );
  if (state === "slow")
    return (
      <div role="status" className="site-paywall-notice">
        <span>
          Your subscription went through. Access can take a minute to arrive.
        </span>
        <button
          type="button"
          onClick={() => void wait(Date.now() + waitMs / 2)}
        >
          Refresh
        </button>
      </div>
    );
  return null;
}
