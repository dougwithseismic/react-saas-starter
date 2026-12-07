---
title: Email
summary: Every email through one provider, Resend by default or Amazon SES. Account mail (resets, verification, sign-in links, invitations, orders, forms, courses and the rest) goes from EMAIL_FROM on a mail. subdomain, each kind a React Email template in packages/emails that admins can reword in Admin → Emails, and the newsletter from news.; bounces for both come back on one webhook. Also how to change a template or add a kind.
area: Platform
order: 12
---

## What it does

One email provider sends everything the product emails: Resend by default, or Amazon SES. There
are two streams, each from its own subdomain, so one can't hurt the other's reputation:

- **Account mail** goes from `EMAIL_FROM`, an address on a `mail.` subdomain such as
  `Acme <hello@mail.acme.com>`. It covers 17 kinds of email: password resets, email verification
  (also used for email changes), sign-in links (magic links), organisation invitations, affiliate
  notices, notices to admins, the [Audience](audience)'s confirmations, downloads, enquiries,
  tool results and paywall links, [Forms](forms)' notices and auto-replies, [Store](store)
  orders, [Courses](courses)' emails to students, gift memberships ([Billing](billing)) and
  review requests ([Verified reviews](reviews)).
- **The [Newsletter](newsletter)** goes from its own sender on a `news.` subdomain, set in
  Admin → Newsletter → Sending. Its broadcasts and welcome emails carry one-click unsubscribe and
  their own suppressions.

Each kind of account email is a React Email template in `packages/emails/src/templates/`, in
the repo. Admins can reword any of them without a deploy in **Admin → Emails**: the subject,
preview line and words, in React Email's editor, with the variables that email is given. The
frame stays the template's (the site's name on top, the footer saying why the email came), a
saved edit is what the next email of its kind sends, every save is kept as a version, and Reset
goes back to the template in code. To change how every email looks, edit the templates. There
are no templates to publish anywhere and no per-email settings: with a provider and
`EMAIL_FROM` set, every kind sends, so magic links, order confirmations, course emails and the
rest are all on together. Account mail never adds anyone to a marketing list.

Email is optional. Without a provider or `EMAIL_FROM` the app runs, nothing throws, and each
feature says email isn't set up: the sign-in page leaves out magic links, Admin → Audience says
"Email isn't set up", and Admin → Setup names the settings to add.

**One caveat with Resend.** Resend's suppression list covers the whole Resend account, not one
domain. Someone who marks the newsletter as spam also stops getting account emails from Resend,
password resets included, until the suppression is removed in Resend's dashboard. SES keeps an
account-wide suppression list too, so the way round it is a separate provider account for account
mail.

## How it works

`createEmailSender(env, transport)` in `apps/server/src/modules/auth/email.ts` returns one async
function that takes a `TransactionalEmail`: an `EmailData` (from
`packages/contracts/src/emails.ts`) plus the `kind` and the address it goes to.

```ts
type TransactionalEmail = EmailData & {
  kind: EmailKind; // one of emailKinds, below
  email: string; // who it goes to
};

type EmailData = {
  url: string;
  name: string;
  organizationName?: string;
  subject?: string;
  body?: string; // plain text; blank lines start paragraphs
  html?: string; // HTML made by the server (an order's table, a weekly report), shown in place of body
  unsubscribeUrl?: string;
  title?: string;
  replyTo?: string;
};
```

It renders the kind's template with `renderEmail(kind, data, brand)` from `@repo/emails`, which
gives a one-line subject, the HTML and a plain-text part made from the same tree, so the two
never disagree. The brand is the site's name (`APP_NAME`) and address (`APP_ORIGIN`), shown at
the top and in the footer with why the email came. It then hands one message to the shared
transport (`apps/server/src/modules/email/transport.ts`):

