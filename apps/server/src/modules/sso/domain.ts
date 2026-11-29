import { isPublicRoutableHost } from "@better-auth/core/utils/host";

// Pure rules for single sign-on (PRD 64), shared by the settings routes and
// the sign-in hooks.

/** Prefix of the DNS TXT record name that proves a domain. */
export const domainTokenPrefix = "sso-verification";

/** Each organisation's provider id, so its callback URL is known up front. */
export const providerIdFor = (organizationId: string) =>
  `org-${organizationId}`;

/** The DNS TXT record name Better Auth's SSO plugin looks up. */
export const domainRecordName = (providerId: string, domain: string) =>
  `_${domainTokenPrefix}-${providerId}.${domain}`;

/** The domain of an email address, lower-cased, or null. */
export function emailDomain(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return parts[1];
}

/**
 * Whether a provider's domain covers an email domain: the domain itself or
 * a subdomain of it. Subdomains are covered on purpose: the DNS TXT record
 * proves control of the domain's DNS, and whoever controls acme.com's DNS
 * controls eng.acme.com's mail too. Routing, the identity check on the
 * callback and "Require SSO" all use this one rule, and no two
 * organisations can verify overlapping domains (`domainsOverlap`).
 */
export function domainCovers(email: string, providerDomain: string) {
  const domain = providerDomain.trim().toLowerCase();
  if (!domain) return false;
  return email === domain || email.endsWith(`.${domain}`);
}

/** Two domains where one is, or sits under, the other. */
export const domainsOverlap = (a: string, b: string) =>
  domainCovers(a.trim().toLowerCase(), b) ||
  domainCovers(b.trim().toLowerCase(), a);

/** Owner of the organisation (Better Auth stores roles comma-separated). */
export const isOwnerRole = (role: string | null | undefined) =>
  (role ?? "").split(",").some((value) => value.trim() === "owner");

/**
 * Which identity provider addresses the server may fetch while discovering
 * one: a public host over https on the default port, or an origin the
 * deployment lists for a private identity provider (`ssoIdpOrigins`, also
 * the tests' local one). The SSO plugin checks every address again before
 * it fetches it.
 */
export function idpAddressAllowed(url: string, privateIdpOrigins: string[]) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (privateIdpOrigins.includes(parsed.origin)) return true;
  return (
    parsed.protocol === "https:" &&
    // URL drops the default port, so "" is 443.
    parsed.port === "" &&
    !parsed.username &&
    !parsed.password &&
    isPublicRoutableHost(parsed.hostname)
  );
}

/**
 * Whether Better Auth should trust the private identity provider origins for
 * this request. The SSO plugin checks the provider's token, keys and
 * userinfo addresses against `trustedOrigins` when it starts a sign-in and
 * on the callback (and the server's own registration calls, which carry no
 * request), and only lets a private or http address through if it's
 * trusted. Every other request leaves them out, so they never widen the
 * CSRF origin check or the allowed callback URLs.
 */
export function trustsPrivateIdps(request: Request | undefined) {
  if (!request) return true;
  let path: string;
  try {
    path = new URL(request.url).pathname;
  } catch {
    return false;
  }
  return path.endsWith("/sign-in/sso") || /\/sso\/callback\/[^/]+$/.test(path);
}
