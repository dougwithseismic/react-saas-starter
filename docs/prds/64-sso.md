# PRD 64: Single sign-on for teams

## Goal

B2B buyers check for SSO. Let an organisation sign in through its identity provider (OIDC
first, SAML if Better Auth's plugin supports it cleanly), without reimplementing auth.

## Locked decisions

- Better Auth owns it (its SSO plugin); no hand-rolled token or cookie handling.
- An owner adds a provider per organisation (issuer, client id, secret stored server-side) and
  a verified email domain. Sign-in by email routes users of that domain to their provider.
- SSO can be marked required for the organisation; owners keep a password fallback.
- Every admin write is audited; secrets are never returned to the browser.

## Acceptance criteria

- WHEN a user with the organisation's domain signs in THEN they SHALL be sent to its provider
  and land signed in to that organisation.
- WHEN SSO is required THEN a password sign-in for that domain SHALL be refused, except for
  owners.

## Implementation Notes

- **Plugin.** `@better-auth/sso` 1.7.28, the same version as `better-auth`. It supports OIDC
  and SAML 2.0, DNS TXT domain verification and organisation provisioning. Only OIDC is on:
  SAML needs certificates, IdP metadata and its own settings form, and every provider named
  in the brief speaks OIDC. Configured in `apps/server/src/modules/sso/plugin.ts`
  (`domainVerification.enabled`, `organizationProvisioning.defaultRole: "member"`).
- **One provider per organisation**, id `org-<organizationId>`, so the callback URL
  (`${BETTER_AUTH_URL}/api/auth/sso/callback/org-<id>`) is shown before anything is saved.
  Table `sso_provider` (the plugin's columns plus `require_sso`, a unique index on
  `organization_id`), migration `0035_sso`.
- **Owners only, secrets server-side.** The plugin's management endpoints allow organisation
  admins and return `oidcConfig` with the secret, so `ssoPolicyPlugin` refuses them over HTTP
  (`SSO_MANAGED_IN_SETTINGS`) and `/api/organizations/{id}/sso` (`modules/sso/service.ts`)
  checks for an owner and calls them on the server. The view returns the client ID and
  `clientSecretSet`; the secret never leaves.
- **Discovery.** The plugin only fetches trusted origins at registration, so the service
  discovers the endpoints itself with the plugin's `discoverOIDCConfig` (public https hosts,
  a DNS check against private addresses, port 443 only, no credentials in the URL) for the
  discovery URL and every endpoint it returns, then registers with `skipDiscovery`. Private or
  http IdPs go in `createAuth`'s `ssoIdpOrigins` (was `extraTrustedOrigins`); they join Better
  Auth's `trustedOrigins` only on `/sign-in/sso`, the provider callback and direct server
  calls, where the plugin checks the provider's endpoints against them, and are refused as a
  sign-in `callbackURL`.
- **Routing.** A before hook on `/sign-in/sso` resolves the email's domain to the verified
  provider with the longest matching domain (the domain itself or a parent); a browser-sent
  `providerId` or `organizationSlug` is ignored. Unverified claims are never used, and a domain
  that equals, contains or sits under another organisation's verified domain can't be saved or
  verified (`SSO_DOMAIN_TAKEN`, plus a partial unique index on verified `domain`). An after hook
  on the callback sets the session's active organisation, since the plugin adds the member
  after creating the session.
- **Identity checks.** `user.validateUserInfo` refuses an SSO identity whose email isn't in the
  provider's verified domain (`SSO_EMAIL_OUTSIDE_DOMAIN`) for new users, links and sign-ins;
  `trustEmailVerified` stays off. SSO users are created verified. Linking SSO into an
  unverified local account runs Better Auth's `revokeUnprovenAccountAccess` (password, other
  links and sessions gone), except for the organisation's owners. That needs
  `accountLinking.requireLocalEmailVerified: false`; `validateUserInfo` keeps refusing implicit
  Google/GitHub links into unverified accounts.
- **Require SSO** is enforced in `session.create.before`, so every way a session is made is
  covered: password, emailed links (old ones too), verify-email's auto sign-in, two-factor,
  passkeys and Google/GitHub. Allowed: the provider's callback, owners, impersonation and
  session rotation. Sign-up in the domain is refused for every method but the provider and
  admin-created users. `/sign-in/email`, `/sign-in/magic-link` and `/sign-up/email` still
  refuse up front for the message. Turning it on deletes the domain's non-owner sessions.
- **Plugin routes off.** SAML (`/sso/saml2/*`) and the shared `/sso/callback` answer 404
  `SSO_ROUTE_OFF`. `GET /sso` only reads; a save makes the TXT value, and an expired one is
  renewed by "Check the record" (409 `SSO_DOMAIN_RECORD_RENEWED`).
- **Audit**: `organization.sso_saved`, `sso_removed`, `sso_domain_verified`,
  `sso_required_changed`. Impersonation can't change SSO.
- **Tests**: `apps/server/tests/integration/sso.test.ts` runs the whole flow against
  `oauth2-mock-server` with DNS answered in-process; `tests/integration/sso-hardening.test.ts`
  covers the security review (foreign-domain identities, unverified-account takeover, Require
  SSO against verify-email and old emailed links, session sign-out, overlapping domains, TXT
  renewal, SAML routes off); `tests/unit/sso.test.ts`; `apps/web/tests/e2e/sso.spec.ts`
  (desktop and mobile).
- **Open.** Not yet tried against a real Okta, Google or Entra tenant, or a real DNS TXT
  lookup in production. The client secret is stored as the plugin stores it (inside
  `oidc_config`, not encrypted at rest). SAML and SCIM provisioning are left for later. Under
  Require SSO an app admin in the domain who isn't an organisation owner can't open a passkey
  step-up session; an owner of an organisation whose email was never verified keeps their
  password when SSO links (they proved the domain).
- **In production** (2026-11-29, ecb11d1, PR #46): server and web deployed 15:49Z; 36 migrations
  applied and `sso_provider` exists, with no providers yet. `/sign-in?method=sso` shows "Sign in
  with SSO" with the work-email field. The demo admin belongs to no organisation, so the
  settings page is covered by `sso.spec.ts`. Still open from review: a demoted owner keeps
  their existing sessions until they expire; two organisations verifying a parent and child
  domain at the same moment are serialised only by the partial unique index; refusals on the
  provider callback come back as 403 JSON rather than the sign-in page's error state.