- from `EMAIL_FROM`, to the address, with `replyTo` when set (enquiries and form notices use the
  visitor's address);
- a `List-Unsubscribe` header when the email has an `unsubscribeUrl`, which the footer also
  shows ("Unsubscribe", or "Stop these reminders" on course reminders);
- tagged `stream=account`, so the provider's events for it can be told from the newsletter's.

The kinds, their templates and who sends them:

| Kind (`emailKinds`) | Template | Sent by |
| --- | --- | --- |
| `resetPassword` | `reset-password.tsx` | Better Auth, from `/forgot-password` |
| `verifyEmail` | `verify-email.tsx` | Better Auth: sign-up, a resend from `/account`, an email change |
| `invitation` | `invitation.tsx` | organisation invitations (`organizations/plugin.ts`) |
| `magicLink` | `magic-link.tsx` | the `magicLink` plugin: "Email me a link instead" |
| `affiliate` | `affiliate.tsx` | the affiliate program's notices ([Affiliates](affiliates)) |
| `notice` | `notice.tsx` | notices to admins: the experiments digest, automations, comment mentions; "your data export is ready" ([Auth and organisations](auth-and-organisations)); also the hooks' welcome example |
| `confirmSubscription` | `confirm-subscription.tsx` | the audience's double opt-in |
| `download` | `download.tsx` | a gated download's link |
| `enquiry` | `enquiry.tsx` | the contact form, to `CONTACT_EMAIL` or every admin |
| `toolResult` | `tool-result.tsx` | a free tool's emailed result |
| `paywallLink` | `paywall-link.tsx` | a paywall's link that opens another browser for a confirmed address |
| `formNotification` | `form-notification.tsx` | a form's "Email the team" |
| `formReply` | `form-reply.tsx` | a form's "Reply to the sender" |
| `order` | `order.tsx` | the store's confirmations, shipping, refunds and download links |
| `course` | `course.tsx` | course emails and import invitations ([Courses](courses)) |
| `review` | `review.tsx` | the ask for a review after an order or a finished course, once per person per thing, with a link that stops them, and the note to a reviewer whose review a moderator hid (`reviews/mail.ts`, [Verified reviews](reviews)) |
| `gift` | `gift.tsx` | a gift membership's link to its recipient, on the giver's chosen day (`billing/gifts.ts`, [Billing](billing)); its "ending soon" invitation goes as a `notice` |

Each template uses the fields it needs. `subject` and `body` carry the words for notices,
enquiries, form emails, orders and course emails; `html` replaces `body` where the server made
a table or report; `title` is a download's, tool's or page's title; `organizationName` names
the organisation on an invitation.

Failure handling:

- Without a provider or `EMAIL_FROM`, a send throws a Better Auth `APIError`
  `SERVICE_UNAVAILABLE`: "Email delivery is not configured. Contact your administrator."
- If the provider refuses the email or never answers, it throws `SERVICE_UNAVAILABLE`: "Email
  delivery failed. Please try again later." The provider's response is never put in the error.
  The error's `retryable` (read with `emailFailureRetryable`) is true when trying again later
  could work: the provider was busy (429), had a fault (5xx) or didn't answer. The course
  emails retry on it, three tries in all; any other refusal fails the same way every time, so
  they don't.
- A caller can pass `{ idempotencyKey }` as the second argument; without one, each send gets a
  random key. Resend sends one email per key and keeps keys for 24 hours, so a retried email
  with the same key is sent once. The course emails use `course-email-<id>`. SES has no such key.

Who calls it:

- `createAuth` (`modules/auth/auth.ts`) builds one sender and passes it to
  `emailAndPassword.sendResetPassword` (`resetPassword`),
  `emailVerification.sendVerificationEmail` (`verifyEmail`) and the `magicLink` plugin's
  `sendMagicLink` (`magicLink`). The magic link's `url` is
  `${BETTER_AUTH_URL}/api/auth/magic-link/verify?token=...`, valid once for 5 minutes.
- Sign-up sends `verifyEmail` itself (`sendOnSignUp`) only while `emailConfigured(env)` is
  true. Better Auth sends it after the account is committed and logs a
  failure, so sign-up never fails on email.
- `emailConfigured(env)` says whether email can be sent: a provider (Resend or SES) and
  `EMAIL_FROM` are set. Every kind has its template, so they're ready together.
  `GET /api/auth-methods` uses it to tell the sign-in page whether magic links,
  verification and password reset work.
- `createOrganizationPlugin` (`modules/organizations/plugin.ts`) gets the same sender and sets
  `sendInvitationEmail` only while email is set up. Otherwise invitations are created without
  email, and owners and admins share the link (`/invitations/<id>`) from Members in
  organisation settings (Copy link).
- The audience, forms, store, courses, affiliates, automations, comments and the experiments
  digest each get a sender passed in. The buyer's hooks get `createTemplateEmail`, which sends a
  kind by its name (see [Hooks and guards](hooks)).

**Without email set up.** Password reset answers with the usual "if this account exists"
message but sends nothing. Verification and email change requests return 503 with "Email
delivery is not configured. Contact your administrator." Other features say so where they're
used, for example a course import's "Email isn't set up on the server, so no invitations can
go.", and automations and comment mentions record "Email isn't set up on this server: add
RESEND_API_KEY and EMAIL_FROM to send it" (naming whatever is missing for the provider
chosen, from `emailSetupHint`, so SES's keys and region when `EMAIL_PROVIDER=ses`). The store's
order emails and course invitations say the same, and Admin → Audience lists the settings
(`email.settings` in its overview). At start-up `apps/server/src/index.ts` calls
`missingEmailSettings(env)` and, if anything is missing, logs a warning naming it: "Email isn't
set up: account emails (password resets, verification, invitations, orders and the rest) won't
send". Admin → Status's email check names the missing settings too (see [Status page](status)).

**Development.** Account mail is never written to the console, and it never uses the
newsletter's development log provider: a reset link nobody can read would only look sent. The
audience is the exception: in development, its emails that can't be sent are logged with their
link ("Audience email not sent: email isn't set up"), so confirmations and downloads can be
tried without a provider. To read reset or verification emails locally, open the preview
server (below), or set `RESEND_API_KEY` and an `EMAIL_FROM` on a domain verified in Resend.

**Admin → Setup.** The Email group has three rows, all read from `missingEmailSettings` and
`emailConfigured`:

- **Account emails.** Missing: "Not set: RESEND_API_KEY, EMAIL_FROM" (whatever is missing), with
  the step "Set RESEND_API_KEY and EMAIL_FROM." Done: "From <EMAIL_FROM> through Resend" (or
  "Amazon SES"), plus " · bounces aren't reported back" and a step to set
  `RESEND_WEBHOOK_SECRET` (or `AWS_SES_SNS_TOPIC_ARN`) while the webhook isn't set.
- **Sign-ups, downloads and enquiries.** Off until account email is set up; then on, with where
  enquiries go (`CONTACT_EMAIL`, or every admin).
- **Sign-in by emailed link.** On once account email is set up.

**Edits made in the admin (PRD 116, part B).** Admin → Emails saves an edit as a row in
`email_templates` (`packages/db/src/schema/email-templates.ts`): the kind, a version number per
kind, the subject, the preview line, the words as the editor's JSON (`content`), who saved it and
when. A Reset is a row whose `content` is null. The sender looks up the kind's latest row before
each send, through `templateEdit(kind)` in `apps/server/src/modules/email/edits.ts`, which
`app.ts` (and the `jobs:run` and `hooks:fire` scripts) point at the table with
`setTemplateEdits`; with no row, or a Reset, it sends the template in code. If the lookup fails,
or the saved edit won't render, it logs a warning and sends the template in code, so neither a
database fault nor a broken edit ever stops a password reset. A caller can pass `{ edit }` as the sender's second
argument to choose the words itself (the test send does).

`renderEmail(kind, data, brand, edit)` renders an edit inside the kind's own template: the
template's `Layout` draws the frame and `editedWords` (`packages/emails/src/edited.tsx`) draws
the words in its place, through TipTap's static renderer into the same React Email parts the
templates use (a level-1 heading is a `Title`, a button an `Action`, paragraphs, lists, quotes,
dividers, code and columns' contents). So an edited email has the same HTML-and-text pair, the
same footer and the same `List-Unsubscribe` as the template. Variables are written `{{name}}`
and filled with the email's values, escaped like any text:

- Each kind is given only some variables (`emailTemplateVariables` in
  `packages/contracts/src/emails.ts`), and some it can't do without: `{{url}}` for the link
  emails, `{{body}}` for the message emails. Saving refuses a draft that uses a variable the kind
  isn't given or leaves out one it needs, naming it (`emailTemplateProblem`).
- `{{body}}` on a paragraph of its own is the message itself, as the server wrote it: its
  paragraphs, or its HTML where the server made a table or report (an order, a weekly report).
- A link or button whose address isn't `http:`, `https:` or `mailto:` once filled in is dropped
  (a button with a blank `{{url}}` too); the words of a link stay.
- The subject is filled in and kept to one line. A blank preview line falls back to the
  template's.

The editor starts from each template's own words: `templateDefault(kind, origin)` renders the
template in words-only mode (`useWordsOnly` in `layout.tsx`), where `Title`, `Paragraph`,
`Note` and `Action` draw plain `<h1>`, `<p>` and the editor's button link, with `{{name}}`
tokens in place of values. The preview and test send use the template's `PreviewProps` as
sample values (`sampleData`), with the site's own address. The preview is the server's render,
so it's what arrives; the page compares its size with Gmail's clip (102 KB, the same
`newsletterLimits.clipBytes` the newsletter checks), warning from 90 KB.

The API (`apps/server/src/modules/email/routes.ts`), all behind `requireAdmin`, so viewers read
and only admins write:

| Route | Does |
| --- | --- |
| `GET /api/admin/email/templates` | every kind, whether an edit sends, its version and who saved it |
| `GET /api/admin/email/templates/{kind}` | its variables, its template in code, what sends now with sample values, the latest edit and the last 50 versions, without their words |
| `GET /api/admin/email/templates/{kind}/versions/{version}` | one version's words, to load into the editor; `edit` is null for a Reset |
| `POST /api/admin/email/templates/{kind}/preview` | a draft rendered with sample values, and its size; saves nothing |
| `PUT /api/admin/email/templates/{kind}` | saves a draft as the next version; 400 names a missing or unknown variable |
| `POST /api/admin/email/templates/{kind}/reset` | back to the template in code, kept as a version |
| `POST /api/admin/email/templates/{kind}/test` | sends the draft given, or what sends now, to the signed-in admin; 400 for a draft Save would refuse, 409 when email isn't set up, 502 when the provider refuses |

Saves, resets and test sends are in the audit log (`email.template_saved`,
`email.template_reset`, `email.template_test_sent`, target `email_template`); previews aren't.

**Bounces and complaints.** The newsletter's webhook serves both streams: Resend's at
`/api/newsletter/webhooks/resend`, or SES's SNS topic at `/api/newsletter/webhooks/ses`. Each
event carries the stream its message was tagged with. Newsletter events work as the
[Newsletter](newsletter) page describes. Account mail that bounces, is marked as spam, or is
skipped because Resend has the address on its suppression list (`email.suppressed`) is logged as
a warning, "An account email wasn't delivered", with the provider's id and a reason (`hard
bounce`, `soft bounce`, `complaint` or `suppressed`). The address is never logged, and the
newsletter's list and suppressions don't change. A newsletter send to a suppressed address
counts as a hard bounce.

**The account domain's records.** Admin → Newsletter → Sending shows an "Account mail's domain"
card when `EMAIL_FROM`'s domain differs from the newsletter's: the same records table (return
path, SPF, DKIM, DMARC) for that domain, checked by the same **Check again**. Nothing waits on
it, since the provider itself refuses to send from a domain it hasn't verified. With SES, its
DKIM row says to add the three DKIM records SES shows for that domain.

### Environment

All are server variables, optional, defined in `apps/server/src/config/env.ts`. An empty
string counts as unset.

| Variable | Used for |
| --- | --- |
| `EMAIL_FROM` | Who every account email is from: an address, or a name and address like `Acme <hello@mail.acme.com>`, on a domain verified with the provider (a `mail.` subdomain). Anything else is refused at start-up: Use an address, or a name and address: "Acme <hello@mail.acme.com>". |
| `EMAIL_PROVIDER` | `resend` or `ses`. Unset, Resend's key chooses Resend and SES's keys choose SES. The old `NEWSLETTER_PROVIDER` is still read for one release; `EMAIL_PROVIDER` wins if both are set. |
| `RESEND_API_KEY` | Resend's API key (`re_...`). |
| `RESEND_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of the Resend webhook at `/api/newsletter/webhooks/resend`, for bounces, complaints and suppressions on both streams. |
| `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY` | Amazon SES (SESv2), with keys allowed `ses:SendEmail`. |
| `AWS_SES_CONFIGURATION_SET` | The configuration set sends go through; its event destination is the SNS topic. |
| `AWS_SES_SNS_TOPIC_ARN` | The SNS topic subscribed to `/api/newsletter/webhooks/ses`. |
| `CONTACT_EMAIL` | Where enquiries go. Unset, every admin gets them. |

They are listed in `apps/server/.env.example`, `deploy/.env.example`, `deploy/compose.yaml`,
`deploy/RAILWAY.md` and the dev pass-through in `turbo.json`.

## Where it lives

- `packages/contracts/src/emails.ts`: `emailKinds`, `EmailKind`, `EmailData`, `EmailBrand` and
  the two streams.
- `packages/emails/src/templates/`: one React Email template per kind, each exporting its
  `subject` and preview props.
- `packages/emails/src/layout.tsx`: the shared frame and palette (`Layout`, `Title`,
  `Paragraph`, `Action`, `Note`, `Words`).
- `packages/emails/src/index.ts`: the `templates` map, `renderEmail`, `templateDefault` and
  `sampleData`.
- `packages/emails/src/edited.tsx`: `editedWords`, an admin's edit as React Email parts.
- `packages/contracts/src/emails.ts`: also `emailTemplateVariables`, `emailTemplateProblem`,
  the clip sizes and the editor API's schemas.
- `packages/db/src/schema/email-templates.ts`: `email_templates`, every saved version.
- `apps/server/src/modules/email/templates.ts`: `createEmailTemplates` (list, detail, preview,
  save, reset, test send); `edits.ts`: `setTemplateEdits` and `templateEdit`; `routes.ts`: the
  admin API.
- `apps/web/src/features/email/admin/`: the list (`templates.tsx`), the editor
  (`template.tsx`) and React Email's editor with variable chips (`body-editor.tsx`).
- `apps/server/src/modules/auth/email.ts`: `TransactionalEmail`, `createEmailSender`,
  `emailConfigured`, `missingEmailSettings`, `emailSetupHint`, `createTemplateEmail`.
- `apps/server/src/modules/email/transport.ts`: the Resend, SES and fake transports, shared by
  account mail and the newsletter, and `providerFromEnv`.
- `apps/server/src/modules/auth/auth.ts`: wires reset, verification and magic links to the
  sender.
- `apps/server/src/modules/auth/methods.ts`: `GET /api/auth-methods`, which reports which
  emails can be sent.
- `apps/server/src/modules/organizations/plugin.ts`: wires invitations to the sender.
- `apps/server/src/modules/newsletter/webhooks.ts`, `routes.ts`: each event's stream, and the
  warning for account mail that wasn't delivered.
- `apps/server/src/modules/newsletter/sending.ts`: the account domain's records.
- `apps/server/src/modules/setup/service.ts`: Admin → Setup's Email rows.
- `apps/server/src/config/env.ts`: the settings above.
- `apps/server/src/index.ts`: the start-up warning for missing settings.
- `apps/server/tests/unit/email.test.ts`: every kind, the transports, failures and the settings.
- `apps/server/tests/unit/email-templates.test.ts` and
  `tests/integration/email-templates.test.ts`: edits, defaults, the variable checks and the
  admin API.
- `apps/server/tests/fixtures/email.ts`: `testEmailEnv` and `recordingEmail`, the real sender
  over the fake transport.

## Change it

### Change how an email looks or reads

1. Open its template in `packages/emails/src/templates/` (the table above names each one). The
   words are in the component; the subject line is the exported `subject`.
2. Run `pnpm --filter @repo/emails preview`. React Email's preview server opens on
   http://localhost:3070 with every template, drawn from its `PreviewProps`.
3. For a change to every email (the palette, the type, the footer), edit
   `packages/emails/src/layout.tsx`.
4. Run `pnpm --filter @repo/server exec tsx --test tests/unit/email.test.ts`.

### Reword an email without a deploy

1. Open Admin → Emails and choose the email.
2. Change the subject, preview line or words. Press `/` in the words for blocks (headings,
   buttons, lists, columns) and select text for formatting and links. A variable chip adds
   `{{name}}` where the cursor was; a struck-through variable is one this email isn't given.
3. Read the preview on the right: it's the server's render with sample values. Send me a test
   sends the draft to your own address.
4. Save. The next email of the kind uses it. History loads any earlier version back into the
   editor; Reset to default goes back to the template in code.

### Give an email another variable

1. If `EmailData` doesn't carry the value, add it there and to the senders that know it.
2. Add its name and label to `emailVariables`, and to the kind's list in
   `emailTemplateVariables` (in `required` too if the email is no use without it).
3. Map it to the email's value in `variableValues` (`packages/emails/src/edited.tsx`).
4. Run `tests/unit/email-templates.test.ts`: it checks every kind's starting words use only
   its variables.

### Send a new kind of email from a module

Say a `"welcome"` email:

1. Add `"welcome"` to `emailKinds` in `packages/contracts/src/emails.ts`. If it needs a field
   `EmailData` doesn't have, add it there as optional.
2. Add `packages/emails/src/templates/welcome.tsx`: a default component that renders `Layout`
   with your words, an exported `subject`, and `PreviewProps`. Copy `reset-password.tsx` for the
   shape, including its two `@jsx` comments at the top.
3. Add it to `templates` in `packages/emails/src/index.ts`. TypeScript refuses the map until
   every kind has a template.
4. Pass the sender into your module instead of creating a second one. `createAuth` shows the
   pattern: `const sendEmail = options.sendEmail ?? createEmailSender(env)`, then hand
   `sendEmail` to the code that needs it.
5. Call it after your database work commits, and decide what a failure means. The sender
   throws; catch and log if the email must not undo the action. Check `emailConfigured(env,
   "welcome")` first if the feature should say email isn't set up instead.
6. Give it variables in `emailTemplateVariables`, a label and description in
   `emailKindLabels`, and words that `templateDefault` can draw (use `Title`, `Paragraph`,
   `Note` and `Action` from `layout.tsx`). Admin → Emails lists it.
7. The unit tests send every kind in `emailKinds` and check every kind's starting words, so they
   cover the new one. Add a case for anything special about it.

### Set up Resend

1. Create a Resend account.
2. Verify `mail.<your domain>` and `news.<your domain>` as domains in Resend, adding the DNS
   records it shows. They're the same records Admin → Newsletter → Sending checks.
3. Keep open and click tracking off for `news.`: the newsletter tracks its own.
4. Create an API key and set it as `RESEND_API_KEY`.
5. Add one webhook at `https://<web domain>/api/newsletter/webhooks/resend` for email events
   (`email.delivered`, `email.bounced`, `email.complained` and `email.suppressed`), and set its
   signing secret as `RESEND_WEBHOOK_SECRET`.
6. Set `EMAIL_FROM` to an address on `mail.`, such as `Acme <hello@mail.example.com>`.
7. Restart the server. Admin → Setup's Account emails row turns to "From … through Resend".

### Use Amazon SES instead

Set `EMAIL_PROVIDER=ses`, the region and keys, a configuration set and its SNS topic, as the
[Newsletter](newsletter) page's SES recipe describes. Verify the `mail.` domain in SES too, with
Easy DKIM, and add the three DKIM records SES shows for it.

### Move a deployment off Loops

1. Remove the 17 Loops variables (every name starting `LOOPS`) from the server (on Railway, the `server` service).
2. Set `EMAIL_FROM`, `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` (or the SES settings).
3. If `NEWSLETTER_PROVIDER` is set, rename it to `EMAIL_PROVIDER`.
4. If you'd changed the wording in your Loops templates, put it in the templates in
   `packages/emails/src/templates/`.
5. Hooks that called `ctx.email.send` with a Loops template id now pass a kind's name, such as
   `"notice"` (see [Hooks and guards](hooks)).

## Rules

- Never log an email's `url`; it carries a reset or verification token. The one exception is
  the audience's development-only log of unsent emails. The logger redacts `token`, `password`
  and `secret` fields, but the URL is just a string.
- Never log the address of account mail that wasn't delivered. Log the provider's id.
- Never put provider responses in errors shown to users.
- Account mail never adds anyone to a marketing list. Keep broadcasts off this sender: marketing
  mail goes through the newsletter's queue, which carries one-click unsubscribe and suppresses
  bounces and complaints.
- Keep the `stream` tag on every message, or bounces can't be told apart.
- Don't send mail from the browser. Only the server holds the provider's keys.
- Tests never call Resend or SES. They use `fakeTransport` and the fixtures in
  `tests/fixtures/email.ts`.
- An admin's edit changes the words, never the frame: the brand, the footer and
  `List-Unsubscribe` stay the template's. Fill variables as text (escaped), and only let
  `http:`, `https:` and `mailto:` addresses through.
- The sender never waits on or fails for an edit: a failed lookup sends the template in code.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/email.test.ts`: every kind with HTML and
  text from `EMAIL_FROM`, escaping, reply-to and `List-Unsubscribe`, the missing-settings list,
  `EMAIL_FROM`'s format, safe failures and retries, Resend and SES tagged with the stream,
  `EMAIL_PROVIDER` over `NEWSLETTER_PROVIDER`, and hooks' template names.
- `tests/integration/auth-features.test.ts` (needs `TEST_DATABASE_URL`) sends through the fake
  transport: sign-up survives a failing verification email, and a magic link sent through it
  signs in.
- `pnpm --filter @repo/server exec tsx --test tests/unit/email-templates.test.ts`: an edit
  inside the frame with variables filled and escaped, unsafe links dropped, `{{body}}` keeping
  the server's HTML, every kind's starting words, and saving's variable checks.
- `tests/integration/email-templates.test.ts` (needs `TEST_DATABASE_URL`): the list and
  detail, refused drafts, the preview, a viewer's read-only access, a save that the next email
  uses, the test send, Reset, a failing lookup still sending, and the audit log.
- `pnpm --filter @repo/web exec playwright test tests/e2e/email-templates.spec.ts`: the editor
  against a stubbed API.
- `pnpm --filter @repo/emails preview`, then open http://localhost:3070 to read every template.
- Start the server without `RESEND_API_KEY` or `EMAIL_FROM` and look for the warning in the log
  and the Account emails row in Admin → Setup.
- With Resend set up: request a reset at `/forgot-password`, send a verification email from
  `/account`, ask for a sign-in link at `/sign-in`, and invite someone at
  `/organisation/members`. Check each arrives, from `EMAIL_FROM`, and its link works.
