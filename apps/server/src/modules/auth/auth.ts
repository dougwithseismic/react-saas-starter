import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { asc, type Database, eq, schema } from "@repo/db";
import { betterAuth } from "better-auth";
import {
  haveIBeenPwned,
  lastLoginMethod,
  magicLink,
  multiSession,
  openAPI,
  twoFactor,
} from "better-auth/plugins";
import type { Environment } from "../../config/env.js";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { Logger } from "../../lib/logger.js";
import { guardAccountDeletion } from "../account/policy.js";
import { createFlags } from "../affiliates/flags.js";
import { affiliatePlugin } from "../affiliates/plugin.js";
import { createReferrals } from "../affiliates/referrals.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import { experimentPlugin } from "../experiments/plugin.js";
import { createExperiments } from "../experiments/service.js";
import { createOrganizationPlugin } from "../organizations/plugin.js";
import { createEmailSender, emailConfigured } from "./email.js";
import { pwnedPasswordCheck, socialProviderCredentials } from "./methods.js";
export function createAuth(
  db: Database,
  env: Environment,
  analytics: AnalyticsSink = noopAnalytics,
  logger: Pick<Logger, "warn"> = { warn() {} },
) {
  const sendEmail = createEmailSender(env);
  const now = () => new Date();
  const referrals = createReferrals(db, {
    analytics,
    logger,
    now,
    // New referrals are checked for self-referral signs (PRD 27).
    checkReferral: createFlags(db, now).checkReferral,
  });
  // Google and GitHub, each only when both its id and secret are set.
  const socialProviders = socialProviderCredentials(env);
  return betterAuth({
    appName: env.APP_NAME,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: [env.APP_ORIGIN],
    socialProviders,
    account: {
      // A configured provider's verified email signs in to the account with
      // that email. Better Auth still refuses to unlink the last way in.
      accountLinking: {
        enabled: true,
        trustedProviders: Object.keys(socialProviders),
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      sendResetPassword: async ({ user, url }) =>
        sendEmail({
          kind: "resetPassword",
          email: user.email,
          url,
          name: user.name,
        }),
    },
    emailVerification: {
      // Sign-up sends the email only when it can be delivered. Better Auth
      // sends it after the account is committed and logs a failure, so a
      // failing provider never fails sign-up.
      sendOnSignUp: emailConfigured(env, "verifyEmail"),
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) =>
        sendEmail({
          kind: "verifyEmail",
          email: user.email,
          url,
          name: user.name,
        }),
    },
    user: {
      additionalFields: {
        // "admin" runs the affiliate program. input: false means no sign-up
        // or profile update can set it; grant it in the database.
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
        // Set by the web app when the user finishes onboarding.
        onboardedAt: {
          type: "date",
          required: false,
          input: true,
        },
      },
      changeEmail: { enabled: true },
      deleteUser: {
        enabled: true,
        beforeDelete: guardAccountDeletion(db),
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            analytics.identify(user.id);
            analytics.capture("account.created", user.id);
          },
        },
        update: {
          after: async (user) => {
            analytics.capture("account.updated", user.id);
          },
        },
        delete: {
          after: async (user) => {
            analytics.capture("account.deleted", user.id);
          },
        },
      },
      session: {
        delete: {
          after: async (session) => {
            analytics.capture("session.deleted", session.userId);
          },
        },
        create: {
          // A new session opens on the user's earliest organisation, so the
          // app lands somewhere useful without a set-active round trip.
          before: async (session) => {
            if (session.activeOrganizationId) return;
            const [membership] = await db
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(eq(schema.member.userId, session.userId))
              .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
              .limit(1);
            if (!membership) return;
            return {
              data: {
                ...session,
                activeOrganizationId: membership.organizationId,
              },
            };
          },
          after: async (session) => {
            analytics.capture("session.created", session.userId);
          },
        },
      },
    },
    plugins: [
      createOrganizationPlugin(db, env, sendEmail, analytics),
      affiliatePlugin(referrals, logger),
      experimentPlugin(
        createExperiments(db, { appOrigin: env.APP_ORIGIN }),
        logger,
      ),
      // TOTP with backup codes. "Trust this device" skips it for 30 days.
      twoFactor({ issuer: env.APP_NAME }),
      passkey({
        rpID: new URL(env.APP_ORIGIN).hostname,
        rpName: env.APP_NAME,
        origin: env.APP_ORIGIN,
      }),
      magicLink({
        // Without LOOPS_MAGIC_LINK_TEMPLATE_ID the sender refuses with
        // "Email delivery is not configured", and /api/auth-methods tells
        // the sign-in page not to offer it.
        sendMagicLink: async ({ email, url }, context) => {
          const found =
            await context?.context.internalAdapter.findUserByEmail(email);
          await sendEmail({
            kind: "magicLink",
            email,
            url,
            name: found?.user.name ?? "",
          });
        },
      }),
      // The method is kept in a cookie the web app reads to suggest it.
      lastLoginMethod(),
      // Several accounts signed in on one device, switched without a password.
      multiSession({ maximumSessions: 5 }),
      haveIBeenPwned({ enabled: pwnedPasswordCheck(env) }),
      openAPI({ disableDefaultReference: true }),
    ],
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      useSecureCookies: env.NODE_ENV === "production",
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
  });
}
export type Auth = ReturnType<typeof createAuth>;
