/*
 * What a visitor on the sign-in pages is on the way to, read from the
 * `redirect` they arrived with, so the heading says what they're joining
 * and nothing is promised that doesn't apply:
 *
 * - a paid plan, when a paywall sent them to sign up before its checkout
 *   (`?paywall-plan=pro`, yearly with `paywall-interval=year`), or a
 *   pricing card did before Billing opens it
 *   (`/organisation/billing?plan=pro&interval=year`): only then does the
 *   page talk about checkout and cancelling;
 * - the community (anything under /community);
 * - a course (anything under /courses);
 * - nothing in particular: neutral words that fit any site.
 *
 * Words only: where they land after signing in is decided elsewhere
 * (`safeRedirect`, features/members/landing.ts).
 */
import {
  coursesPath,
  type PaidPlanId,
  paidPlanIds,
  paywallIntervalParam,
  paywallResumeParam,
  plans,
  samplePlanNote,
} from "@repo/contracts";
import { pickedPlan, planCheckoutOf } from "../billing/plan-checkout";
import { safeRedirect } from "./queries";

export type AuthIntent =
  | {
      kind: "plan";
      plan: PaidPlanId;
      yearly: boolean;
      /**
       * What sent them: a pricing card, on to Billing, or a paywall, back to
       * its page and its checkout.
       */
      from: "pricing" | "paywall";
    }
  | { kind: "community" }
  | { kind: "course" }
  | { kind: "none" };

const none: AuthIntent = { kind: "none" };

export function authIntent(redirect: string | null | undefined): AuthIntent {
  // Only a `redirect` that would be followed says anything.
  if (!redirect || safeRedirect(redirect) !== redirect) return none;
  let url: URL;
  try {
    url = new URL(redirect, "http://site.invalid");
  } catch {
    return none;
  }
  const checkout = planCheckoutOf(redirect);
  if (checkout)
    return {
      kind: "plan",
      plan: checkout.plan,
      yearly: checkout.interval === "year",
      from: "pricing",
    };
  const plan = url.searchParams.get(paywallResumeParam);
  if (plan && (paidPlanIds as readonly string[]).includes(plan))
    return {
      kind: "plan",
      plan: plan as PaidPlanId,
      yearly: url.searchParams.get(paywallIntervalParam) === "year",
      from: "paywall",
    };
  const first = `/${url.pathname.split("/").filter(Boolean)[0] ?? ""}`;
  if (first === "/community") return { kind: "community" };
  if (first === coursesPath) return { kind: "course" };
  return none;
}

type Copy = {
  title: string;
  description: string;
  /** Short reassurances under the form; none unless they apply. */
  points: string[];
};

/**
 * Whether the plan's next step is checkout: unknown (`sold` not loaded)
 * counts as yes, the usual case. Only a pricing card's plan waits in
 * Billing when checkout doesn't sell it; a paywall's goes back to its page.
 */
const toCheckout = (
  intent: Extract<AuthIntent, { kind: "plan" }>,
  sold?: readonly PaidPlanId[],
) => intent.from !== "pricing" || !sold || sold.includes(intent.plan);

/**
 * The sign-up page's heading, line and reassurances. `sold` is the paid
 * plans checkout sells (`GET /api/billing/plans`): a pricing card's plan it
 * doesn't, with payments not connected, is promised in Billing, not at
 * checkout. On the starter's demo (`samples`, from the same answer) the
 * plan is a sample, and the page says so: the visitor is trying how a
 * product bills, not paying for the starter.
 */
export function signUpCopy(
  intent: AuthIntent,
  sold?: readonly PaidPlanId[],
  samples = false,
): Copy {
  switch (intent.kind) {
    case "plan": {
      const name = plans[intent.plan].name;
      const picked = pickedPlan(intent.plan, intent.yearly ? "year" : "month");
      const title = samples
        ? `Create your account to try ${name}`
        : `Create your account to start ${name}`;
      const sample = samples ? `${samplePlanNote} ` : "";
      if (!toCheckout(intent, sold))
        return {
          title,
          description: `${sample}Your account comes first, then Billing, with ${name} picked${intent.yearly ? " and billed yearly" : ""}. Payments aren't connected here yet, so nothing is charged.`,
          points: [],
        };
      return {
        title,
        description: `${sample}Your account comes first, then checkout for ${picked}.`,
        points: ["Checkout is the next step", "Cancel any time"],
      };
    }
    case "community":
      return {
        title: "Join the community",
        description:
          "Create your account to post, reply and follow what's new.",
        points: [],
      };
    case "course":
      return {
        title: "Create your account to start learning",
        description:
          "Your account keeps your place in the course and your progress.",
        points: [],
      };
    default:
      return {
        title: "Create your account",
        description: "It's free and takes a minute.",
        points: [],
      };
  }
}

/** The line under "Welcome back" on the sign-in page. */
export function signInLine(
  intent: AuthIntent,
  sold?: readonly PaidPlanId[],
  samples = false,
): string {
  switch (intent.kind) {
    case "plan": {
      const name = plans[intent.plan].name;
      const sample = samples ? ", a sample plan" : "";
      return toCheckout(intent, sold)
        ? `Sign in to carry on to checkout for ${name}${sample}.`
        : `Sign in to carry on to ${name}${sample}${sample && ","} in Billing.`;
    }
    case "community":
      return "Sign in to get back to the community.";
    case "course":
      return "Sign in to get back to your course.";
    default:
      return "Sign in to pick up where you left off.";
  }
}
