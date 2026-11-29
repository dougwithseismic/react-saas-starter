import { sso } from "@better-auth/sso";
import {
  ssoEmailOutsideDomainCode,
  ssoNotSetUpCode,
  ssoRequiredCode,
  ssoRequiredMessage,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { revokeUnprovenAccountAccess } from "better-auth/db";
import {
  domainCovers,
  domainTokenPrefix,
  emailDomain,
  isOwnerRole,
} from "./domain.js";

/**
 * Better Auth's SSO plugin (PRD 64): OpenID Connect sign-in through an
 * organisation's own identity provider. Domains are proven with a DNS TXT
 * record before anyone is sent to the provider, and a first sign-in makes the
 * person a member of the provider's organisation.
 */
export function ssoPlugin() {
  return sso({
    domainVerification: { enabled: true, tokenPrefix: domainTokenPrefix },
    organizationProvisioning: { defaultRole: "member" },
  });
}

// The plugin's own management endpoints let any organisation admin (not
// just owners) register a provider and answer with its secret. Browsers use
// /api/organizations/{id}/sso instead, which calls them on the server.
const managementPaths = new Set([
  "/sso/register",
  "/sso/update-provider",
  "/sso/delete-provider",
  "/sso/request-domain-verification",
  "/sso/verify-domain",
  "/sso/providers",
  "/sso/get-provider",
]);
// Plugin routes OpenID Connect sign-in doesn't use: SAML (off; see the PRD)
// and the shared callback, which only exists with the plugin's
// `redirectURI` option. Sign-in needs just /sign-in/sso and
// /sso/callback/:providerId.
const unusedPaths = new Set([
  "/sso/callback",
  "/sso/saml2/sp/metadata",
  "/sso/saml2/sp/acs/:providerId",
  "/sso/saml2/sp/slo/:providerId",
  "/sso/saml2/logout/:providerId",
]);
// Sign-in methods the "Require SSO" switch refuses up front, with a message
// pointing at SSO. The session hook below is the backstop for every other
// way in.
const refusedWhenRequired = new Set([
  "/sign-in/email",
  "/sign-in/magic-link",
  "/sign-up/email",
]);

const isSsoCallback = (path: string | undefined) =>
  path?.startsWith("/sso/callback/") ?? false;
const callbackProviderId = (context: { params?: unknown } | null) =>
  (context?.params as { providerId?: unknown } | undefined)?.providerId;

type VerifiedProvider = {
  providerId: string;
  organizationId: string | null;
  domain: string;
  requireSso: boolean;
};

/**
 * The verified providers covering an email's domain, the most specific
 * domain first. Organisations can't verify overlapping domains, so there is
 * at most one unless old rows predate that rule.
 */
async function verifiedProviders(
  db: Database,
  domain: string,
): Promise<VerifiedProvider[]> {
  const rows = await db
    .select({
      providerId: schema.ssoProvider.providerId,
      organizationId: schema.ssoProvider.organizationId,
      domain: schema.ssoProvider.domain,
      requireSso: schema.ssoProvider.requireSso,
    })
    .from(schema.ssoProvider)
    .where(eq(schema.ssoProvider.domainVerified, true));
  return rows
    .filter((row) => domainCovers(domain, row.domain))
    .sort(
      (a, b) =>
        b.domain.length - a.domain.length ||
        a.providerId.localeCompare(b.providerId),
    );
}

/** Verified providers with "Require SSO" on that cover this email. */
async function requiringProviders(db: Database, email: unknown) {
  const domain = emailDomain(email);
  if (!domain) return [];
  return (await verifiedProviders(db, domain)).filter(
    (provider) => provider.requireSso && provider.organizationId,
  );
}

/**
 * Whether this provider may vouch for this email: its domain is verified
 * and the email is in it (or a subdomain). Anything else an identity
 * provider asserts is refused, so one organisation's provider can't sign in,
 * create or claim an account at another organisation's domain.
 */
async function providerVouchesFor(
  db: Database,
  providerId: unknown,
  email: unknown,
) {
  const domain = emailDomain(email);
  if (typeof providerId !== "string" || !domain) return false;
  const [provider] = await db
    .select({
      domain: schema.ssoProvider.domain,
      domainVerified: schema.ssoProvider.domainVerified,
    })
    .from(schema.ssoProvider)
    .where(eq(schema.ssoProvider.providerId, providerId));
  return !!provider?.domainVerified && domainCovers(domain, provider.domain);
}

async function ownsOrganization(
  db: Database,
  where: { email: string } | { userId: string },
  organizationId: string,
) {
  const rows = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    .where(
      and(
        "email" in where
          ? eq(schema.user.email, where.email.trim().toLowerCase())
          : eq(schema.user.id, where.userId),
        eq(schema.member.organizationId, organizationId),
      ),
    );
  return rows.some((row) => isOwnerRole(row.role));
}

async function providerOrganization(db: Database, providerId: string) {
  const [row] = await db
    .select({ organizationId: schema.ssoProvider.organizationId })
    .from(schema.ssoProvider)
    .where(eq(schema.ssoProvider.providerId, providerId));
  return row?.organizationId ?? null;
}

type ValidateUserInfo = NonNullable<
  NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]
