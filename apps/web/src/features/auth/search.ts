import { z } from "zod";

// Search params of the sign-in pages. Every field is optional and a bad value
// is dropped rather than failing the page.
export const authSearch = z.object({
  // Where to go after signing in; checked by `safeRedirect` before use.
  redirect: z.string().max(2000).optional().catch(undefined),
  // Prefills the email field (from "Sign in instead", or a reset link).
  email: z.string().max(320).optional().catch(undefined),
  // Sign in to a second account while staying signed in to the first.
  add: z.boolean().optional().catch(undefined),
  // Better Auth's reset and callback links.
  token: z.string().max(500).optional().catch(undefined),
  error: z.string().max(200).optional().catch(undefined),
  // "Sign in with SSO" (PRD 64), so a provider's error lands back on it.
  method: z.enum(["sso"]).optional().catch(undefined),
  // A feature page's Try it (PRD 106): open the read-only demo by itself.
  demo: z.literal(1).optional().catch(undefined),
});

export const redirectSearch = z.object({
  redirect: z.string().max(2000).optional().catch(undefined),
});

// Where a social, magic-link or SSO sign-in comes back to (PRD 101): the
// site page it started from, checked before use.
export const signInDoneSearch = z.object({
  from: z.string().max(2000).optional().catch(undefined),
});

// The onboarding step is in the URL so refresh and Back keep the place.
export const onboardingSteps = [
  "about",
  "workspace",
  "invite",
  "done",
] as const;
export type OnboardingStep = (typeof onboardingSteps)[number];
export const onboardingSearch = redirectSearch.extend({
  step: z.enum(onboardingSteps).optional().catch(undefined),
});

export const accountTabs = [
  "profile",
  "notifications",
  "orders",
  "security",
  "sessions",
  "tokens",
  "privacy",
] as const;
export type AccountTab = (typeof accountTabs)[number];
export const accountSearch = z.object({
  tab: z.enum(accountTabs).optional().catch(undefined),
  // The store order open in Orders (PRD 93, part C), from its email.
  order: z.string().max(200).optional().catch(undefined),
});

export const dashboardSearch = z.object({
  // Set by the email verification link.
  verified: z.coerce.number().optional().catch(undefined),
});
