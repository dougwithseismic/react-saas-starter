/*
 * What a visitor on the sign-in pages is on the way to, read from the
 * `redirect` they arrived with, so the heading says what they're joining
 * and nothing is promised that doesn't apply:
 *
 * - a paid plan, when a paywall sent them to sign up before its checkout
 *   (`?paywall-plan=pro`, yearly with `paywall-interval=year`): only then
 *   does the page talk about checkout and cancelling;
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
} from "@repo/contracts";
import { safeRedirect } from "./queries";

export type AuthIntent =
  | { kind: "plan"; plan: PaidPlanId; yearly: boolean }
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
  const plan = url.searchParams.get(paywallResumeParam);
  if (plan && (paidPlanIds as readonly string[]).includes(plan))
    return {
      kind: "plan",
      plan: plan as PaidPlanId,
      yearly: url.searchParams.get(paywallIntervalParam) === "year",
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

/** The sign-up page's heading, line and reassurances. */
export function signUpCopy(intent: AuthIntent): Copy {
  switch (intent.kind) {
    case "plan": {
      const name = plans[intent.plan].name;
      return {
        title: `Create your account to start ${name}`,
        description: `Your account comes first, then checkout for ${name}${intent.yearly ? ", billed yearly" : ""}.`,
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
export function signInLine(intent: AuthIntent): string {
  switch (intent.kind) {
    case "plan":
      return `Sign in to carry on to checkout for ${plans[intent.plan].name}.`;
    case "community":
      return "Sign in to get back to the community.";
    case "course":
      return "Sign in to get back to your course.";
    default:
      return "Sign in to pick up where you left off.";
  }
}
