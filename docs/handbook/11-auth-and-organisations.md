---
title: Auth and organisations
summary: How people sign up, sign in (password, emailed link, passkey, Google, GitHub, an organisation's single sign-on, two-factor), manage their account, export their data, join organisations and become app admins, all through Better Auth, including the admin plugin's impersonation and bans.
area: Platform
order: 11
---

## What it does

People create an account with an email and password, or sign in with an emailed link, a
passkey, Google or GitHub. They can add a second factor (an authenticator app, with backup
codes), stay signed in to several accounts on one device and switch between them, and manage
their profile, email, password, devices and account deletion, and download a copy of their
data. They create organisations,
invite others by email or link, and give members a role (owner, admin or member). An
organisation's owners can connect its identity provider (Okta, Google Workspace, Microsoft
Entra or any OpenID Connect provider), so people with the organisation's email domain sign in
through it, and can make that the only way in for the domain; owners can also export the
organisation's records. Billing and the affiliate
program hang off these accounts and organisations.

Separately, any user can be an app admin (`role = 'admin'` on the user). Admins open the admin
panel at `/admin`. A content editor (`role = 'content-editor'`) opens only its Pages and Media,
to change the words and pictures on pages, and publishes them when an admin allows it.

## How it works

**Better Auth owns everything about credentials.** `createAuth` in
`apps/server/src/modules/auth/auth.ts` configures it with the Drizzle adapter on Postgres.
`authRoutes` mounts its handler at `/api/auth/*`, so sign-up, sign-in, sign-out, sessions,
password reset, email change and the organisation endpoints are Better Auth's own.

- **Email and password.** Passwords need at least 12 characters (`minPasswordLength: 12`). The
  sign-up form also asks for a name of up to 100 characters.
- **Breach check.** The `haveIBeenPwned` plugin refuses a new password (sign-up, change,
  reset) that appears in a known breach. Only the first five characters of its SHA-1 hash leave
  the server. `PWNED_PASSWORD_CHECK` is `on` or `off`; unset, it is on in production and off
  elsewhere, so tests and offline development never call the service. When it's on and the
  service can't be reached, the password is refused with "Failed to check password".
- **Verification.** Sign-in does not require a verified email. When the verification template
  is configured, sign-up sends the email (`sendOnSignUp`). Better Auth sends it after the
  account is committed and logs a failure, so a failing or missing email never fails sign-up.
  Following the link verifies and signs in (`autoSignInAfterVerification`). A user can resend
  from the account page (`authClient.sendVerificationEmail`). A verified email is required to
  accept an invitation (`requireEmailVerificationOnInvitation: true`).
- **Magic link.** `magicLink` emails a sign-in link (`POST /api/auth/sign-in/magic-link`)
  through the `magicLink` email kind (see [Email](email)). The link,
  `/api/auth/magic-link/verify`, is valid once for `signInLinkMinutes` (5), marks the email verified, and
  creates the account if there is none. Without email set up (a provider and `EMAIL_FROM`) the
  request is refused with "Email delivery is not configured", and the sign-in page doesn't
  offer it.
- **Passkeys.** `passkey` from `@better-auth/passkey`, with the relying party ID set to the
  host of `APP_ORIGIN`, its name to `APP_NAME` and its origin to `APP_ORIGIN`. A signed-in
  user registers one (`/passkey/generate-register-options`, `/passkey/verify-registration`);
  anyone signs in with one (`/passkey/generate-authenticate-options`,
  `/passkey/verify-authentication`). Passkeys are bound to that host, so changing domain
  orphans them. Stored in `passkey`.
- **Personal access tokens.** `apiKey` from `@better-auth/api-key` (prefix `sst_`, a name of up
  to 60 characters, expiry 1–365 days or none, its own rate limit off). A token only stands in
  for a session when the MCP endpoint passes it with this process's secret
  (`personalTokenHeaders`); see [Agent tools](32-agent-tools.md).
- **Two-factor.** `twoFactor` with TOTP and ten backup codes, issued as `APP_NAME`. A user
  turns it on with their password (`/two-factor/enable` returns the `otpauth://` URI and the
  backup codes) and confirms with a code (`/two-factor/verify-totp`), which sets
  `user.two_factor_enabled`. Email and password sign-in then answers
  `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }` instead of a session, and the
  session comes from `/two-factor/verify-totp` or `/two-factor/verify-backup-code`. Sending
  `trustDevice: true` skips the second factor on that browser for 30 days. Ten failed codes
  lock the second factor for 15 minutes. Better Auth asks for the second factor on email and
  password sign-in only; magic links, passkeys and social sign-in don't ask, and an account
  with no password can't turn it on. Secrets and backup codes are encrypted in `two_factor`.
- **Google and GitHub.** `socialProviders` gets a provider only when both its
  `*_CLIENT_ID` and `*_CLIENT_SECRET` are set (`socialProviderCredentials` in
  `modules/auth/methods.ts`). Register the callback URL
  `${BETTER_AUTH_URL}/api/auth/callback/<provider>` with the provider. Sign-in starts at
  `POST /api/auth/sign-in/social`.
- **Account linking.** `account.accountLinking` is on, with the configured providers as
  trusted. Signing in with Google or GitHub whose verified email matches an existing account
  links to it, provided that account's own email is verified (Better Auth's default, which
  stops a pre-registered unverified account from capturing someone's identity). A signed-in
  user links more with `/link-social` and removes one with `/unlink-account`; Better Auth
  refuses to unlink the last way in.
- **Several accounts on one device.** `multiSession` (up to 5) keeps every account signed in
  on the browser. `/multi-session/list-device-sessions` lists them,
  `/multi-session/set-active` switches, and `/multi-session/revoke` signs one out. Plain
  `/sign-out` signs out all of them.
- **Last-used method.** `lastLoginMethod` sets the readable (not HttpOnly) cookie
  `better-auth.last_used_login_method` to `email`, `magic-link`, `passkey`, `google` or
  `github` on each sign-in, for 30 days, so the sign-in page can suggest it. Nothing is stored
  in the database.
- **Which methods are on.** `GET /api/auth-methods` (public, `Cache-Control: no-store`)
  answers `authMethodsResponseSchema` from `packages/contracts/src/auth.ts`: `magicLink`,
  `passkey`, `twoFactor`, `social` (configured providers, Google first) and whether the
  verification and reset emails can be sent. It reads configuration only and never shows a
  client id or secret.
- **Password reset.** `/forgot-password` calls `requestPasswordReset` with a redirect to
  `/reset-password`; the link carries a `token`, and `/reset-password` calls `resetPassword`.
  The link works once for `resetLinkMinutes` (60). Both lifetimes live in
  `packages/contracts/src/auth.ts`: the server passes them to Better Auth (`expiresIn`,
  `resetPasswordTokenExpiresIn`), and the "Check your inbox" screens and `/reset-password`
  say them through `linkLifetime`.
- **Email change.** `user.changeEmail` is enabled. The README notes the verification template
  also covers email changes.
- **Rate limits** are on, stored in the database (`rateLimit: { storage: "database" }`). The
  client IP comes from the `CLIENT_IP_HEADER` the server sets from trusted proxies.
