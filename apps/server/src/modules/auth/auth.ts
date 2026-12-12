import { randomBytes, timingSafeEqual } from "node:crypto";
import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import {
  impersonationMinutes,
  isReadOnly,
  resetLinkMinutes,
  signInLinkMinutes,
} from "@repo/contracts";
import { and, asc, type Database, eq, isNotNull, or, schema } from "@repo/db";
import { betterAuth } from "better-auth";
import {
  admin,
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
import { createAttribution } from "../analytics/attribution.js";
import { attributionPlugin } from "../analytics/plugin.js";
import { forgetFlowAccount } from "../automations/forget.js";
import type { Claims } from "../billing/claims.js";
import type { Seats } from "../billing/seats.js";
import { pointsOnAccountDeletion } from "../community/points.js";
import { experimentPlugin } from "../experiments/plugin.js";
import { createExperiments } from "../experiments/service.js";
import type { AppEvents } from "../hooks/service.js";
import { forgetMcpCaller } from "../mcp-analytics/forget.js";
import { storageFromEnv } from "../media/storage.js";
import type { OrgWebhooks } from "../org-api/webhooks.js";
import { createOrganizationPlugin } from "../organizations/plugin.js";
import {
  forgetPaywallAccount,
  unlinkPaywallAccount,
} from "../paywalls/readers.js";
import { trustsPrivateIdps } from "../sso/domain.js";
import {
  ssoPlugin,
  ssoPolicyPlugin,
  ssoUserValidation,
} from "../sso/plugin.js";
import { eraseSupportPerson } from "../support/erase.js";
import { adminAccessControl, adminRoles } from "./admin-access.js";
import { createEmailSender, emailConfigured, type SendEmail } from "./email.js";
import { pwnedPasswordCheck, socialProviderCredentials } from "./methods.js";
// What every personal access token starts with, so a leaked one is easy to
// recognise (and for secret scanners to match).
export const personalTokenPrefix = "sst_";

// A token stands in for its user only when the MCP endpoint asks: it sends
// the token with this process's secret, which never leaves the process. A
// token sent anywhere else is ignored, so it can't open the app or its API.
const tokenHeader = "x-internal-personal-token";
const tokenSecretHeader = "x-internal-personal-token-secret";
const tokenSecret = randomBytes(32).toString("hex");

/** Headers that let Better Auth treat `token` as its user's session. */
export function personalTokenHeaders(token: string, from: Headers) {
  const headers = new Headers();
  for (const name of ["user-agent", CLIENT_IP_HEADER]) {
    const value = from.get(name);
    if (value) headers.set(name, value);
  }
  headers.set(tokenHeader, token);
  headers.set(tokenSecretHeader, tokenSecret);
  return headers;
}

function internalToken(headers: Headers | undefined) {
  const secret = headers?.get(tokenSecretHeader);
  if (!secret || secret.length !== tokenSecret.length) return null;
  if (!timingSafeEqual(Buffer.from(secret), Buffer.from(tokenSecret)))
    return null;
  return headers?.get(tokenHeader) ?? null;
}

export function createAuth(
  db: Database,
  env: Environment,
  analytics: AnalyticsSink = noopAnalytics,
  logger: Pick<Logger, "warn"> = { warn() {} },
  // Identity providers on a private network or plain http (the integration
  // tests' local one). Single sign-on refuses to fetch anything else that
  // isn't a public https host.
  ssoIdpOrigins: string[] = [],
  // Billing's seats (PRD 63), so member changes reach Stripe through
  // billing's gateway. Without them changes are recorded and nothing is sent.
  // appEvents: the buyer's guards and hooks, and the outbox outbound
  // webhooks read (PRD 105). sendEmail: account mail's sender (tests pass
  // one over the fake transport).
  // claims: subscriptions moved from a newsletter platform (PRD 100, part
  // C3), linked when their person's address is verified or they make a
  // workspace.
  options: {
    seats?: Seats;
    appEvents?: AppEvents;
    sendEmail?: SendEmail;
    claims?: Pick<Claims, "attachFor">;
    orgWebhooks?: Pick<OrgWebhooks, "dispatch">;
  } = {},
) {
  const sendEmail = options.sendEmail ?? createEmailSender(env);
  const now = () => new Date();
  // The community's stored points (PRD 102, part C): an account's reactions
  // go with it, so whoever it reacted to is counted again.
  const communityPoints = pointsOnAccountDeletion(db);
  const referrals = createReferrals(db, {
    analytics,
    logger,
    now,
    // New referrals are checked for self-referral signs (PRD 27).
    checkReferral: createFlags(db, now).checkReferral,
  });
  // Google and GitHub, each only when both its id and secret are set.
  const socialProviders = socialProviderCredentials(env);
  /** Whether this is the shared demo login: DEMO_EMAIL's, while a viewer. */
  const isDemoLogin = async (userId: string) => {
    const [person] = await db
      .select({ email: schema.user.email, role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);
    return (
      !!person &&
      person.email.toLowerCase() === env.DEMO_EMAIL?.toLowerCase() &&
      isReadOnly(person.role)
    );
  };
  /**
   * What the shared demo login's sessions from before PRD 106 still hold
   * (each one's IP address and device) and the browsers its free reads
   * were counted on, cleared. Idempotent, and cheap once done.
   */
  const forgetDemoTraces = async (userId: string) => {
    await db
      .update(schema.session)
      .set({ ipAddress: null, userAgent: null })
      .where(
        and(
          eq(schema.session.userId, userId),
          or(
            isNotNull(schema.session.ipAddress),
            isNotNull(schema.session.userAgent),
          ),
        ),
      );
    await unlinkPaywallAccount(db, userId);
  };
  const auth = betterAuth({
    appName: env.APP_NAME,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    // The SSO plugin only fetches a private identity provider's addresses
    // if Better Auth trusts its origin, so those origins are trusted on the
    // requests that start and finish an SSO sign-in (and on the server's
    // own calls), and nowhere else: they never pass the CSRF origin check
    // or become a callback URL (`trustsPrivateIdps` in sso/domain.ts).
    trustedOrigins: (request) => [
      env.APP_ORIGIN,
      ...(trustsPrivateIdps(request) ? ssoIdpOrigins : []),
    ],
    socialProviders,
    account: {
      // A configured provider's verified email signs in to the account with
      // that email. Better Auth still refuses to unlink the last way in.
      accountLinking: {
        enabled: true,
        trustedProviders: Object.keys(socialProviders),
        // Off so a single sign-on can take over an account whose email was
        // never verified, stripping its password (sso/plugin.ts).
        // `ssoUserValidation` keeps refusing that for Google and GitHub.
        requireLocalEmailVerified: false,
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: resetLinkMinutes * 60,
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
      sendOnSignUp: emailConfigured(env),
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) =>
        sendEmail({
          kind: "verifyEmail",
          email: user.email,
          url,
          name: user.name,
        }),
      afterEmailVerification: async (user) => {
        void options.appEvents?.emailVerified(user);
        // A subscription moved here may be waiting for this address (PRD
        // 100, part C3): a sign-up's or a changed address's.
        void options.claims?.attachFor(user);
      },
    },
    user: {
      // Checks every user made, linked or signed in from provider details;
      // the single sign-on rules are in sso/plugin.ts.
      validateUserInfo: ssoUserValidation(db),
      // `role`, `banned`, `banReason` and `banExpires` come from the admin
      // plugin below, all with input: false, so no sign-up or profile update
      // can set them.
      additionalFields: {
        // Set by the web app when the user finishes onboarding.
        onboardedAt: {
          type: "date",
          required: false,
          input: true,
        },
        // Whether a content editor may publish (PRD 83, part B). Only an
        // admin sets it, at Admin → Users; it rides on the session so the
        // publish route reads it without another query.
        canPublish: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
      changeEmail: { enabled: true },
      deleteUser: {
        enabled: true,
        beforeDelete: guardAccountDeletion(db),
      },
    },
    session: {
      additionalFields: {
        // Set when a passkey opens the session. Admin changes need it to be
        // recent (`requirePasskeyStepUp` in middleware/admin-security.ts).
        passkeyVerifiedAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // The buyer's beforeSignUp guard (PRD 105), inside Better Auth's
          // own sign-up: a no refuses with its message and saves nothing.
          // An admin adding someone isn't a sign-up.
          before: async (user, context) => {
            if (context?.path === "/admin/create-user") return;
            await options.appEvents?.beforeSignUp(
              user,
              context?.request?.headers ?? context?.headers,
            );
          },
          after: async (user) => {
            analytics.identify(user.id);
            analytics.capture("account.created", user.id);
            void options.appEvents?.userSignedUp(user);
            // Verified from the start (a Google or GitHub sign-up).
            void options.claims?.attachFor(user);
          },
        },
        update: {
          after: async (user) => {
            analytics.capture("account.updated", user.id);
          },
        },
        delete: {
          // What it read on members-only pages (PRD 94, part B) goes first,
          // inside the deletion: a failure stops it, so the account is
          // still there to delete again, and nothing it read stays behind.
          // So does its name on its agents' calls (PRD 113), what
          // automations held about it (PRD 123), which stop emailing it,
          // and what support held (PRD 143). Both the person's own
          // deletion and an admin's removal come through here.
          before: async (user) => {
            await forgetPaywallAccount(db, user.id);
            await communityPoints.before(user.id);
            await forgetMcpCaller(db, user.id);
            await forgetFlowAccount(db, user.id);
            // Support keeps its figures and forgets them (PRD 143).
            const media = storageFromEnv(env);
            await eraseSupportPerson(db, user.id, {
              storage: media.status.ready ? media.storage : undefined,
              logger,
            });
          },
          after: async (user) => {
            analytics.capture("account.deleted", user.id);
            await communityPoints.after(user.id);
          },
        },
      },
      session: {
        delete: {
          after: async (session) => {
            if (session.impersonatedBy) return;
            analytics.capture("session.deleted", session.userId);
          },
        },
        create: {
          // A new session opens on the user's earliest organisation, so the
          // app lands somewhere useful without a set-active round trip. A
          // passkey sign-in marks the session, which is how an admin
          // confirms it's them before an admin change.
          before: async (session, context) => {
            const data: Partial<typeof session> & {
              passkeyVerifiedAt?: Date;
            } = {};
            if (context?.path === "/passkey/verify-authentication")
              data.passkeyVerifiedAt = new Date();
            // The shared demo login (DEMO_EMAIL), which feature pages'
            // Try it signs any visitor into (PRD 106), keeps no one's IP
            // or device: everyone signed in to it sees its sessions, and
            // nothing needs them. Each sign-in also clears them from its
            // sessions from before that, and unlinks the browsers its free
            // reads were counted on then: a viewer reads as a signed-out
            // visitor now (paywalls/readers.ts).
            if (env.DEMO_EMAIL && (await isDemoLogin(session.userId))) {
              data.ipAddress = null;
              data.userAgent = null;
              await forgetDemoTraces(session.userId);
            }
            if (!session.activeOrganizationId) {
              const [membership] = await db
                .select({ organizationId: schema.member.organizationId })
                .from(schema.member)
                .where(eq(schema.member.userId, session.userId))
                .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
                .limit(1);
              if (membership)
                data.activeOrganizationId = membership.organizationId;
            }
            if (Object.keys(data).length === 0) return;
            return { data: { ...session, ...data } };
          },
          after: async (session) => {
            // An admin acting as someone isn't that person signing in.
            if (session.impersonatedBy) return;
            analytics.capture("session.created", session.userId);
          },
        },
      },
    },
    plugins: [
      createOrganizationPlugin(
        db,
        env,
        sendEmail,
        analytics,
        options.seats,
        options.appEvents,
        options.claims,
        options.orgWebhooks,
      ),
      affiliatePlugin(referrals, logger),
      experimentPlugin(
        createExperiments(db, { appOrigin: env.APP_ORIGIN }),
        logger,
      ),
      attributionPlugin(createAttribution(db, { logger })),
      // Single sign-on per organisation (PRD 64), and the rules around it.
      ssoPlugin(),
      ssoPolicyPlugin(db, ssoIdpOrigins),
      // Personal access tokens for agents (PRD 46). They only work on the
      // MCP endpoint, which passes them in with personalTokenHeaders; they
      // never stand in for a session anywhere else. MCP has its own limits.
      apiKey({
        defaultPrefix: personalTokenPrefix,
        requireName: true,
        maximumNameLength: 60,
        keyExpiration: {
          defaultExpiresIn: null,
          minExpiresIn: 1,
          maxExpiresIn: 365,
        },
        rateLimit: { enabled: false },
        enableSessionForAPIKeys: true,
        customAPIKeyGetter: (ctx) => internalToken(ctx.headers),
      }),
      // TOTP with backup codes. "Trust this device" skips it for 30 days.
      twoFactor({ issuer: env.APP_NAME }),
      passkey({
        rpID: new URL(env.APP_ORIGIN).hostname,
        rpName: env.APP_NAME,
        origin: env.APP_ORIGIN,
      }),
      magicLink({
        expiresIn: signInLinkMinutes * 60,
        // Without email set up the sender refuses with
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
      // Roles, bans, session revocation and impersonation. What each role
      // may do is in admin-access.ts; role changes go through
      // PATCH /api/admin/users/{userId}.
      admin({
        ac: adminAccessControl,
        roles: adminRoles,
        adminRoles: ["admin"],
        defaultRole: "user",
        impersonationSessionDuration: impersonationMinutes * 60,
        bannedUserMessage:
          "This account is suspended. Contact support if you think this is a mistake.",
      }),
      openAPI({ disableDefaultReference: true }),
    ],
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      useSecureCookies: env.NODE_ENV === "production",
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
  });
  // The SSO settings check discovery addresses against the same list.
  return Object.assign(auth, { ssoIdpOrigins: [...ssoIdpOrigins] });
}
export type Auth = ReturnType<typeof createAuth>;
