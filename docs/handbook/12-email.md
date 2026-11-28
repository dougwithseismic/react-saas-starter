---
title: Email
summary: Transactional email through Loops for password reset, email verification and organisation invitations, and how to add a new kind.
area: Platform
order: 12
---

## What it does

The app sends three transactional emails: a password reset link, an email verification link
(also used for email changes) and an organisation invitation. They go through
[Loops](https://loops.so) using templates you publish there. Recipients are never added to a
marketing audience.

Email is optional. Without the Loops settings the app runs, but those emails can't be sent.

## How it works

`createEmailSender(env, transport = fetch)` in `apps/server/src/modules/auth/email.ts` returns
one async function that takes a `TransactionalEmail`:

```ts
type TransactionalEmail = {
  kind: "resetPassword" | "verifyEmail" | "invitation";
  email: string;
  url: string;
  name: string;
  organizationName?: string;
};
```

It looks up the Loops template id for `kind` and POSTs to
`https://app.loops.so/api/v1/transactional` with `Authorization: Bearer <LOOPS_API_KEY>`, a
10-second timeout, `addToAudience: false` and these `dataVariables`:

| Variable | Sent for | Value |
| --- | --- | --- |
| `url` | all | the action link from Better Auth, or the invitation link |
| `name` | all | the recipient's name; for invitations, the inviter's name |
| `organizationName` | invitations | the organisation's name |

Failure handling:

- If `LOOPS_API_KEY` or the kind's template id is missing, it throws a Better Auth `APIError`
  `SERVICE_UNAVAILABLE`: "Email delivery is not configured. Contact your administrator."
- If Loops answers non-2xx, or the JSON body lacks `success: true`, or the request throws, it
  throws `SERVICE_UNAVAILABLE`: "Email delivery failed. Please try again later." The provider's
  response is never put in the error.

Who calls it:

- `createAuth` (`modules/auth/auth.ts`) builds one sender and passes it to
  `emailAndPassword.sendResetPassword` (`resetPassword`) and
  `emailVerification.sendVerificationEmail` (`verifyEmail`).
- `createOrganizationPlugin` (`modules/organizations/plugin.ts`) gets the same sender. It sets
  `sendInvitationEmail` only when `LOOPS_API_KEY` and `LOOPS_INVITATION_TEMPLATE_ID` are both
  set. Otherwise invitations are created without email, and owners and admins share the link
  (`/invitations/<id>`) from the organisation page.

**There is no development mail log.** Emails are not printed to the console in development.
At start-up `apps/server/src/index.ts` calls `missingEmailSettings(env)` and, if anything is
missing, logs a warning naming the missing settings: "Email delivery is not fully configured;
affected password reset, verification and invitation emails will not send". To test reset or
verification emails locally, configure Loops with test templates.

### Environment

All are server variables, optional, defined in `apps/server/src/config/env.ts`. An empty
string counts as unset.

| Variable | Used for |
| --- | --- |
| `LOOPS_API_KEY` | the Loops API key, sent as a bearer token |
| `LOOPS_RESET_PASSWORD_TEMPLATE_ID` | template for `resetPassword` |
| `LOOPS_VERIFY_EMAIL_TEMPLATE_ID` | template for `verifyEmail` (also email change) |
| `LOOPS_INVITATION_TEMPLATE_ID` | template for `invitation` |

They are listed in `apps/server/.env.example`, `deploy/.env.example`, `deploy/compose.yaml`,
`deploy/RAILWAY.md` and the dev pass-through in `turbo.json`. In Loops, verify the sending
domain and publish each template with the variables in the table above.

## Where it lives

- `apps/server/src/modules/auth/email.ts`: `TransactionalEmail`, `createEmailSender`,
  `missingEmailSettings`.
- `apps/server/src/modules/auth/auth.ts`: wires reset and verification to the sender.
- `apps/server/src/modules/organizations/plugin.ts`: wires invitations to the sender.
- `apps/server/src/config/env.ts`: the `LOOPS_*` variables.
- `apps/server/src/index.ts`: the start-up warning for missing settings.
- `apps/server/tests/unit/providers.test.ts`: tests for the Loops payload and failures.

## Change it

### Send a new kind of email from a module

The sender lives in the auth module, but any module can use it. The affiliate emails (PRD 27)
are the worked example: one `affiliate` kind with the template id
`LOOPS_AFFILIATE_TEMPLATE_ID`, sent from `apps/server/src/modules/affiliates/notify.ts`, which
logs instead of sending while the id or `LOOPS_API_KEY` is unset. See
[Affiliates](affiliates). For a new kind, say a `"welcome"` email:

1. In `apps/server/src/modules/auth/email.ts`, add the kind to `TransactionalEmail["kind"]`
   (for example `"welcome"`) and its template id to the `templates` object.
2. In `apps/server/src/config/env.ts`, add `LOOPS_WELCOME_TEMPLATE_ID` with the
   same `z.preprocess(...)` shape as the other `LOOPS_*` ids.
3. If start-up should warn when it's missing, add it to `emailSettings` in `email.ts`.
4. If the template needs more variables than `url`, `name` and `organizationName`, add
   optional fields to `TransactionalEmail` and put them in `dataVariables`.
5. Pass the sender into your module instead of creating a second one. `createAuth` shows the
   pattern: `const sendEmail = createEmailSender(env)`, then hand `sendEmail` to the code that
   needs it, as `createOrganizationPlugin(db, env, sendEmail, analytics)` does.
6. Call it after your database work commits, and decide what a failure means. The sender
   throws; catch and log if the email must not undo the action.
7. Add the variable to `apps/server/.env.example`, `deploy/.env.example`,
   `deploy/compose.yaml`, `deploy/RAILWAY.md` and `turbo.json`.
8. Add a case to `tests/unit/providers.test.ts` with a fake `transport`.

### Switch to another provider

1. Replace the body of the function returned by `createEmailSender` in `email.ts`. Keep its
   signature and the `SERVICE_UNAVAILABLE` errors, so callers don't change.
2. Replace the `LOOPS_*` variables in `env.ts`, `emailSettings` and the env files above.
3. Update `tests/unit/providers.test.ts`.

## Rules

- Never log an email's `url`; it carries a reset or verification token. The logger redacts
  `token`, `password` and `secret` fields, but the URL is just a string.
- Never put provider responses in errors shown to users.
- Keep `addToAudience: false`. Transactional mail must not enrol people in marketing.
- Don't send mail from the browser. Only the server holds `LOOPS_API_KEY`.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/providers.test.ts`: the payload,
  no audience enrolment, safe failures and the missing-settings list.
- Start the server without the `LOOPS_*` variables and look for the warning in the log.
- With Loops configured: request a reset at `/forgot-password`, send a verification email from
  `/account`, and invite someone at `/organisations`. Check each arrives and its link works.
