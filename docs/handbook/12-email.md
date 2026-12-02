---
title: Email
summary: Transactional email through Loops for password reset, email verification, sign-in links, organisation invitations and the audience's emails, and how to add a new kind.
area: Platform
order: 12
---

## What it does

The app sends four account emails: a password reset link, an email verification link
(also used for email changes), a sign-in link (magic link) and an organisation invitation. The
[Audience](audience) sends three more: the double opt-in confirmation, a gated download's link
and the owner's notice of a new enquiry.
They go through [Loops](https://loops.so) using templates you publish there. Recipients are
never added to a marketing audience.

[Courses](courses) (PRD 99, part B1) send their students four more through the same sender, as
the `course` kind: a welcome, a lesson opening on its timer, a nudge after a quiet week and a
completion. None goes to an address on the newsletter's suppression list or that unsubscribed
from it, and the two reminders (the opening and the nudge) carry a one-click link that turns
that course's reminders off.

Email is optional. Without the Loops settings the app runs, but those emails can't be sent,
and the sign-in page leaves out magic links.

The [Newsletter](newsletter) (PRD 100) doesn't go through Loops. Its broadcasts have their own
sender, Resend or Amazon SES behind an adapter in `apps/server/src/modules/newsletter/`, from
a `news.` subdomain, so a broadcast's bounces and complaints never touch the reputation of
sign-in and receipt mail. It sets `List-Unsubscribe` and `List-Unsubscribe-Post` to the
audience's one-click endpoint, which Loops' transactional API can't.

## How it works

`createEmailSender(env, transport = fetch)` in `apps/server/src/modules/auth/email.ts` returns
one async function that takes a `TransactionalEmail`:

```ts
type TransactionalEmail = {
  kind:
    | "resetPassword" | "verifyEmail" | "invitation" | "affiliate" | "magicLink"
    | "confirmSubscription" | "download" | "enquiry"; // the audience
  email: string;
  url: string;
  name: string;
  organizationName?: string;
  subject?: string; // affiliate notices only
  body?: string; // affiliate notices and enquiries
  unsubscribeUrl?: string; // audience confirmation, downloads and course reminders
  title?: string; // download emails
  replyTo?: string; // enquiries: the visitor's address
  html?: string; // the weekly report's HTML version (automations)
};
```

It looks up the Loops template id for `kind` and POSTs to
`https://app.loops.so/api/v1/transactional` with `Authorization: Bearer <LOOPS_API_KEY>`, a
10-second timeout, `addToAudience: false` and these `dataVariables`:

| Variable | Sent for | Value |
| --- | --- | --- |
| `url` | all | the action link from Better Auth, or the invitation link |
| `name` | all | the recipient's name (empty for a magic link to a new address); for invitations, the inviter's name |
| `organizationName` | invitations | the organisation's name |
| `subject`, `body` | affiliate notices, admin notices (experiment flags, comment mentions), enquiries, course emails | the notice's subject and text |
| `unsubscribeUrl` | `confirmSubscription`, `download`, course reminders (a lesson opening, the nudge) | the one-click unsubscribe page; for a course reminder, the page that turns that course's reminders off |
| `title` | `download` | the download's title |
| `replyTo` | `enquiry` | the visitor's address |
| `html` | `notice` from the weekly report | the report as HTML; `body` keeps the plain text, so a template that only shows `body` still works (see [Automations](automations)) |

Failure handling:

- If `LOOPS_API_KEY` or the kind's template id is missing, it throws a Better Auth `APIError`
  `SERVICE_UNAVAILABLE`: "Email delivery is not configured. Contact your administrator."
- If Loops answers non-2xx, or the JSON body lacks `success: true`, or the request throws, it
  throws `SERVICE_UNAVAILABLE`: "Email delivery failed. Please try again later." The provider's
  response is never put in the error. The error's `retryable` (read with
  `emailFailureRetryable`) is true when trying again later could work: Loops answered 429 or
  5xx, or never answered. The course emails retry on it, three tries in all.
- A caller can pass `{ idempotencyKey }` as the second argument; it goes to Loops as the
  `Idempotency-Key` header, so an email retried with the same key is sent once. The course
  emails use `course-email-<id>`.

Who calls it:

- `createAuth` (`modules/auth/auth.ts`) builds one sender and passes it to
  `emailAndPassword.sendResetPassword` (`resetPassword`),
  `emailVerification.sendVerificationEmail` (`verifyEmail`) and the `magicLink` plugin's
  `sendMagicLink` (`magicLink`). The magic link's `url` is
  `${BETTER_AUTH_URL}/api/auth/magic-link/verify?token=...`, valid once for 5 minutes.
- Sign-up sends `verifyEmail` itself (`sendOnSignUp`) only while `emailConfigured(env,
  "verifyEmail")` is true. Better Auth sends it after the account is committed and logs a
  failure, so sign-up never fails on email.