- **Cookies** are secure in production (`useSecureCookies`). Sessions are not cached in a
  cookie, so a role change applies on the next request.
- **Analytics.** Database hooks capture `account.*` and `session.*` events (see Analytics).
- **The buyer's hooks and guards** (PRD 105, see [Hooks and guards](hooks)). `user.create.before`
  runs the `beforeSignUp` guard from `apps/server/src/app/index.ts` for every sign-in method
  except `/admin/create-user`; a no is a 400 `SIGN_UP_REFUSED` with the guard's message and saves
  nothing (not 403, which Better Auth reports at sign-up as an existing account); through a
  social or SSO callback it lands on `/sign-in?error=SIGN_UP_REFUSED`, which shows a fixed
  message. `user.create.after`, which
  Better Auth runs after its transaction commits, raises `user.signed_up`, and
  `afterEmailVerification` raises `user.email_verified`.
- **Active organisation.** A `session.create.before` hook sets a new session's
  `activeOrganizationId` to the user's earliest membership when it has none, so every sign-in
  method lands in an organisation without a `set-active` call.
- **Onboarding.** `user.onboarded_at` is an additional field (`onboardedAt`, `input: true`).
  The web app sets it with `update-user` when the user finishes onboarding; null sends them
  there. Migration `0012_auth-features.sql` filled it with `created_at` for everyone who
  signed up before it existed.

**Account deletion** is guarded. `guardAccountDeletion` in `modules/account/policy.ts` refuses
it while the user is the only owner of any organisation. The affiliate plugin also closes the
user's affiliate row before the user row goes; if that fails, the account stays. The user
delete hook in `auth.ts` (it runs for the person's own deletion and an admin's removal alike)
also forgets them in paywalls, agents' calls, automations and support chat
(`eraseSupportPerson`, PRD 143: the conversations stay for Reports, without their name,
address, words or files; see [Support](support)).

