---
title: Auth and organisations
summary: How people sign up, sign in (password, emailed link, passkey, Google, GitHub, two-factor), manage their account, join organisations and become app admins, all through Better Auth, including the admin plugin's impersonation and bans.
area: Platform
order: 11
---

## What it does

People create an account with an email and password, or sign in with an emailed link, a
passkey, Google or GitHub. They can add a second factor (an authenticator app, with backup
codes), stay signed in to several accounts on one device and switch between them, and manage
their profile, email, password, devices and account deletion. They create organisations,
invite others by email or link, and give members a role (owner, admin or member). Billing and
the affiliate program hang off these accounts and organisations.

Separately, any user can be an app admin (`role = 'admin'` on the user). Admins open the admin
panel at `/admin`.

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
  `/api/auth/magic-link/verify`, is valid for 5 minutes and once, marks the email verified, and
  creates the account if there is none. Without `LOOPS_MAGIC_LINK_TEMPLATE_ID` the request is
  refused with "Email delivery is not configured", and the sign-in page doesn't offer it.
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
- **Email change.** `user.changeEmail` is enabled. The README notes the verification template
  also covers email changes.
- **Rate limits** are on, stored in the database (`rateLimit: { storage: "database" }`). The
  client IP comes from the `CLIENT_IP_HEADER` the server sets from trusted proxies.
- **Cookies** are secure in production (`useSecureCookies`). Sessions are not cached in a
  cookie, so a role change applies on the next request.
- **Analytics.** Database hooks capture `account.*` and `session.*` events (see Analytics).
- **Active organisation.** A `session.create.before` hook sets a new session's
  `activeOrganizationId` to the user's earliest membership when it has none, so every sign-in
  method lands in an organisation without a `set-active` call.
- **Onboarding.** `user.onboarded_at` is an additional field (`onboardedAt`, `input: true`).
  The web app sets it with `update-user` when the user finishes onboarding; null sends them
  there. Migration `0012_auth-features.sql` filled it with `created_at` for everyone who
  signed up before it existed.

**Account deletion** is guarded. `guardAccountDeletion` in `modules/account/policy.ts` refuses
it while the user is the only owner of any organisation. The affiliate plugin also closes the
user's affiliate row before the user row goes; if that fails, the account stays.

**Organisations** use Better Auth's `organization` plugin, configured in
`modules/organizations/plugin.ts`:

- Hooks capture an `organization.*` analytics event for create, update, delete, member and
  invitation changes.
- `beforeDeleteOrganization` refuses to delete an organisation with an open subscription
  ("Cancel this organisation's subscription in billing before deleting it.").
- Invitation emails are sent only when `LOOPS_API_KEY` and `LOOPS_INVITATION_TEMPLATE_ID` are
  set. The link is `${APP_ORIGIN}/invitations/<id>`. Without email, owners and admins copy the
  same link from the organisation page.
- A database trigger (`protect_last_organisation_owner`, migration `0001_owner-guard.sql`)
  refuses to remove or demote an organisation's final owner.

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
`lastLoginMethodClient` from `better-auth/client/plugins`, and `passkeyClient` from
`@better-auth/passkey/client`, plus `onboardedAt` (type `date`) in `inferAdditionalFields`.
`twoFactorClient` brings `twoFactorEnabled` itself. `sessionOptions` in `features/auth/queries.ts`
holds the session in TanStack Query. `requireSession` in `app/router.tsx` sends signed-out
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
  account" for multi-session. Errors go through `friendlyAuthError` in `auth/errors.ts`.
- **Sign-up** asks for name, work email and password, with a strength meter that counts the
  characters still needed. An existing email offers "Sign in instead". It ends at `/onboarding`.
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
  user can hide (`checklistHidden` in the UI store, per user id), and team, plan and security
  cards. The banner, the verify step and the account page's "send verification email" only
  show when `/api/auth-methods` says the verification email can be sent.
- **Account** (`account/`, `/account?tab=profile|security|sessions|tokens`). Profile: name, email
  (verify, change) and deletion. Security: password (or "email me a link to set one" for
  accounts without one), two-factor (password, QR code and secret, confirm a code, then save
  the backup codes), passkeys (add, rename, remove) and connected Google or GitHub accounts.
  Sessions: accounts signed in on this browser (switch, sign out, add) and devices (revoke one
  or all others). Tokens (`tokens.tsx`): personal access tokens for the MCP endpoint through
  `apiKeyClient` (make with a name and expiry, shown once with connect snippets, last used,
  revoke). How the server accepts them is in [Agent tools](32-agent-tools.md).
- **App shell** (`shell/`): sidebar with the organisation switcher (`org-switcher.tsx`), user
  menu with account switching and theme (`user-menu.tsx`), and a ⌘K command menu
  (`command-menu.tsx`).

