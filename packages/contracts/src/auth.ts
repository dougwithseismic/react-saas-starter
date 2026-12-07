import { z } from "zod";

// Social sign-in providers the server can offer, in the order the sign-in
// page shows them.
export const socialProviderIds = ["google", "github"] as const;
export type SocialProviderId = (typeof socialProviderIds)[number];

// How long emailed links work. The server hands these to Better Auth, and the
// sign-in, forgot-password and reset pages say them, so the two can't drift.
export const signInLinkMinutes = 5;
export const resetLinkMinutes = 60;

/** "5 minutes", "an hour", "2 hours". */
export function linkLifetime(minutes: number) {
  if (minutes === 60) return "an hour";
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}

/*
 * "Someone is signed in on this browser", for a page's first paint. Site
 * pages are rendered without cookies and shared by every visitor, so the
 * header draws both of its buttons and `<html data-signed-in>` picks one:
 * the web app's index.html sets it before anything paints from the hint it
 * keeps in localStorage under this key, the server sets it on a page it
 * rendered for a signed-in visitor, and the browser keeps both in step
 * with the session (apps/web/src/lib/signed-in-hint.ts). A boolean only,
 * and it grants nothing.
 */
export const signedInAttribute = "data-signed-in";
export const signedInHintKey = "signed-in";

// GET /api/auth-methods: which sign-in methods this deployment offers, so the
// sign-in page shows only what works. Public; holds no secrets.
export const authMethodsResponseSchema = z.object({
  // A sign-in link by email (when email is set up: RESEND_API_KEY and EMAIL_FROM).
  magicLink: z.boolean(),
  passkey: z.boolean(),
  twoFactor: z.boolean(),
  // Configured social providers, in `socialProviderIds` order.
  social: z.array(z.enum(socialProviderIds)),
  // The verification email can be sent.
  emailVerification: z.boolean(),
  // The password reset email can be sent.
  passwordReset: z.boolean(),
});
export type AuthMethods = z.infer<typeof authMethodsResponseSchema>;
