import { z } from "zod";

// Social sign-in providers the server can offer, in the order the sign-in
// page shows them.
export const socialProviderIds = ["google", "github"] as const;
export type SocialProviderId = (typeof socialProviderIds)[number];

// GET /api/auth-methods: which sign-in methods this deployment offers, so the
// sign-in page shows only what works. Public; holds no secrets.
export const authMethodsResponseSchema = z.object({
  // A sign-in link by email (LOOPS_API_KEY and LOOPS_MAGIC_LINK_TEMPLATE_ID).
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