The query client sends any 401 to `/sign-in`, except on the sign-in pages themselves and for
wrong-code or wrong-password answers (`INVALID_CODE`, `INVALID_PASSWORD` and the like), which
the form shows.

| Route | Who | What |
| --- | --- | --- |
| `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password` | anyone | `AuthForm` in `features/auth/forms.tsx` |
| `/two-factor` | mid sign-in | the second factor |
| `/onboarding` | signed in | first-run setup until `onboardedAt` is set |
| `/dashboard` | signed in | getting-started checklist and summary cards |
| `/account` | signed in | profile, security (password, two-factor, passkeys, connected accounts), sessions |
| `/design-system` | anyone | the UI kit and patterns (see [Architecture](architecture)) |
| `/organisations` | signed in | organisations, members, invitations (`?organisationId=` selects one) |
| `/invitations/$invitationId` | signed in | accept or reject one invitation |
| `/admin/*` | role `admin` | the admin panel |
| `GET /api/me` | signed in | the current user without session credentials |
| `GET /api/auth-methods` | anyone | which sign-in methods this deployment offers |

## Where it lives

- `apps/server/src/modules/auth/auth.ts`: `createAuth`, the Better Auth config, hooks and plugins.
- `apps/server/src/modules/auth/routes.ts`: mounts Better Auth at `/api/auth/*`.
- `apps/server/src/modules/auth/email.ts`: the email sender Better Auth uses (see Email).
- `apps/server/src/modules/auth/methods.ts`: configured social providers, the breach-check
  switch, and `GET /api/auth-methods`.
- `apps/server/src/middleware/read-only.ts`: what a `viewer` may still write.
- `packages/contracts/src/auth.ts`: `socialProviderIds`, `authMethodsResponseSchema`, `AuthMethods`.
- `apps/server/src/modules/organizations/plugin.ts`: the organisation plugin, hooks and invitations.
- `apps/server/src/modules/account/routes.ts`: `GET /api/me`.
- `apps/server/src/modules/account/policy.ts`: `guardAccountDeletion`.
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
- `apps/web/src/lib/auth-client.ts`: `authClient`, `unwrap`, `ApiError`.
- `apps/web/src/features/auth/`: `forms.tsx` (sign-in, sign-up, forgot and reset),
  `two-factor.tsx`, `errors.ts` (`friendlyAuthError`), `search.ts` and `queries.ts` (session,
  auth methods, device sessions, organisations, passkeys, linked accounts).
- `apps/web/src/features/account/`: `page.tsx` (tabs), `profile.tsx`, `security.tsx`,
  `two-factor.tsx` (setup dialog, backup codes), `sessions.tsx` and `shared.tsx`
  (`useAccountAction`, `PasswordPrompt`).
- `apps/web/src/features/onboarding/page.tsx` and `apps/web/src/features/dashboard/page.tsx`.
- `apps/web/src/features/shell/`: `app-shell.tsx`, `org-switcher.tsx`, `user-menu.tsx`, `command-menu.tsx`.
- `apps/web/src/features/organisations/`: `page.tsx`, `invitation.tsx`, `search.ts`.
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

### Require a verified email to sign in

1. In `modules/auth/auth.ts`, set `emailAndPassword.requireEmailVerification: true` (a Better
   Auth option; check its docs for your installed version).
2. Make sure the Loops verification template is configured, or nobody can sign in.

## Rules

- Better Auth owns authentication. Never write password hashing, session or cookie code.
- Authorize on the server. Hiding a link in the web app is not access control.
- Never let a request set `role`. Keep `input: false`; grant admins in the database or at
  Admin → Users.
- Keep the final-owner trigger and `guardAccountDeletion`; they stop orphaned organisations.
- Schema changes go in `packages/db` with a generated migration.
- Keep two-factor setup, passkey registration and account linking refused for viewers. The
  allow-list in `middleware/read-only.ts` is for signing in and switching sessions only.
- Don't widen the admin role in `admin-access.ts` without the step-up and audit covering the new
  endpoints (`tests/unit/audit.test.ts` checks both).
- Never send a provider's client id or secret to the browser; `/api/auth-methods` says which
  providers are on.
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
  log).
- `pnpm --filter @repo/server exec tsx --test tests/unit/auth-methods.test.ts`: the
  `/api/auth-methods` answer with and without email and providers, and the breach-check
  default.
- `pnpm test:e2e` runs `apps/web/tests/e2e/auth.spec.ts` (sign-in redirect, errors, invitation
  return path, missing reset token, password strength, which methods show, the two-factor
  step) and `admin.spec.ts`.
- By hand: `pnpm dev`, open `http://localhost:4300/sign-up`, go through onboarding, then
  `/dashboard`, `/account?tab=security` and `/organisations`. The API reference is at `/docs/api`.