**Export your data** (PRD 71, `modules/data-export/`). Anyone asks for a copy of what's held
about them from Account → Privacy, and an organisation's owners export it from General. A
`POST` queues a `data_exports` row and answers 202; the build runs off the request, claimed
with `FOR UPDATE SKIP LOCKED` and a ten-minute lease, so a crashed build is picked up again
(except the site's zip, which is failed instead: see [Admin panel](admin-panel)).
The zip (fflate) holds `README.txt`, `manifest.json` (every table read and its row count) and
`json/<table>.json` plus `csv/<table>.csv` for each table with rows. It's stored in the row's
`file` column, so no bucket is needed, and `GET /api/data-exports/{id}/download` serves it to
the person who asked, or to any current owner for an organisation's export, with
`Cache-Control: no-store`; anyone else, and anything past `expires_at`, gets 404. Beside
`account` and `organization` there are two more kinds (`data_exports.kind`): `support`, an
admin's zip of every support conversation (PRD 143), downloaded only by the admin who asked
while they're still an admin (see [Support](support)), and `site`, everything the site owns as
one zip (PRD 134, part B), asked for by any admin from Site settings → Export and downloaded by
any current admin (see [Admin panel](admin-panel)).

- **A person's export** (`collect.ts`, `collectAccount`) reads every table in the schema,
  found by its foreign keys to `user` (or a column named `email`, matched without case, once
  they've verified their address), so a new table that references people is included without
  a change here. A row that's theirs
  keeps every column except other people's ids, which are emptied. A row they only acted on
  (a column ending `_by`, `actor_id`, `inviter_id`) keeps its id, dates and their own actor
  column; a support conversation's `assignee_id` counts as one. Child tables with no user
  column come through their parent (`throughParents`: affiliate commissions and payouts, order
  items, certificates, their support conversations' messages and files, and the like), each
  row once even when it also points at them. A link may keep only some rows (`where`: a
  support conversation's customer and team messages, never notes or events) and show a row as
  they saw it (`as`), and a later link's parents are only the rows earlier links reached. The audit log
  gives the entries they made (with IP and user agent), and only the id, date and action of
  entries about them or made while impersonating them.
- **An organisation's export** (`collectOrganization`) holds the organisation, its members
  (with name and email), invitations, subscription, billing customer, seat changes, plan
  grants and, when billing is on, its invoices from Stripe; if Stripe fails the README says so.
  The audit log comes on plans with `auditLog`, read by the Audit log tab's own query
  (`audit.workspaceRows`: its actions, 365 days, its columns); otherwise the README says it's
  left out. Webhook endpoints are site-wide (Admin → Integrations), not an organisation's, so
  they aren't in it.
- **Never in either:** columns matching `isSecretColumn` (password, secret, token, hash,
  backup codes, credentials, keys, and `*_config` provider settings such as single sign-on's
  `oidc_config`), binary columns, the `data_exports` table itself and other
  people's rows.
- **Limits.** One export building at a time per person, per organisation and, for the
  support and site exports, site-wide (partial unique indexes by kind; a second ask gets 409),
  three a day each (429; the site's three are the whole site's), each kept 24 hours. Asking is
  audited as `user.data_exported` or `organization.data_exported` (the organisation's on its
  audit log), `support.exported` or `site.exported`, all by rules in `audit/actions.ts`. Viewers can't ask (the read-only middleware
  refuses the `POST`), and neither can an admin impersonating someone; the impersonation guard
  (`admin-security.ts`) also refuses them the download, the one read it blocks. Owner checks use
  `isOwnerRole` from `@repo/contracts`, which single sign-on shares. The API and the server's
  sweep share one exports service (`createApp`'s last argument).
- **When it's ready** the `notice` email (see [Email](email)) links back to the page, if
  email is set up. The server's minute sweep (`index.ts`) restarts stalled builds and deletes
  rows past `expires_at`; the deleting doesn't wait for a build to finish, so an expired export
  is always gone on time.

**Organisations** use Better Auth's `organization` plugin, configured in
`modules/organizations/plugin.ts`:

- Hooks capture an `organization.*` analytics event for create, update, delete, member and
  invitation changes.
- The buyer's `beforeOrganizationCreate` guard runs in `beforeCreateOrganization` (a no is a 403
  with its message), and `afterCreateOrganization` and `afterAcceptInvitation` raise
  `organization.created` and `member.joined` (see [Hooks and guards](hooks)).
- Seats (PRD 63): while billing is on, a new invitation past the plan's seats is refused with
  403 `SEAT_LIMIT_REACHED` and an upgrade message (`beforeCreateInvitation`, rechecked in
  `afterCreateInvitation`, which cancels any sent at the same moment past the last free seat).
  Invitations already sent can be accepted, unless billing cancelled them because the plan
  dropped to fewer seats (oldest kept). Member changes record a seat change and, on the
  per-seat price, ask Stripe for the new count.
  `createOrganizationPlugin` takes billing's `seats` (through `createAuth`'s `options.seats`);
  see [Billing](billing).
- `beforeDeleteOrganization` refuses to delete an organisation with an open subscription
  ("Cancel this organisation's subscription in billing before deleting it.").
- Invitation emails are sent only while email is set up (a provider and `EMAIL_FROM`, see
  [Email](email)). The link is `${APP_ORIGIN}/invitations/<id>`. Without email, owners and admins copy the
  same link from Members in organisation settings.
- A database trigger (`protect_last_organisation_owner`, migration `0001_owner-guard.sql`)
  refuses to remove or demote an organisation's final owner.
- Invitations, joins, removals, role changes, leaving, renaming, logo changes and deleting are
  recorded in the organisation's own audit log (PRD 68), which its owners and admins read on a
  plan with `auditLog`; see [Admin panel](admin-panel), "Workspace audit log".
- **Logos** (PRD 90, `modules/organizations/logo.ts` and `routes.ts`). Owners and admins
  upload one image with `PUT /api/organizations/{id}/logo` (raw bytes, PNG, JPEG, WebP, GIF
  or AVIF, at most 900 KB; the browser shrinks big ones to 512 px first) and remove it with
  `DELETE`. The server checks the role in `member`, turns the image into a 256 px square WebP
  without metadata, keeps it in media storage under `logos/<asset>/<rev>/256.webp` and sets
  the organisation's `logo` through the plugin's `updateOrganization`, so Better Auth still
  decides who may change it. `<asset>` is an HMAC of the organisation's id keyed with
  `BETTER_AUTH_SECRET` (`logoAsset`), so each organisation has a folder no other can name;
  each upload gets a new `<rev>` and address, `GET /api/organization-logos/<asset>/<rev>.webp`
  (public, cached for a year). Uploads and removals for one organisation take turns (a
  Postgres advisory lock); after each, every other file in its folder is deleted
  (`tidyLogos`, using the storage's `list`), and deleting the organisation empties it. Only
  the logo service sets a logo: `beforeCreateOrganization` refuses any, and
  `beforeUpdateOrganization` refuses one the service isn't writing or that isn't in the
  organisation's own folder (`LOGO_NOT_UPLOADED`), so a logo can't point at another site or
  at another organisation's file, and removing or replacing a copied address never touches
  the owner's file. `logo: null` through `/api/auth/organization/update` is allowed and
  deletes the file. Without media storage the upload answers 503. No migration: it's the
  plugin's own `logo` column.

**Single sign-on** (PRD 64) is Better Auth's `@better-auth/sso` plugin, OpenID Connect only
(the plugin also does SAML; it isn't turned on). `ssoPlugin()` in
`modules/sso/plugin.ts` runs it with DNS domain verification (`tokenPrefix`
`sso-verification`) and `organizationProvisioning.defaultRole: "member"`. Each organisation
has at most one provider, stored in `sso_provider` (migration `0033_sso.sql`) with provider id
`org-<organizationId>`, so its callback URL is known before anything is saved:

```
${BETTER_AUTH_URL}/api/auth/sso/callback/org-<organizationId>
```

- **Settings, owners only.** `/api/organizations/{organizationId}/sso` (`modules/sso/routes.ts`
  and `service.ts`): `GET` the settings, `PUT` the provider (issuer, client ID, client secret,
  email domain, and a discovery URL only when it isn't `<issuer>/.well-known/openid-configuration`),
  `DELETE` it, `POST …/verify-domain` and `PUT …/require`. Any member who isn't an owner gets
  403 `OWNER_REQUIRED`. The service reads the provider's discovery document itself (public
  https hosts only, and never one whose name resolves to a private address; `SSO_DISCOVERY_FAILED`
  when it can't), then calls the plugin's `registerSSOProvider` or `updateSSOProvider` on the
  server with the owner's session. The answer has the client ID and `clientSecretSet`, never the
  secret; a save without a secret keeps the stored one. The plugin's own management endpoints
  (`/sso/register`, `/sso/providers` and the rest) answer 403 `SSO_MANAGED_IN_SETTINGS` to
  browsers (`ssoPolicyPlugin`), because they let organisation admins in and answer with the
  secret. Each change is audited as `organization.sso_saved`, `sso_removed`,
  `sso_domain_verified` or `sso_required_changed`; impersonation can't make them.
- **The domain rule.** Until the domain is verified nobody is sent to the provider. The owner
  adds a TXT record named `_sso-verification-org-<organizationId>.<domain>` with the value the
  settings show (valid a week, made afresh after), then "Check the record" has the plugin look
  it up. A domain covers its subdomains (DNS control of `acme.com` implies control of
  `eng.acme.com`), so a domain that is, contains or sits under one another organisation has
  verified can't be saved or verified (409 `SSO_DOMAIN_TAKEN`), and a partial unique index
  (`sso_provider_verified_domain_idx`) holds one verified row per domain. Changing the domain
  needs verifying again and turns "Require SSO" off. Reading the settings never writes: a save
  makes the TXT value, and once it has expired the page offers "Make a new record", which
  `POST …/verify-domain` answers with 409 `SSO_DOMAIN_RECORD_RENEWED` and the new value.
- **Signing in.** "Sign in with SSO" on `/sign-in` (`?method=sso`) posts the email to
  `/api/auth/sign-in/sso`. A before hook routes by the email's domain only (a `providerId` or
  `organizationSlug` from the browser is ignored; neither alone is accepted) to the verified
  provider whose domain is the email's domain or the closest parent of it (404 `SSO_NOT_SET_UP`
  otherwise), and the plugin sends the browser to the provider with PKCE. Its callback checks the
  ID token against the provider's JWKS, creates or links the account, adds a new person to the
  organisation as a member, and sets the session cookie. An after hook on the callback makes
  that organisation the session's active one. A failure comes back to `/sign-in?method=sso&error=…`.
- **The identity must be in the domain.** `user.validateUserInfo` (`ssoUserValidation`) refuses
  any SSO identity whose email isn't in the provider's verified domain, for new people, links
  and returning sign-ins alike (`SSO_EMAIL_OUTSIDE_DOMAIN`), so one organisation's provider can't
  create or claim an account at another's domain. `trustEmailVerified` stays off.
- **Verified by the provider.** A person created through SSO has `emailVerified` set. Linking SSO
  into an existing account whose email was never verified strips that account's password, other
  links and sessions first (Better Auth's `revokeUnprovenAccountAccess`, as magic links do),
  because whoever registered it never proved the address; the organisation's owners keep their
  password. Verified accounts link and keep everything. Better Auth's
  `accountLinking.requireLocalEmailVerified` is off so this can happen; `ssoUserValidation` keeps
  refusing Google or GitHub sign-in into an unverified account (linking from settings while
  signed in is unchanged).
- **Require SSO.** Only once the domain is verified. A `session.create.before` hook refuses
  every new session for an email in the domain with 403 `SSO_REQUIRED` ("Your organisation signs
  in with single sign-on…"): password, emailed links (including ones sent before it was turned
  on), verify-email's automatic sign-in (the email is still verified), two-factor, passkeys and
  Google or GitHub. Let through: the provider's own callback, the organisation's owners (so a
  broken provider can't lock it out), an admin impersonating, and a signed-in user's session
  being replaced (changing a password, turning on two-factor). An app admin in the domain who
  isn't an owner can't make a passkey step-up session either. Nobody new joins the domain except
  through the provider (an admin creating a user is allowed). `/sign-in/email`,
  `/sign-in/magic-link` and `/sign-up/email` still refuse up front for a clearer message. Turning
  it on signs out everyone in the domain except the owners.
- **Plugin routes that are off.** SAML (`/sso/saml2/*`) and the shared `/sso/callback` answer 404
  `SSO_ROUTE_OFF`; sign-in uses only `/sign-in/sso` and `/sso/callback/:providerId`.
- **Identity provider addresses.** Discovery, and every endpoint it returns, must be a public
  host over https on port 443 with no credentials in the URL. `createAuth`'s last argument,
  `ssoIdpOrigins`, lists http or private-network providers the server may fetch anyway (the
  integration tests pass their local provider). They're added to Better Auth's trusted origins
  only on `/sign-in/sso`, the provider callback and direct server calls, because the plugin
  checks the provider's endpoints against them there; elsewhere (and as a `callbackURL` on
  `/sign-in/sso`) they aren't trusted.

**App admins.** The user table has a `role` column (`user` by default, migration
`0003_admin-role.sql`). Better Auth's `admin` plugin owns it, with `banned`, `ban_reason` and
`ban_expires` beside it (migration `0014_admin-security.sql`); the plugin declares all four with
`input: false`, so no sign-up or profile update can set them. Grant the first admin in the
database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

After that, an admin can change other users' roles at Admin → Users
(`PATCH /api/admin/users/{userId}`). Admins can't change their own role, so the last admin
can't lock everyone out. `requireAdmin` in `apps/server/src/middleware/admin.ts` answers 401
signed out and 403 for anyone whose session role isn't `admin`, and for a `viewer`'s writes.
Viewers are read-only everywhere, their own account included; see [Admin panel](admin-panel).
`readOnlyAccounts` in `middleware/read-only.ts` refuses a viewer's writes with 403 `READ_ONLY`
except sign-in by any method (`sign-in/*`, a provider's form-post `callback/*`,
`passkey/verify-authentication`, `two-factor/verify-totp`, `verify-backup-code` and
`verify-otp`), sign-out, switching accounts (`multi-session/set-active` and `revoke`),
`organization/set-active` and `admin/stop-impersonating` (an admin acting as a viewer must be
able to stop). Turning on two-factor, adding a passkey, linking an account and
setting `onboardedAt` stay refused: on the shared demo login, a visitor turning on two-factor
would lock every other visitor out. A viewer whose `onboardedAt` is still null can't set it,
so the web app shouldn't send viewers to onboarding.
The web app's `AdminGate` only hides the panel; the server is the check.

**Content editors (PRD 83, part B).** The fourth app role, `content-editor`, is Framer's content
editor seat: change the words and pictures on pages, never their layout, styles, code or
settings. An admin gives it in Admin → Users (Content editor), with a "Can publish" switch
beside it: `can_publish` on the user (migration `0143_content-editors`, default false, on the
session as `user.canPublish` with `input: false`). `PATCH /api/admin/users/{userId}` takes
`{ role, canPublish? }`; the switch is kept only for a content editor and set back to false by
any other role. The change is audited as `user.role_changed` with `from`, `to` and, when the
switch was sent or the role change reset it, `canPublishFrom` and `canPublishTo`. Better Auth's
own `/api/auth/admin/set-role` is refused for everyone, admins included (`admin-access.ts`
grants admins only ban, impersonate and revoke), so Admin → Users is the one way to set a role.
The server checks the role in four places:

- `contentEditorGuard` (`middleware/content-editor.ts`, on `/api/*`) refuses a content editor
  every request to `/api/admin/*` and `/api/auth/admin/*` that `contentEditorMay` doesn't list,
  with 403 `CONTENT_EDITOR` and "Content editors can change the words and pictures on pages, not
  this", before the route runs. The list is an allow-list, so a route added later is closed to
  them until it's listed: the pages list, reading and saving a page, publishing it, presence,
  reading comments, the media library (list, read, upload; not a file's original, which keeps
  its metadata and stays an admin's), reads of components, forms and the site's styles and
  settings that the canvas draws with, and the command bar's `GET /api/admin/search`, which
  finds them pages only (`contentEditorSearchKinds`). The one auth route is
  `POST /api/auth/admin/stop-impersonating`, and only in a session an admin impersonates
  (`session.impersonatedBy`), so an admin trying the role can get back. `requireAdmin` asks the
  same question and answers with the same `CONTENT_EDITOR` code, so an admin route mounted
  elsewhere is closed too.
- A page save (`PATCH /api/admin/pages/{pageId}`) runs `contentEditorSave` against the locked
  draft it replaces, after the `baseUpdatedAt` check (a stale tab gets 409 `CONFLICT` first):
  anything but a word or picture change is 403 `CONTENT_EDITOR` with a plain message ("Content
  editors can change words and pictures only, so you can't …"), and each picture must be a
  public image in the media library (not a PDF or a video), not in its bin. See
  [Site editor](site-editor) for what counts.
- The media library's reads (the list, one file, Select all's ids and the editor's manifest)
  show a content editor only the public files outside the bin (`publicOnly` in
  `modules/media/routes.ts`): no member's private profile photo or a signed link to it, and an
  empty bin. An admin's view is unchanged.
- Publishing (`POST …/publish`) needs `canPublish`, and publishes the page alone: its forms and
  components are an admin's to publish. It's also 403 ("This page has changes only an admin can
  publish") unless the page was published before, no agent drafted it, and its draft differs
  from the live page only in words and pictures: title, description, head code, share image,
  noindex, search and structure the same. A content editor's own save keeps an agent's draft
  marked as one.

Outside Admin a content editor is a signed-in member like any other; on the public site they're a
visitor. Admin's passkey step-up stays an admin's (a content editor's saves don't ask for one),
and the read-only `viewer` is unchanged. `isContentEditor` and `entersAdmin` (an admin, viewer or
content editor) are in `packages/contracts/src/admin.ts`.

**The admin plugin.** `admin()` in `modules/auth/auth.ts` runs with the access control in
`modules/auth/admin-access.ts`: the `admin` role may ban, impersonate and revoke sessions, and
nothing else, so roles still change only through `PATCH /api/admin/users/{userId}` and users are
never created, deleted or given a password by an admin. Viewers and users get no permissions.
Banned users can't sign in (Better Auth answers 403 with `bannedUserMessage`) and banning ends
their sessions. Impersonation sessions last `impersonationMinutes` (60) and carry
`session.impersonated_by`; admins can't impersonate other admins. Session analytics events are
skipped for impersonation sessions.

**Passkey step-up.** A `session.create.before` hook sets `session.passkey_verified_at` when the
session is opened by `/passkey/verify-authentication`. `requirePasskeyStepUp` in
`middleware/admin-security.ts` refuses an admin's write to `/api/admin/*` or
`/api/auth/admin/*` unless that is under `adminStepUpMinutes` (15) old: 403
`PASSKEY_REQUIRED` when the admin has a passkey, `PASSKEY_SETUP_REQUIRED` when they don't. An
admin's first passkey registers on their password session (Better Auth still wants it signed in
within the last day); adding or removing more needs the step-up too, so a stolen session can't
swap in its own. The details, and what the web app does with the codes, are in
[Admin panel](admin-panel).

**Web.** `apps/web/src/lib/auth-client.ts` creates the Better Auth client with
`organizationClient()`, `adminClient()` (role, ban fields, `impersonatedBy` and the admin
methods) and `customFetchImpl: stepUpFetch`, which answers the step-up codes. The sign-in methods need their client plugins
there too: `twoFactorClient`, `magicLinkClient`, `multiSessionClient` and
`lastLoginMethodClient` from `better-auth/client/plugins`, `passkeyClient` from
`@better-auth/passkey/client` and `ssoClient` from `@better-auth/sso/client`, plus `onboardedAt` (type `date`) in `inferAdditionalFields`.
`twoFactorClient` brings `twoFactorEnabled` itself. `sessionOptions` in `features/auth/queries.ts`
holds the session in TanStack Query. A frame of Admin → Design's (a live preview or card, each a
copy of the app on the same origin) takes the session of the page around it instead of asking
the server, and keeps it while it's drawn (`lib/frame-session.ts`): dozens of frames asking would
spend the auth rate limit the admin's own page shares. Only an iframe the page marks with
`data-session-from-parent` reads it. `requireSession` in `app/router.tsx` sends signed-out
visitors to `/sign-in?redirect=<href>`. After sign-in the form only follows a same-origin
`redirect`. Sign-in, sign-out and account changes broadcast on a `BroadcastChannel`
(`lib/auth-events.ts`) so other tabs clear their cache.

The screens, in `apps/web/src/features/`:

- **Sign-in** (`auth/forms.tsx`) reads `/api/auth-methods` and shows only what's on: a button
  per social provider, "Use a passkey", then email and password. The method from
  `getLastUsedLoginMethod()` gets a "Last used" badge. Browsers with conditional UI offer saved
  passkeys in the email field (`signIn.passkey({ autoFill: true })`). With magic links on, "Email
  me a link instead" swaps the password for a link, and the check-your-inbox screen links to
  the provider's inbox and allows a resend after 30 seconds. `?add=true` reads "Add another
  account" for multi-session. "Sign in with SSO" (`?method=sso`) asks only for the work email
  and calls `authClient.signIn.sso`; a password refused with `SSO_REQUIRED` offers it in the
  error. Errors go through `friendlyAuthError` in `auth/errors.ts`.
- **Sign-up** asks for name, email and password, with a strength meter that counts the
  characters still needed. An existing email offers "Sign in instead". It ends at `/onboarding`,
  unless its `redirect` joins the community (`joinsCommunity` in `members/landing.ts`: a page
  under `/community` that isn't resuming a paywall's checkout). Those go straight to that page,
  and the verification email links back to it; onboarding waits until they open the app, where
  the protected routes ask for it.
- **Their words** (`auth/intent.ts`) come from what the `redirect` leads to, and only a redirect
  that would be followed (`safeRedirect`: a same-site path, never `//`, a backslash or a control
  character such as a tab or line break, which a URL parser drops) counts: a paid plan's checkout (`?paywall-plan=`, from a
  paywall) gets "Create your account to start Pro", with "Checkout is the next step" and "Cancel
  any time" under the form (on the starter's own demo, where the plans are samples, "Create your
  account to try Pro" and "Sample plan: this is how your customers would subscribe.": see
  [Billing](20-billing.md)). A pricing card's plan (Billing's `?plan=`) reads the same, unless
  checkout doesn't sell it: then Billing comes next. A paywall's plan always says checkout, as
  it goes back to its page (`AuthIntent.from`). A page under `/community` gets "Join the community"; a page under
  `/courses` gets "Create your account to start learning"; anything else gets "Create your
  account" and "It's free and takes a minute.", with nothing under the form. The sign-in page's
  line follows the same way ("Sign in to get back to the community."). Nothing promises a free
  plan, asks for a work email or links the design system.
- **Their brand** (`auth/brand.tsx`, `auth/layout.tsx`). Sign-in, sign-up, the password pages,
  the two-factor step and onboarding show the site's own mark (`SiteMark`, the header's, in
  `site/kit/mark.tsx`) and the name its published header shows (the `SiteNav` block's `brand`,
  else Site settings' name), linking home. Beside the form on wide screens is that name with the
  home page's description, and nothing else: no sample quote, customer count or feature list.
  The header comes with the home page (`ensureSiteChrome`, without the paywall meter), and each
  route's loader waits for it (`loadSiteBrand`, 3 seconds at most, no retry), so no other logo
  draws first; if it can't be read, the mark shows alone. The UI kit's own logo is only on
  `/design-system`.
- **Two-factor** (`auth/two-factor.tsx`, `/two-factor`). A sign-in answered with
  `twoFactorRedirect` lands here (`onTwoFactorRequired` in `lib/auth-client.ts`). Six digits
  submit themselves; "Use a backup code instead" switches to a backup code. "Trust this browser
  for 30 days" is on by default.
- **Onboarding** (`onboarding/page.tsx`, `/onboarding`): about you, workspace (accept a
  pending invitation, continue in an existing organisation or create one), invite up to five
  teammates, done. The step is in the URL (`?step=about|workspace|invite|done`), so refresh and
  Back keep the place; `invite` without an active organisation shows the workspace step.
  Finishing sets `onboardedAt`. `protectedRoute` sends anyone whose
  `onboardedAt` is null there first, except viewers and `/invitations/*`.
- **Dashboard** (`dashboard/page.tsx`, `/dashboard`): a verify-your-email banner, a
  getting-started checklist (verify, workspace, invite, secure, plan when billing is on) the
  user can hide (`checklistHidden` in the UI store, per user id), **What you can do here**, a
  member's home (`what-you-can-do.tsx`: Community, Courses, Purchases and Account, each a
  link), on the starter's own demo (`samples` from `GET /api/billing/plans`, true while the
  server has `DEMO_EMAIL`) a small "Want this for your own product?" card with Get the code
  (the GitHub repo), and team, plan and security cards. The plan card (`dashboard/plan-card.ts`)
  says payments aren't connected only when Billing says billing is off; while it loads it shows
  "Checking this workspace's plan", a failed load "The plan couldn't load" with Try again, and
  no workspace "No workspace yet" with Create a workspace. "Add Stripe keys" and the "Your product
  goes here" note are for developers only (`seesDeveloperNotes` in `dashboard/developer.ts`:
  dev builds and admins). The banner, the verify step and the account page's "send
  verification email" only show when `/api/auth-methods` says the verification email can be
  sent.
