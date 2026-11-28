import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type AuthMethods,
  authMethodsResponseSchema,
  type SocialProviderId,
  socialProviderIds,
} from "@repo/contracts";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import { emailConfigured } from "./email.js";

type Credentials = { clientId: string; clientSecret: string };

// The social providers with both their client id and secret set, for
// Better Auth's `socialProviders`. A provider with only one is left out.
export function socialProviderCredentials(env: Environment) {
  const pairs: Record<SocialProviderId, [string?, string?]> = {
    google: [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
    github: [env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
  };
  const configured: Partial<Record<SocialProviderId, Credentials>> = {};
  for (const id of socialProviderIds) {
    const [clientId, clientSecret] = pairs[id];
    if (clientId && clientSecret) configured[id] = { clientId, clientSecret };
  }
  return configured;
}

export function configuredSocialProviders(env: Environment) {
  const configured = socialProviderCredentials(env);
  return socialProviderIds.filter((id) => configured[id]);
}

// Have I Been Pwned is called only when this is on. Unset, it is on in
// production, so tests and offline development never reach the network.
export function pwnedPasswordCheck(env: Environment) {
  return (
    (env.PWNED_PASSWORD_CHECK ??
      (env.NODE_ENV === "production" ? "on" : "off")) === "on"
  );
}

export function authMethods(env: Environment): AuthMethods {
  return {
    magicLink: emailConfigured(env, "magicLink"),
    passkey: true,
    twoFactor: true,
    social: configuredSocialProviders(env),
    emailVerification: emailConfigured(env, "verifyEmail"),
    passwordReset: emailConfigured(env, "resetPassword"),
  };
}

// The sign-in page asks which methods to show. It reads configuration only,
// so it never touches the database.
export function authMethodsRoutes(env: Environment) {
  const methods = authMethods(env);
  return new OpenAPIHono<AppEnv>().openapi(
    createRoute({
      method: "get",
      path: "/auth-methods",
      tags: ["Account"],
      responses: {
        200: {
          description:
            "The sign-in methods this deployment offers: magic link (when its Loops template is set), passkeys, two-factor, the configured social providers, and whether verification and password reset emails can be sent. Public.",
          content: {
            "application/json": { schema: authMethodsResponseSchema },
          },
        },
      },
    }),
    (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(methods, 200);
    },
  );
}
