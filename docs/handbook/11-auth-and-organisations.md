---
title: Auth and organisations
summary: How people sign up, sign in, manage their account, join organisations and become app admins, all through Better Auth.
area: Platform
order: 11
---

## What it does

People create an account with an email and password, sign in, and manage their profile, email,
password, devices and account deletion. They create organisations, invite others by email or
link, and give members a role (owner, admin or member). Billing and the affiliate program hang
off these accounts and organisations.

Separately, any user can be an app admin (`role = 'admin'` on the user). Admins open the admin
panel at `/admin`.

## How it works

**Better Auth owns everything about credentials.** `createAuth` in
`apps/server/src/modules/auth/auth.ts` configures it with the Drizzle adapter on Postgres.
`authRoutes` mounts its handler at `/api/auth/*`, so sign-up, sign-in, sign-out, sessions,
password reset, email change and the organisation endpoints are Better Auth's own.

- **Email and password.** Passwords need at least 12 characters (`minPasswordLength: 12`). The
  sign-up form also asks for a name of up to 100 characters.
- **Verification.** Sign-in does not require a verified email. A user sends the verification
  email from the account page (`authClient.sendVerificationEmail`). A verified email is required
  to accept an invitation (`requireEmailVerificationOnInvitation: true`).
- **Password reset.** `/forgot-password` calls `requestPasswordReset` with a redirect to
  `/reset-password`; the link carries a `token`, and `/reset-password` calls `resetPassword`.
- **Email change.** `user.changeEmail` is enabled. The README notes the verification template
  also covers email changes.
- **Rate limits** are on, stored in the database (`rateLimit: { storage: "database" }`). The
  client IP comes from the `CLIENT_IP_HEADER` the server sets from trusted proxies.
- **Cookies** are secure in production (`useSecureCookies`). Sessions are not cached in a
  cookie, so a role change applies on the next request.
- **Analytics.** Database hooks capture `account.*` and `session.*` events (see Analytics).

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
`0003_admin-role.sql`). Better Auth knows it as an additional field with `input: false`, so no
sign-up or profile update can set it. Grant the first admin in the database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

After that, an admin can change other users' roles at Admin → Users
(`PATCH /api/admin/users/{userId}`). Admins can't change their own role, so the last admin
can't lock everyone out. `requireAdmin` in `apps/server/src/middleware/admin.ts` answers 401
signed out and 403 for anyone whose session role isn't `admin`, and for a `viewer`'s writes.
Viewers are read-only everywhere, their own account included; see [Admin panel](admin-panel).
The web app's `AdminGate` only hides the panel; the server is the check.

**Web.** `apps/web/src/lib/auth-client.ts` creates the Better Auth client with
`organizationClient()` and the `role` field. `sessionOptions` in `features/auth/queries.ts`
holds the session in TanStack Query. `requireSession` in `app/router.tsx` sends signed-out
visitors to `/sign-in?redirect=<href>`. After sign-in the form only follows a same-origin
`redirect`. Sign-in, sign-out and account changes broadcast on a `BroadcastChannel`
(`lib/auth-events.ts`) so other tabs clear their cache.

| Route | Who | What |
| --- | --- | --- |
| `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password` | anyone | `AuthForm` in `features/auth/forms.tsx` |
| `/account` | signed in | profile, email, password, deletion, signed-in devices |
| `/organisations` | signed in | organisations, members, invitations (`?organisationId=` selects one) |
| `/invitations/$invitationId` | signed in | accept or reject one invitation |
| `/admin/*` | role `admin` | the admin panel |
| `GET /api/me` | signed in | the current user without session credentials |

## Where it lives

- `apps/server/src/modules/auth/auth.ts`: `createAuth`, the Better Auth config, hooks and plugins.
- `apps/server/src/modules/auth/routes.ts`: mounts Better Auth at `/api/auth/*`.
- `apps/server/src/modules/auth/email.ts`: the email sender Better Auth uses (see Email).
- `apps/server/src/modules/organizations/plugin.ts`: the organisation plugin, hooks and invitations.
- `apps/server/src/modules/account/routes.ts`: `GET /api/me`.
- `apps/server/src/modules/account/policy.ts`: `guardAccountDeletion`.
- `apps/server/src/middleware/authenticated.ts`: `authenticated(auth)`, 401 without a session.
- `apps/server/src/middleware/admin.ts`: `requireAdmin(auth)`, 401 or 403.
- `packages/db/src/schema/auth.ts`: `user` (with `role`), `session`, `account`, `verification`, `rate_limit`.
- `packages/db/src/schema/organizations.ts`: `organization`, `member`, `invitation`.
- `apps/web/src/lib/auth-client.ts`: `authClient`, `unwrap`, `ApiError`.
- `apps/web/src/features/auth/`: `forms.tsx` (all four auth forms) and `queries.ts` (session).
- `apps/web/src/features/account/`: `page.tsx` (devices) and `panels.tsx` (profile, email, password, deletion).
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

## Check it

- `pnpm verify` runs lint, types, unit tests and the build.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/account.test.ts` (account and organisation lifecycle, owner rules,
  concurrent final-owner removal) and `tests/integration/admin.test.ts` (admin access and roles).
- `pnpm test:e2e` runs `apps/web/tests/e2e/auth.spec.ts` (sign-in redirect, errors, invitation
  return path, missing reset token) and `admin.spec.ts`.
- By hand: `pnpm dev`, open `http://localhost:4300/sign-up`, then `/account` and
  `/organisations`. The API reference is at `/docs`.
