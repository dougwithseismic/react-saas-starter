import { z } from "zod";

/**
 * Single sign-on for an organisation (PRD 64). One OpenID Connect provider per
 * organisation, set up by an owner in the organisation's settings. The
 * client secret goes in and never comes back out.
 */

// The error code Better Auth answers a refused password or emailed-link
// sign-in with when the organisation requires single sign-on.
export const ssoRequiredCode = "SSO_REQUIRED";
export const ssoRequiredMessage =
  "Your organisation signs in with single sign-on. Choose “Sign in with SSO” and use your work email.";
export const ssoNotSetUpCode = "SSO_NOT_SET_UP";
// The SSO callback's error when the identity provider asserts an email
// outside the provider's verified domain.
export const ssoEmailOutsideDomainCode = "SSO_EMAIL_OUTSIDE_DOMAIN";

const domainPattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** "@Acme.com " → "acme.com". Doesn't validate; see `ssoDomainSchema`. */
export function normalizeSsoDomain(value: string) {
  return value.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
}

export const ssoDomainSchema = z
  .string()
  .transform(normalizeSsoDomain)
  .pipe(
    z
      .string()
      .regex(domainPattern, "Enter an email domain, such as example.com"),
  );

const httpsUrl = z
  .url({ message: "Enter a full address starting with https://" })
  .max(500);

export const ssoProviderInputSchema = z.object({
  // The issuer exactly as the identity provider states it in its discovery
  // document (Okta: https://acme.okta.com, Google:
  // https://accounts.google.com).
  issuer: httpsUrl,
  // Only when it isn't `<issuer>/.well-known/openid-configuration`.
  discoveryUrl: httpsUrl.optional(),
  clientId: z.string().trim().min(1, "Enter the client ID").max(500),
  // Required the first time. Left out (or empty) on a later save, the stored
  // secret is kept.
  clientSecret: z.string().max(2000).optional(),
  domain: ssoDomainSchema,
});
export type SsoProviderInput = z.input<typeof ssoProviderInputSchema>;

export const ssoRequireInputSchema = z.object({ required: z.boolean() });

export const ssoProviderSchema = z.object({
  issuer: z.string(),
  discoveryUrl: z.string().nullable(),
  // The client ID isn't a secret (it's in every sign-in address); the
  // client secret never leaves the server.
  clientId: z.string(),
  clientSecretSet: z.boolean(),
  domain: z.string(),
  domainVerified: z.boolean(),
  // The DNS TXT record that proves the organisation owns the domain, while
  // it is unverified.
  domainRecord: z.object({ name: z.string(), value: z.string() }).nullable(),
  requireSso: z.boolean(),
  createdAt: z.string(),
});
export type SsoProvider = z.infer<typeof ssoProviderSchema>;

export const ssoSettingsSchema = z.object({
  // Paste into the identity provider as the sign-in redirect URI. Known
  // before the provider is saved, so the app can be made first.
  callbackUrl: z.string(),
  provider: ssoProviderSchema.nullable(),
});
export type SsoSettings = z.infer<typeof ssoSettingsSchema>;
