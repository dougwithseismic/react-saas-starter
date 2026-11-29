import { lookup } from "node:dns/promises";
import { isPublicRoutableHost } from "@better-auth/core/utils/host";
import { DiscoveryError, discoverOIDCConfig } from "@better-auth/sso";
import type {
  SsoProvider,
  SsoSettings,
  ssoProviderInputSchema,
} from "@repo/contracts";
import { and, type Database, eq, like, ne, or, schema } from "@repo/db";
import { isAPIError } from "better-auth/api";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";
import type { Auth } from "../auth/auth.js";
import {
  domainCovers,
  domainRecordName,
  domainsOverlap,
  domainTokenPrefix,
  emailDomain,
  idpAddressAllowed,
  isOwnerRole,
  providerIdFor,
} from "./domain.js";

type Input = z.output<typeof ssoProviderInputSchema>;
type StoredOidc = {
  clientId?: string;
  clientSecret?: string;
  discoveryEndpoint?: string;
};

const defaultDiscoveryUrl = (issuer: string) =>
  `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;

function fail(status: ContentfulStatusCode, message: string, code?: string) {
  return new HTTPException(status, { message, cause: code ? { code } : {} });
}

/** Better Auth's refusal, as this API answers errors. */
function translate(error: unknown): never {
  if (isAPIError(error)) {
    const body = (error.body ?? {}) as { message?: string; code?: string };
    throw fail(
      error.statusCode as ContentfulStatusCode,
      body.message || "Single sign-on could not be saved",
      body.code,
    );
  }
  throw error;
}

/** Refuses a discovery address whose host resolves to a private network. */
async function assertResolvesPublic(url: string, trusted: string[]) {
  const parsed = new URL(url);
  if (trusted.includes(parsed.origin)) return;
  const addresses = await lookup(parsed.hostname, { all: true }).catch(
    () => [],
  );
  if (addresses.some(({ address }) => !isPublicRoutableHost(address)))
    throw fail(
      400,
      "That address points at a private network. Use your identity provider's public issuer URL.",
      "SSO_PRIVATE_HOST",
    );
}

/**
 * An organisation's single sign-on settings (PRD 64). Owners only. Every
 * change goes through Better Auth's SSO plugin on the server, with the
 * owner's session; the browser never sees the client secret.
 */
export function createSso(db: Database, auth: Auth) {
  const { ssoProvider, member, user } = schema;

  async function assertOwner(organizationId: string, userId: string) {
    const [row] = await db
      .select({ role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
        ),
      );
    if (!row) throw fail(403, "You're not a member of this organisation");
    if (!isOwnerRole(row.role))
      throw fail(
        403,
        "Only the organisation's owners can manage single sign-on",
        "OWNER_REQUIRED",
      );
  }

  async function stored(organizationId: string) {
    const [row] = await db
      .select()
      .from(ssoProvider)
      .where(eq(ssoProvider.organizationId, organizationId));
    return row ?? null;
  }

  /**
   * Another organisation that has already proven this domain, a parent of
   * it or a subdomain of it. Sign-ins for a domain go to one organisation
   * only, so acme.com and eng.acme.com can't belong to two.
   */
  async function domainTaken(organizationId: string, domain: string) {
    const rows = await db
      .select({ domain: ssoProvider.domain })
      .from(ssoProvider)
      .where(
        and(
          eq(ssoProvider.domainVerified, true),
          ne(ssoProvider.organizationId, organizationId),
        ),
      );
    return rows.some((row) => domainsOverlap(row.domain, domain));
  }

  async function callbackUrl(providerId: string) {
    const context = await auth.$context;
    return `${context.baseURL}/sso/callback/${providerId}`;
  }

  /** The unexpired TXT record value, if there is one. Reads only. */
  async function activeRecordValue(providerId: string) {
    const context = await auth.$context;
    const active = await context.internalAdapter.findVerificationValue(
      `_${domainTokenPrefix}-${providerId}`,
    );
    return active && new Date(active.expiresAt) > new Date()
      ? active.value
      : null;
  }

  /**
   * Makes the TXT record value if none is waiting (the last one expires
   * after a week). Only the write routes call this; reading the settings
   * never does. Answers whether it made a new one.
   */
  async function ensureRecord(providerId: string, headers: Headers) {
    if (await activeRecordValue(providerId)) return false;
    await auth.api
      .requestDomainVerification({ headers, body: { providerId } })
      .catch(translate);
    return true;
  }

  async function domainRecord(providerId: string, domain: string) {
    const value = await activeRecordValue(providerId);
    return value ? { name: domainRecordName(providerId, domain), value } : null;
  }

  async function view(organizationId: string): Promise<SsoSettings> {
    const providerId = providerIdFor(organizationId);
    const row = await stored(organizationId);
    let provider: SsoProvider | null = null;
    if (row) {
      const oidc = (
        row.oidcConfig ? JSON.parse(row.oidcConfig) : {}
      ) as StoredOidc;
      provider = {
        issuer: row.issuer,
        // Only when it isn't the usual address under the issuer.
        discoveryUrl:
          oidc.discoveryEndpoint &&
          oidc.discoveryEndpoint !== defaultDiscoveryUrl(row.issuer)
            ? oidc.discoveryEndpoint
            : null,
        clientId: oidc.clientId ?? "",
        clientSecretSet: !!oidc.clientSecret,
        domain: row.domain,
        domainVerified: row.domainVerified,
        domainRecord: row.domainVerified
          ? null
          : await domainRecord(row.providerId, row.domain),
        requireSso: row.requireSso,
        createdAt: row.createdAt.toISOString(),
      };
    }
    return { callbackUrl: await callbackUrl(providerId), provider };
  }

  /** Refuses any address but a public https host on the default port. */
  async function assertIdpAddress(url: string) {
    const allowed = auth.ssoIdpOrigins;
    if (!idpAddressAllowed(url, allowed))
      throw fail(
        400,
        "Use your identity provider's public https address.",
        "SSO_PRIVATE_HOST",
      );
    await assertResolvesPublic(url, allowed);
  }

  /** The provider's endpoints, from its discovery document. */
  async function discover(input: Input) {
    const allowed = auth.ssoIdpOrigins;
    const discoveryUrl =
      input.discoveryUrl ?? defaultDiscoveryUrl(input.issuer);
    await assertIdpAddress(discoveryUrl);
    try {
      const found = await discoverOIDCConfig({
        issuer: input.issuer,
        discoveryEndpoint: discoveryUrl,
        isTrustedOrigin: (url) => idpAddressAllowed(url, allowed),
      });
      // The plugin lets any public host through, on any port; the
      // addresses it found are held to the same rule as the discovery one.
      for (const url of [
        found.authorizationEndpoint,
        found.tokenEndpoint,
        found.jwksEndpoint,
        found.userInfoEndpoint,
      ])
        if (url) await assertIdpAddress(url);
      return found;
    } catch (error) {
      if (error instanceof DiscoveryError)
        throw fail(
          400,
          error.code === "issuer_mismatch"
            ? `The provider calls itself ${String(
                (error.details as { discovered?: unknown })?.discovered ?? "",
              )}. Use that as the issuer.`
            : `Couldn't read the provider's settings from ${discoveryUrl}. Check the issuer URL.`,
          "SSO_DISCOVERY_FAILED",
        );
      throw error;
    }
  }

  /**
   * Signs out everyone in the domain who isn't an owner, so sessions made
   * with a password or an emailed link before SSO was required don't
   * outlive the switch. People who came in through SSO sign in again with
   * one click while their provider session lasts.
   */
  async function signOutDomain(organizationId: string, domain: string) {
    const owners = new Set(
      (
        await db
          .select({ userId: member.userId, role: member.role })
          .from(member)
          .where(eq(member.organizationId, organizationId))
      )
        .filter((row) => isOwnerRole(row.role))
        .map((row) => row.userId),
    );
    const people = await db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(
        or(like(user.email, `%@${domain}`), like(user.email, `%.${domain}`)),
      );
    const context = await auth.$context;
    for (const person of people) {
      const at = emailDomain(person.email);
      if (!at || !domainCovers(at, domain) || owners.has(person.id)) continue;
      await context.internalAdapter.deleteUserSessions(person.id);
    }
  }

  return {
    async settings(organizationId: string, userId: string) {
      await assertOwner(organizationId, userId);
      return view(organizationId);
    },

    /** Adds the organisation's provider, or changes it. */
    async save(
      organizationId: string,
      userId: string,
      headers: Headers,
      input: Input,
    ) {
      await assertOwner(organizationId, userId);
      if (await domainTaken(organizationId, input.domain))
        throw fail(
          409,
          `Another organisation already signs in ${input.domain} with single sign-on.`,
          "SSO_DOMAIN_TAKEN",
        );
      const existing = await stored(organizationId);
      const secret = input.clientSecret?.trim() || undefined;
      if (!existing && !secret)
        throw fail(400, "Enter the client secret", "INVALID_REQUEST");
      const found = await discover(input);
      const oidcConfig = {
        clientId: input.clientId,
        ...(secret ? { clientSecret: secret } : {}),
        discoveryEndpoint: found.discoveryEndpoint,
        authorizationEndpoint: found.authorizationEndpoint,
        tokenEndpoint: found.tokenEndpoint,
        jwksEndpoint: found.jwksEndpoint,
        ...(found.userInfoEndpoint
          ? { userInfoEndpoint: found.userInfoEndpoint }
          : {}),
        tokenEndpointAuthentication:
          found.tokenEndpointAuthentication === "client_secret_post"
            ? ("client_secret_post" as const)
            : ("client_secret_basic" as const),
        pkce: true,
        // No offline_access: sign-in needs no refresh token, and Google
        // refuses the scope.
        scopes: ["openid", "email", "profile"],
      };
      const providerId = existing?.providerId ?? providerIdFor(organizationId);
      if (!existing)
        await auth.api
          .registerSSOProvider({
            headers,
            body: {
              providerId,
              organizationId,
              issuer: input.issuer,
              domain: input.domain,
              oidcConfig: { ...oidcConfig, skipDiscovery: true },
            },
          })
          .catch(translate);
      else
        await auth.api
          .updateSSOProvider({
            headers,
            body: {
              providerId,
              issuer: input.issuer,
              domain: input.domain,
              oidcConfig,
            },
          })
          .catch(translate);
      // A changed domain has to be proven again, and isn't required until it is.
      if (existing && existing.domain !== input.domain)
        await db
          .update(ssoProvider)
          .set({ requireSso: false })
          .where(eq(ssoProvider.id, existing.id));
      const saved = await stored(organizationId);
      if (saved && !saved.domainVerified)
        await ensureRecord(providerId, headers);
      return view(organizationId);
    },

    async remove(organizationId: string, userId: string, headers: Headers) {
      await assertOwner(organizationId, userId);
      const existing = await stored(organizationId);
      if (!existing) throw fail(404, "Single sign-on isn't set up");
      await auth.api
        .deleteSSOProvider({
          headers,
          body: { providerId: existing.providerId },
        })
        .catch(translate);
      return view(organizationId);
    },

    /** Looks for the TXT record; the plugin does the DNS lookup. */
    async verifyDomain(
      organizationId: string,
      userId: string,
      headers: Headers,
    ) {
      await assertOwner(organizationId, userId);
      const existing = await stored(organizationId);
      if (!existing) throw fail(404, "Single sign-on isn't set up");
      if (existing.domainVerified) return view(organizationId);
      if (await domainTaken(organizationId, existing.domain))
        throw fail(
          409,
          `Another organisation already signs in ${existing.domain} with single sign-on.`,
          "SSO_DOMAIN_TAKEN",
        );
      // The last record expired: there's nothing to find until the new one
      // is added.
      if (await ensureRecord(existing.providerId, headers))
        throw fail(
          409,
          `The last TXT record expired, so there's a new one. Add it to ${existing.domain}, then check again.`,
          "SSO_DOMAIN_RECORD_RENEWED",
        );
      try {
        await auth.api.verifyDomain({
          headers,
          body: { providerId: existing.providerId },
        });
      } catch (error) {
        if (
          isAPIError(error) &&
          (error.body as { code?: string } | undefined)?.code ===
            "DOMAIN_VERIFICATION_FAILED"
        )
          throw fail(
            409,
            `We couldn't find the TXT record on ${existing.domain} yet. DNS changes can take a few minutes; try again shortly.`,
            "SSO_DOMAIN_NOT_FOUND",
          );
        translate(error);
      }
      return view(organizationId);
    },

    /**
     * "Require SSO": only once the domain is proven. Turning it on signs
     * out the domain's non-owners.
     */
    async setRequired(
      organizationId: string,
      userId: string,
      required: boolean,
    ) {
      await assertOwner(organizationId, userId);
      const existing = await stored(organizationId);
      if (!existing) throw fail(404, "Single sign-on isn't set up");
      if (required && !existing.domainVerified)
        throw fail(
          409,
          "Verify the domain before requiring single sign-on.",
          "SSO_DOMAIN_UNVERIFIED",
        );
      await db
        .update(ssoProvider)
        .set({ requireSso: required })
        .where(eq(ssoProvider.id, existing.id));
      if (required && !existing.requireSso)
        await signOutDomain(organizationId, existing.domain);
      return view(organizationId);
    },
  };
}
export type Sso = ReturnType<typeof createSso>;