>;

/**
 * Better Auth's `user.validateUserInfo` gate, run before any user is
 * created, linked or signed in from provider details:
 *
 * - An SSO identity is accepted only when its email is in the provider's
 *   verified domain (new users, linking to an existing account, and
 *   returning sign-ins alike).
 * - Nobody new joins a "Require SSO" domain except through its provider
 *   (an admin creating a user is let through).
 * - A Google or GitHub sign-in never links into an account whose email
 *   isn't verified (someone may have registered the address without owning
 *   it). Better Auth's own `requireLocalEmailVerified` is off so SSO can
 *   take such accounts over (see the account hook below); this keeps the
 *   old refusal for everything else. Linking from settings while signed in
 *   is unchanged.
 */
export function ssoUserValidation(db: Database): ValidateUserInfo {
  return async ({ user, source }) => {
    if (source.method === "sso-oidc" || source.method === "sso-saml") {
      if (!(await providerVouchesFor(db, source.sso?.providerId, user.email)))
        return {
          error: ssoEmailOutsideDomainCode,
          errorDescription:
            "Your identity provider signed you in with an email outside your organisation's verified domain.",
        };
      return;
    }
    if (
      source.action === "create-user" &&
      source.method !== "admin" &&
      (await requiringProviders(db, user.email)).length > 0
    )
      return { error: ssoRequiredCode, errorDescription: ssoRequiredMessage };
    if (source.method === "oauth" && source.action === "link-account") {
      if ((await getOAuthState())?.link) return;
      const [local] =
        typeof user.id === "string"
          ? await db
              .select({ emailVerified: schema.user.emailVerified })
              .from(schema.user)
              .where(eq(schema.user.id, user.id))
          : [];
      if (!local?.emailVerified)
        return {
          error: "account_not_linked",
          errorDescription:
            "An account with this email exists but isn't verified. Sign in with its password or an email link first.",
        };
    }
  };
}

/**
 * The rules around the SSO plugin:
 *
 * - management only from the server, and unused plugin routes off;
 * - a sign-in by email goes to the verified provider for its domain;
 * - an SSO sign-in marks the email verified, and taking over an account
 *   whose email was never verified strips its password and sessions;
 * - "Require SSO" refuses every new session for the domain except through
 *   its provider (owners excepted), with friendlier errors up front for
 *   password and emailed-link sign-in;
 * - a sign-in through an organisation's provider lands in that organisation.
 */