- `emailConfigured(env, kind)` says whether a kind can be sent (the API key and its template
  id are set). `GET /api/auth-methods` uses it to tell the sign-in page whether magic links,
  verification and password reset work.
- `createOrganizationPlugin` (`modules/organizations/plugin.ts`) gets the same sender. It sets
  `sendInvitationEmail` only when `LOOPS_API_KEY` and `LOOPS_INVITATION_TEMPLATE_ID` are both
  set. Otherwise invitations are created without email, and owners and admins share the link
  (`/invitations/<id>`) from Members in organisation settings (Copy link).

**Development mail log: audience emails only.** Account emails are not printed to the console.
Audience emails whose template isn't set are logged with their link in development only
("Audience email not sent: its Loops template isn't set"), so signups and downloads can be
tried without Loops. At start-up `apps/server/src/index.ts` calls `missingEmailSettings(env)` and, if anything is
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
| `LOOPS_AFFILIATE_TEMPLATE_ID` | optional template for `affiliate` notices (see [Affiliates](affiliates)) |
| `LOOPS_NOTICE_TEMPLATE_ID` | optional template for `notice` emails to admins (the daily experiment flags, see [Experiments](experiments); comment mentions, see [Site editor](site-editor)); unset, the affiliate template is used |
| `LOOPS_MAGIC_LINK_TEMPLATE_ID` | optional template for `magicLink`; unset, magic links are off |
| `LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID` | template for `confirmSubscription` (see [Audience](audience)) |
| `LOOPS_DOWNLOAD_TEMPLATE_ID` | template for `download` |
| `LOOPS_TOOL_RESULT_TEMPLATE_ID` | optional template for `toolResult` (a free tool's emailed result); unset, the download template is used |
| `LOOPS_PAYWALL_LINK_TEMPLATE_ID` | optional template for `paywallLink` (the link that opens a browser for good for an address confirmed before, from a paywall's "Free with your email"; variables `title`, `url`, `unsubscribeUrl`); unset, no such link is sent and no other template stands in: the server logs it once and Admin → Audience warns (see [Site editor](site-editor)) |
| `LOOPS_ENQUIRY_TEMPLATE_ID` | template for `enquiry` |
| `LOOPS_COURSE_TEMPLATE_ID` | optional template for `course` emails to students, with `subject`, `body`, `url` (the course or lesson), `name` (their first name) and, on reminders, `unsubscribeUrl` (show it as a "turn off these reminders" link); unset, course emails are skipped, nothing is claimed and no other template stands in, and the server warns at start-up when `LOOPS_API_KEY` is set and a course is published (see [Courses](courses)) |

They are listed in `apps/server/.env.example`, `deploy/.env.example`, `deploy/compose.yaml`,
`deploy/RAILWAY.md` and the dev pass-through in `turbo.json`. In Loops, verify the sending
domain and publish each template with the variables in the table above. The magic-link
template needs `url` (the sign-in button) and may greet with `name`; say the link works once
and expires in 5 minutes. The paywall-link template is sent to someone who didn't necessarily
ask for it (anyone can type a confirmed address on a paywall), and its link opens the browser
that asked, wherever it's clicked, so say so: "Someone asked to keep reading {title} with this
address in another browser. Open this only if it was you: it keeps that browser open. If this
wasn't you, ignore this email." with the button on `url` and `unsubscribeUrl` at the foot. The start-up warning doesn't name the optional affiliate and
magic-link templates; Admin → Audience warns about the audience ones instead.

## Where it lives

- `apps/server/src/modules/auth/email.ts`: `TransactionalEmail`, `createEmailSender`,
  `emailConfigured`, `missingEmailSettings`.
- `apps/server/src/modules/auth/auth.ts`: wires reset, verification and magic links to the
  sender.
- `apps/server/src/modules/auth/methods.ts`: `GET /api/auth-methods`, which reports which
  emails can be sent.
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
   (for example `"welcome"`) and its template id to `templateIds`.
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

- Never log an email's `url`; it carries a reset or verification token. The one exception is
  the audience's development-only log of unsent emails. The logger redacts
  `token`, `password` and `secret` fields, but the URL is just a string.
- Never put provider responses in errors shown to users.
- Keep `addToAudience: false`. Transactional mail must not enrol people in marketing.
- Keep broadcasts off this sender. Marketing mail goes through the newsletter's, which carries
  one-click unsubscribe and suppresses bounces and complaints.
- Don't send mail from the browser. Only the server holds `LOOPS_API_KEY`.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/providers.test.ts`: the payload,
  no audience enrolment, safe failures, the missing-settings list and the magic-link kind.
- `tests/integration/auth-features.test.ts` (needs `TEST_DATABASE_URL`) stubs Loops: sign-up
  survives a failing verification email, and a magic link sent through it signs in.
- Start the server without the `LOOPS_*` variables and look for the warning in the log.
- With Loops configured: request a reset at `/forgot-password`, send a verification email from
  `/account`, ask for a sign-in link at `/sign-in`, and invite someone at `/organisation/members`.
  Check each arrives and its link works.