- **Account** (`account/`, `/account?tab=profile|orders|security|sessions|tokens|privacy`). Profile: name, email
  (verify, change) and deletion. Orders (`orders.tsx`, PRD 93): the signed-in buyer's own store
  orders, newest first; `?order=<id>` opens one with its tracking and download links (see
  [Store](39-store.md)). Security: password (or "email me a link to set one" for
  accounts without one), two-factor (password, QR code and secret, confirm a code, then save
  the backup codes), passkeys (add, rename, remove) and connected Google or GitHub accounts.
  Sessions: accounts signed in on this browser (switch, sign out, add) and devices (revoke one
  or all others). Tokens (`tokens.tsx`): personal access tokens for the MCP endpoint through
  `apiKeyClient` (make with a name and expiry, shown once with connect snippets, last used,
  revoke). How the server accepts them is in [Agent tools](32-agent-tools.md). Privacy
  (`privacy.tsx`): "Download my data", the export card from `features/data-export/` (ask,
  watch it build, download within 24 hours, three a day).
- **Organisation settings** (`organisations/`, `/organisation`, PRD 90) are always about the
  active organisation. `layout.tsx` heads every tab with its logo, name, plan and member count
  ("Invite people" for owners and admins), then the tabs, each its own address: General,
  Members, Billing, Single sign-on and Audit log. Plain members see only General and Members;
  Single sign-on is the owners' alone, as the server decides (`visibleTabs` in `tabs.ts`).
  `context.tsx` hands each tab the organisation, the person's role and `canManage`, which is
  false for the read-only viewer, so every control is disabled and nothing saves.
  - **General** (`general.tsx`, `logo.tsx`): logo (upload, replace, remove), name and address
    (the slug, checked with `checkSlug` as you type, with a warning that old links stop
    working), then a danger zone: leave (not for the only owner), transfer ownership to an
    admin, and delete after typing the name (blocked while a subscription is live). Better
    Auth has no transfer endpoint, so the transfer is two role changes (them to owner, then
    you to admin); if the second fails it says so: they're an owner, you still are, change
    your role on Members. Owners also get **Export**, the same card for the organisation's
    records, between the details and the danger zone.
  - **Members** (`members.tsx`, `invite.ts`): a multi-address invite (commas, spaces or new
    lines, "Name <address>" too, read by `parseInviteEmails`; repeats and people already in or
    invited are skipped with a note, and anything that isn't an address is named) with a role
    picker and the seats left.
    Invitations are sent one by one through `inviteMember`; any that fail are listed with
    their reason (and "Add seats" for `SEAT_LIMIT_REACHED`) and stay in the field. Then pending
    invitations (resend, copy link, revoke) and members (role, remove, search past ten; the
    last owner is locked, promoting to owner and changing your own role ask first). A team of
    one gets a nudge to invite. `#invite` focuses the field.
  - Billing, Single sign-on, Audit log and **API & Webhooks** (`/organisation/api`, PRD 164) are
    mounted under the same organisation settings header. **API & Webhooks** (owners and admins)
    shows an upgrade nudge when the organisation lacks `apiAccess`; otherwise it lets them create
    and revoke scoped Bearer API keys (`org_live_…` / `org_test_…`, plaintext shown once, stored as
    a SHA-256 hash) for `/api/app/*` routes (enforcing `read`/`write` scopes, `apiAccess`, and
    metering `apiCalls`), and manage self-serve organisation outbound webhooks (`member.joined`,
    `member.removed`, `billing.plan_changed`, `api_key.created`, `api_key.revoked`, `test.ping`)
    with SSRF protection, HMAC-SHA256 signing (`X-Webhook-Signature`), secret rotation, test pings,
    recent delivery logs and retries.
  - **Old addresses** redirect (`legacyOrganisationHref`): `/organisations?organisationId=X`
    to General (Members with `#invite`), `/organisations/X/{billing,sso,audit}` to that tab,
    query and hash kept. `?organisationId=` on any tab makes that organisation the active one
    first and is then dropped (`settleActiveOrganisation` in `switch.ts`, "Switched to …",
    run on navigation, never on hover preload). The list of your organisations is fetched
    again if the cached one doesn't have it (you may have joined since); someone who still
    isn't in it sees "You're not in that organisation", and a member whose switch the server
    refused sees "Couldn't open …" with the reason, Try again and Stay where you are. Billing's
    Stripe return addresses use the same parameter.
  - **Switching** starts every tab afresh: the tabs are keyed by organisation, so nothing typed
    (a new name, invite addresses, Billing's confirmation) carries over, and switching on a
    tab drops its query (the audit `?actor=` filter, `?checkout=`). A refused switch from the
    switcher, ⌘K or the picker says why in a toast.
  - **No organisation** shows "Create your organisation" and any invitations to you.
- **App shell** (`shell/`): sidebar with the organisation switcher (`org-switcher.tsx`), user
  menu with account switching and theme (`user-menu.tsx`), and a ⌘K command menu
  (`command-menu.tsx`). The switcher is where you switch, create (the dialog, then Members to
  invite) and answer invitations to you (Join makes that organisation active and opens it;
  Decline clears it), with a count on the trigger. The dashboard shows the same invitations.
  The sidebar's Team opens Members and Billing opens the Billing tab (owners and admins).

The query client sends any 401 to `/sign-in`, except on the sign-in pages themselves and for
wrong-code or wrong-password answers (`INVALID_CODE`, `INVALID_PASSWORD` and the like), which
the form shows.

| Route | Who | What |
| --- | --- | --- |
| `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password` | anyone | `AuthForm` in `features/auth/forms.tsx` |
| `/two-factor` | mid sign-in | the second factor |
| `/onboarding` | signed in | first-run setup until `onboardedAt` is set |
| `/dashboard` | signed in | getting-started checklist and summary cards |
| `/account` | signed in | profile, orders, security (password, two-factor, passkeys, connected accounts), sessions, tokens, privacy (`?tab=`) |
| `/design-system` | anyone | the UI kit and patterns (see [Architecture](architecture)) |
| `/organisation` | signed in | the active organisation's General tab: logo, name, address, leave, transfer, delete (`?organisationId=` switches to that one first) |
| `/organisation/members` | signed in | invite (`#invite`), pending invitations and members; read-only for plain members |
| `/organisation/billing` | owners and admins | plan, seats, invoices (see [Billing](billing)) |
| `/organisation/sso` | owners | single sign-on: provider, domain proof, Require SSO (`features/sso/page.tsx`) |
| `/organisation/audit` | owners and admins | the organisation's audit log, or the upgrade prompt without `auditLog` (`features/organisations/audit.tsx`) |
| `/organisation/api` | owners and admins | organisation-scoped API keys and self-serve outbound webhooks, or the upgrade prompt without `apiAccess` (`features/org-api/page.tsx`) |
| `/organisations`, `/organisations/$id/{billing,sso,audit,api}` | signed in | redirect to the matching tab |
| `/invitations/$invitationId` | signed in | accept or reject one invitation |
| `PUT`, `DELETE /api/organizations/{id}/logo` | owners and admins | upload or remove the logo |
| `GET /api/organization-logos/{asset}/{file}` | anyone | a logo |
| `/admin/*` | role `admin` (`viewer` reads) | the admin panel |
| `/admin/pages`, `/admin/media`, `/admin/pages/$pageId/edit` | also role `content-editor` | their pages, media and the page editor in content mode |
| `GET /api/me` | signed in | the current user without session credentials |
| `GET`, `POST /api/account/data-export` | signed in | your newest export and how many are left today; ask for one (202) |
| `GET`, `POST /api/organizations/{id}/data-export` | owners | the same for the organisation |
| `GET /api/data-exports/{id}/download` | who asked, or the organisation's owners | the zip, until it expires |
| `GET /api/auth-methods` | anyone | which sign-in methods this deployment offers |

## Where it lives

- `apps/server/src/modules/auth/auth.ts`: `createAuth`, the Better Auth config, hooks and plugins.
- `apps/server/src/modules/auth/routes.ts`: mounts Better Auth at `/api/auth/*`.
- `apps/server/src/modules/auth/email.ts`: the email sender Better Auth uses (see Email).
- `apps/server/src/modules/auth/methods.ts`: configured social providers, the breach-check
  switch, and `GET /api/auth-methods`.
- `apps/server/src/middleware/read-only.ts`: what a `viewer` may still write.
- `apps/server/src/middleware/content-editor.ts`: the admin routes a `content-editor` may use
  (`contentEditorMay`, `contentEditorGuard`); `packages/contracts/src/content-editor.ts`: what
  they may change in a page.
- `packages/contracts/src/auth.ts`: `socialProviderIds`, `authMethodsResponseSchema`, `AuthMethods`.
- `apps/server/src/modules/organizations/plugin.ts`: the organisation plugin, hooks and invitations.
- `apps/server/src/modules/organizations/logo.ts` and `routes.ts`: organisation logos.
- `packages/contracts/src/organizations.ts`: logo limits and types, the roles with their copy,
  `managesOrganization`.
- `apps/server/src/modules/sso/`: `plugin.ts` (the SSO plugin and its policy hooks),
  `service.ts` and `routes.ts` (the owners' settings), `domain.ts` (pure rules).
- `packages/contracts/src/sso.ts` and `packages/db/src/schema/sso.ts` (`sso_provider`, with
  `require_sso`).
- `apps/web/src/features/sso/`: the settings page and its query.
- `apps/server/src/modules/account/routes.ts`: `GET /api/me`.
- `apps/server/src/modules/account/policy.ts`: `guardAccountDeletion`.
- `apps/server/src/modules/data-export/`: `collect.ts` (what goes in each export),
  `zip.ts`, `service.ts` (queue, build, download, prune) and `routes.ts`.
- `packages/contracts/src/data-export.ts` (limits, statuses, the state answer) and
  `packages/db/src/schema/data-exports.ts` (`data_exports`).
- `apps/server/src/middleware/authenticated.ts`: `authenticated(auth)`, 401 without a session.
- `apps/server/src/middleware/admin.ts`: `requireAdmin(auth)`, 401 or 403.
- `apps/server/src/modules/auth/admin-access.ts`: what the admin plugin lets each role do.
- `apps/server/src/middleware/admin-security.ts`: the passkey step-up and what an
  impersonation may not do.
- `apps/server/src/lib/request-session.ts`: one session lookup per request, shared by the
  middleware.
- `packages/db/src/schema/auth.ts`: `user` (with `role`, `banned`, `ban_reason`, `ban_expires`,
  `two_factor_enabled`, `onboarded_at`), `session` (with `impersonated_by` and
  `passkey_verified_at`), `account`, `verification`, `rate_limit`, `two_factor`, `passkey`.
- `packages/db/src/schema/organizations.ts`: `organization`, `member`, `invitation`.
- `packages/db/src/schema/org-api.ts`: `org_api_keys`, `org_webhook_endpoints`, `org_webhook_deliveries` (migration `0180_org-api.sql`).
- `packages/contracts/src/org-api.ts`, `apps/server/src/modules/org-api/` (`keys.ts`, `webhooks.ts`, `routes.ts`), and `apps/web/src/features/org-api/`: organisation-scoped API keys and self-serve webhooks.
- `apps/web/src/lib/auth-client.ts`: `authClient`, `unwrap`, `ApiError`.
- `apps/web/src/features/auth/`: `forms.tsx` (sign-in, sign-up, forgot and reset),
  `two-factor.tsx`, `errors.ts` (`friendlyAuthError`), `search.ts` and `queries.ts` (session,
  auth methods, device sessions, organisations, passkeys, linked accounts), `layout.tsx`
  (`AuthLayout`), `brand.tsx` (the site's brand: `loadSiteBrand`, `useSiteBrand`, `Logo`) and
  `intent.ts` (`authIntent`, `signUpCopy`, `signInLine`).
- `apps/web/src/lib/signed-in-hint.ts`: `noteSignedIn`, the first paint's signed-in hint for the
  site header's button (see [Site editor](site-editor)).
- `apps/web/src/features/account/`: `page.tsx` (tabs), `profile.tsx`, `security.tsx`,
  `two-factor.tsx` (setup dialog, backup codes), `sessions.tsx` and `shared.tsx`
  (`useAccountAction`, `PasswordPrompt`), `privacy.tsx`.
- `apps/web/src/features/data-export/`: `card.tsx` (the export card) and `queries.ts`.
- `apps/web/src/features/onboarding/page.tsx` and `apps/web/src/features/dashboard/page.tsx`.
- `apps/web/src/features/shell/`: `app-shell.tsx`, `org-switcher.tsx`, `user-menu.tsx`, `command-menu.tsx`.
- `apps/web/src/features/organisations/`: `layout.tsx` (header, tabs, empty states),
  `general.tsx`, `logo.tsx`, `members.tsx`, `invite.ts` (reading pasted addresses),
  `tabs.ts` (tabs and old addresses), `switch.ts` (`?organisationId=`), `context.tsx`,
  `queries.ts` (the organisation, invitations to you, Join and Decline), `invitations.tsx`,
  `create.tsx`, `audit.tsx`, `invitation.tsx` (one invitation's page) and `search.ts`.
- `apps/web/src/features/admin/shell.tsx`: `AdminGate` and the admin sections.

## Change it

### Protect a new API route

1. Put the route in its module under `apps/server/src/modules/<name>/routes.ts`.
2. Add `routes.use("/your-path", authenticated(auth))`, as `modules/account/routes.ts` does,
   and read the user with `c.get("session").user`.
3. For organisation data, check membership on the server, as `membership()` in
   `modules/billing/service.ts` does with the `member` table.
4. For admin-only routes use `requireAdmin(auth)` from `middleware/admin.ts`.

### Add a field to the user

1. Add the column in `packages/db/src/schema/auth.ts` and run `pnpm db:generate`.
2. Declare it under `user.additionalFields` in `modules/auth/auth.ts`. Use `input: false`
   if users must not set it.
3. Mirror it in `inferAdditionalFields` in `apps/web/src/lib/auth-client.ts`.

### Add a social provider

1. Add its Better Auth id to `socialProviderIds` in `packages/contracts/src/auth.ts`, in the
   order the sign-in page should show it.
2. Add `<PROVIDER>_CLIENT_ID` and `<PROVIDER>_CLIENT_SECRET` to `apps/server/src/config/env.ts`
   with the same `z.preprocess(...)` shape, and to `apps/server/.env.example`,
   `deploy/.env.example`, `deploy/compose.yaml`, `deploy/RAILWAY.md` and `turbo.json`.
3. Add the pair to `socialProviderCredentials` in `modules/auth/methods.ts`. Check Better
   Auth's options for the provider in the installed version; some need more than an id and
   secret.
4. Register `${BETTER_AUTH_URL}/api/auth/callback/<id>` with the provider.
5. Add a case to `tests/unit/auth-methods.test.ts`. The web app picks it up from
   `/api/auth-methods`; give it a button.

### Let viewers use a new sign-in method

1. Find the method's POST endpoints in the plugin's source under `node_modules`.
2. Add a pattern to `allowed` in `middleware/read-only.ts` only for endpoints that create or
   switch a session and never change the signed-in account.
3. Add them to the allowed list in `tests/integration/read-only.test.ts`, and anything that
   changes the account to the refused list.

### Connect an organisation's identity provider

Switch to the organisation, open its settings, then Single sign-on (owners only). Copy the redirect
URI from step 1, then:

- **Okta.** Applications → Create App Integration → OIDC, Web Application. Put the redirect URI
  in Sign-in redirect URIs and assign the people or groups. The issuer is
  `https://<your-org>.okta.com` (or your custom authorization server's issuer).
- **Google Workspace.** In Google Cloud, APIs & Services → OAuth consent screen with user type
  Internal, then Credentials → OAuth client ID → Web application, with the redirect URI as an
  authorised redirect URI. The issuer is `https://accounts.google.com`.
- **Microsoft Entra.** App registrations → New registration, platform Web, with the redirect URI.
  Make a client secret under Certificates & secrets. The issuer is
  `https://login.microsoftonline.com/<tenant ID>/v2.0`.

Paste the issuer, client ID, client secret and email domain, save, add the TXT record shown at
your DNS host and check it. Turn on Require SSO only after someone has signed in through it:
turning it on signs out everyone in the domain except the owners.

### Require a verified email to sign in

1. In `modules/auth/auth.ts`, set `emailAndPassword.requireEmailVerification: true` (a Better
   Auth option; check its docs for your installed version).
2. Make sure email is set up (`RESEND_API_KEY` and `EMAIL_FROM`, see [Email](email)), or nobody
   can sign in.

## Rules

- Better Auth owns authentication. Never write password hashing, session or cookie code.
- Authorize on the server. Hiding a link in the web app is not access control.
- Keep secrets out of data exports. Name a new secret column so `isSecretColumn` in
  `modules/data-export/collect.ts` matches it (password, secret, token, hash, key, config), and
  give a
  new table of people's data that has no column pointing at `user` a parent in
  `throughParents`, or it won't be in anyone's export.
- Never let a request set `role`. Keep `input: false`; grant admins in the database or at
  Admin → Users.
- Keep the final-owner trigger and `guardAccountDeletion`; they stop orphaned organisations.
- Schema changes go in `packages/db` with a generated migration.
- Keep two-factor setup, passkey registration and account linking refused for viewers. The
  allow-list in `middleware/read-only.ts` is for signing in and switching sessions only.
- A content editor's admin routes are an allow-list (`middleware/content-editor.ts`). Add a route
  there only when a content editor needs it to change words and pictures, never refuse routes
  one by one, and keep `tests/integration/content-editor.test.ts`'s count of open routes honest.
- Don't widen the admin role in `admin-access.ts` without the step-up and audit covering the new
  endpoints (`tests/unit/audit.test.ts` checks both).
- Never send a provider's client id or secret to the browser; `/api/auth-methods` says which
  providers are on.
- Single sign-on settings go through `/api/organizations/{id}/sso` only. Keep the plugin's
  management endpoints refused over HTTP, the owner check in `modules/sso/service.ts`, and the
  client secret out of every answer.
- Never route a sign-in to a provider whose domain isn't verified, and never accept an SSO
  identity outside the provider's verified domain. Don't turn on the plugin's
  `trustEmailVerified`.
- Keep "Require SSO" in the session hook, not just the sign-in paths, so new ways in are covered.
- Keep the breach check off in tests (`PWNED_PASSWORD_CHECK` unset outside production) so the
  suite never calls the network.

## Check it

- `pnpm verify` runs lint, types, unit tests and the build.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/account.test.ts` (account and organisation lifecycle, owner rules,
  concurrent final-owner removal), `tests/integration/admin.test.ts` (admin access and roles),
  `tests/integration/auth-features.test.ts` (two-factor with TOTP and a backup code, magic
  links, multi-session switching, the last-used cookie, onboarding and the active
  organisation), `tests/integration/read-only.test.ts` (what viewers may write) and
  `tests/integration/admin-security.test.ts` (a real passkey sign-in through the software
  authenticator in `tests/fixtures/passkey.ts`, the step-up, impersonation, bans and the audit
  log) and `tests/integration/sso.test.ts` (a local OpenID Connect provider from
  `oauth2-mock-server`: owners only, no secret in any answer, the TXT record with DNS answered by
  the test, a domain user signed in to the organisation, Require SSO with the owner fallback, the
  audit log) and `tests/integration/sso-hardening.test.ts` (another organisation's provider
  can't vouch for the domain, unproven accounts lose their password on SSO, Require SSO signs
  the domain out and refuses verify-email and old emailed links, overlapping domains, the TXT
  record renewal, SAML routes off) and `tests/integration/organization-logos.test.ts`
  (owners and admins upload, members, the read-only viewer and signed-out callers can't, only
  images, the stored WebP and its caching, replaced, removed and deleted logos' files gone,
  outside addresses refused, another organisation's address refused on create and update and
  its file surviving a copy that's replaced, removed or deleted, `logo: null` deleting the
  file, concurrent uploads leaving one file, the audit entry) and
  `tests/unit/organization-logos.test.ts` (the per-organisation folder, listing on disk and
  in a bucket) and `tests/integration/data-export.test.ts` (a person's zip has their rows in
  every table and nobody else's, no secret columns, the organisation's export has no other
  organisation, owners only, one at a time, three a day, the audit entries, gone after 24
  hours) and `tests/integration/content-editor.test.ts` (a content editor's word and picture
  saves go through and a layout, style, order or settings change is 403, publishing with and
  without the switch, every other admin route refused for them, role changes by admins only and
  audited, the viewer unchanged).
- `pnpm --filter @repo/server exec tsx --test tests/unit/content-editor.test.ts`: what a page
  save may change, block by block.
- `pnpm --filter @repo/server exec tsx --test tests/unit/auth-methods.test.ts`: the
  `/api/auth-methods` answer with and without email and providers, and the breach-check
  default.
- `pnpm test:e2e` runs `apps/web/tests/e2e/auth.spec.ts` (sign-in redirect, errors, invitation
  return path, missing reset token, password strength, which methods show, the two-factor
  step), `sso.spec.ts` (the settings screen and "Sign in with SSO"), `organisation-settings.spec.ts`
  (tabs and their addresses, a plain member, old links switching the organisation, a
  multi-address invite with per-address problems, Join from the switcher, a switch clearing
  what was typed, a refused switch with its retry, a transfer that stops halfway, no
  organisation, the read-only viewer), `organisations.spec.ts` (the seat limit on invite),
  `data-export.spec.ts` (ask, build, download; a failed export and the day's limit; an
  owner's Export, none for a member, the viewer can't ask) and `admin.spec.ts`.
- `apps/web/tests/organisations.test.ts`: reading pasted addresses, which tabs each role sees,
  and where old addresses go. `apps/web/tests/data-export.test.ts`: the export card's status
  line.
- By hand: `pnpm dev`, open `http://localhost:4300/sign-up`, go through onboarding, then
  `/dashboard`, `/account?tab=security` and `/organisation`. The API reference is at `/docs/api`.
