import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { type Database, schema } from "@repo/db";
import { betterAuth } from "better-auth";
import { openAPI } from "better-auth/plugins";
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
import { createEmailSender } from "./email.js";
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
  return betterAuth({
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: [env.APP_ORIGIN],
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