export function ssoPolicyPlugin(db: Database, privateIdpOrigins: string[]) {
  return {
    id: "sso-policy",
    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              create: {
                // The identity provider has proven the address, and
                // validateUserInfo has already checked it's in the
                // provider's verified domain.
                before: async (user, context) => {
                  if (
                    !isSsoCallback(context?.path) ||
                    user.emailVerified ||
                    !(await providerVouchesFor(
                      db,
                      callbackProviderId(context),
                      user.email,
                    ))
                  )
                    return;
                  return { data: { ...user, emailVerified: true } };
                },
              },
            },
            account: {
              create: {
                // Linking an SSO identity to an existing account. If that
                // account's email was never verified, whoever made it never
                // proved they own the address, so its password, other
                // links and sessions go (Better Auth's own clean-up for
                // emailed sign-in links) before the provider's identity is
                // attached. An owner of the provider's organisation keeps
                // their password: it's their fallback, and they already
                // proved the domain.
                before: async (account, context) => {
                  const providerId = callbackProviderId(context);
                  if (
                    !context ||
                    !isSsoCallback(context.path) ||
                    account.providerId !== providerId
                  )
                    return;
                  const [user] = await db
                    .select({
                      email: schema.user.email,
                      emailVerified: schema.user.emailVerified,
                    })
                    .from(schema.user)
                    .where(eq(schema.user.id, account.userId));
                  if (
                    !user ||
                    user.emailVerified ||
                    !(await providerVouchesFor(db, providerId, user.email))
                  )
                    return;
                  const organizationId = await providerOrganization(
                    db,
                    providerId,
                  );
                  if (
                    organizationId &&
                    (await ownsOrganization(
                      db,
                      { userId: account.userId },
                      organizationId,
                    ))
                  )
                    await db
                      .update(schema.user)
                      .set({ emailVerified: true })
                      .where(eq(schema.user.id, account.userId));
                  else
                    await revokeUnprovenAccountAccess(context, account.userId);
                },
              },
            },
            session: {
              create: {
                // "Require SSO" for every way a session is made: password,
                // emailed links (including ones sent before it was turned
                // on), verify-email's automatic sign-in, two-factor,
                // passkeys and Google or GitHub. Let through: the
                // provider's own callback, the organisation's owners, an
                // admin's impersonation, and a signed-in user's session
                // being replaced (changing a password, turning on
                // two-factor).
                before: async (session, context) => {
                  if (session.impersonatedBy) return;
                  const [user] = await db
                    .select({ email: schema.user.email })
                    .from(schema.user)
                    .where(eq(schema.user.id, session.userId));
                  const required = await requiringProviders(db, user?.email);
                  if (required.length === 0) return;
                  const current = (
                    context?.context as
                      | { session?: { user?: { id?: string } } | null }
                      | undefined
                  )?.session;
                  if (current?.user?.id === session.userId) return;
                  for (const provider of required) {
                    if (
                      isSsoCallback(context?.path) &&
                      callbackProviderId(context) === provider.providerId
                    )
                      continue;
                    if (
                      provider.organizationId &&
                      (await ownsOrganization(
                        db,
                        { userId: session.userId },
                        provider.organizationId,
                      ))
                    )
                      continue;
                    throw new APIError("FORBIDDEN", {
                      code: ssoRequiredCode,
                      message: ssoRequiredMessage,
                    });
                  }
                },
              },
            },
          },
        },
      };
    },
    hooks: {
      before: [
        {
          matcher: (context) =>
            !!context.request && managementPaths.has(context.path ?? ""),
          handler: createAuthMiddleware(async () => {
            throw new APIError("FORBIDDEN", {
              code: "SSO_MANAGED_IN_SETTINGS",
              message: "Manage single sign-on in the organisation's settings.",
            });
          }),
        },
        {
          matcher: (context) =>
            unusedPaths.has(context.path ?? "") ||
            (context.path?.startsWith("/sso/saml2/") ?? false),
          handler: createAuthMiddleware(async () => {
            throw new APIError("NOT_FOUND", {
              code: "SSO_ROUTE_OFF",
              message: "This single sign-on route isn't available.",
            });
          }),
        },
        {
          matcher: (context) => context.path === "/sign-in/sso",
          handler: createAuthMiddleware(async (context) => {
            const body = (context.body ?? {}) as Record<string, unknown>;
            // Routed by the email's domain only. A provider id or
            // organisation slug from the browser is ignored, so nobody
            // picks which provider vouches for them.
            const domain =
              typeof body.domain === "string"
                ? body.domain.trim().toLowerCase()
                : emailDomain(body.email);
            if (!domain)
              throw new APIError("BAD_REQUEST", {
                code: "INVALID_REQUEST",
                message: "Enter your work email.",
              });
            // The private identity providers are trusted on this request
            // (the plugin checks their addresses), but never as a place to
            // send the browser afterwards.
            for (const key of [
              "callbackURL",
              "errorCallbackURL",
              "newUserCallbackURL",
            ]) {
              const value = body[key];
              if (typeof value !== "string") continue;
              let origin: string | null = null;
              try {
                origin = new URL(value).origin;
              } catch {}
              if (origin && privateIdpOrigins.includes(origin))
                throw new APIError("FORBIDDEN", {
                  code: "INVALID_CALLBACK_URL",
                  message: "Invalid callback URL",
                });
            }
            // Unverified providers claiming the same domain (anyone can
            // claim one) never get the sign-in.
            const [provider] = await verifiedProviders(db, domain);
            if (!provider)
              throw new APIError("NOT_FOUND", {
                code: ssoNotSetUpCode,
                message: `Single sign-on isn't set up for ${domain}. Sign in another way, or ask your organisation's owner.`,
              });
            const { organizationSlug: _slug, ...rest } = body;
            return {
              context: { body: { ...rest, providerId: provider.providerId } },
            };
          }),
        },
        {
          matcher: (context) => refusedWhenRequired.has(context.path ?? ""),
          handler: createAuthMiddleware(async (context) => {
            const email = (context.body as { email?: unknown } | undefined)
              ?.email;
            if (typeof email !== "string") return;
            for (const provider of await requiringProviders(db, email)) {
              // Owners keep their password, so a broken identity provider
              // can't lock the organisation out.
              if (
                context.path !== "/sign-up/email" &&
                provider.organizationId &&
                (await ownsOrganization(db, { email }, provider.organizationId))
              )
                continue;
              throw new APIError("FORBIDDEN", {
                code: ssoRequiredCode,
                message: ssoRequiredMessage,
              });
            }
          }),
        },
      ],
      after: [
        {
          // The plugin adds a first-time member after the session exists,
          // so the session hook can't have chosen the organisation yet.
          matcher: (context) => isSsoCallback(context.path),
          handler: createAuthMiddleware(async (context) => {
            const created = context.context.newSession;
            const providerId = callbackProviderId(context);
            if (!created || typeof providerId !== "string") return;
            const organizationId = await providerOrganization(db, providerId);
            if (
              !organizationId ||
              created.session.activeOrganizationId === organizationId
            )
              return;
            const [membership] = await db
              .select({ id: schema.member.id })
              .from(schema.member)
              .where(
                and(
                  eq(schema.member.organizationId, organizationId),
                  eq(schema.member.userId, created.user.id),
                ),
              );
            if (!membership) return;
            await db
              .update(schema.session)
              .set({ activeOrganizationId: organizationId })
              .where(eq(schema.session.id, created.session.id));
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
